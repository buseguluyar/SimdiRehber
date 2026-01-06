(function () {
  const root = document.getElementById("sr-widget-root");

  /* =======================
     TTS (Türkçe kadın sesi öncelikli)
  ======================= */
  let mute = false;
  const synth = window.speechSynthesis;
  function pickTurkishFemaleVoice() {
    const voices = synth.getVoices() || [];
    const tr = voices.filter(v => /^tr[-_]/i.test(v.lang));
    const female = /(derya|yelda|filiz|seda|selin|aylin|ayşe|ayse|elif|aslı|asli|melis|melisa|woman|female|natural)/i;
    const byName = tr.find(v => female.test(v.name));
    if (byName) return byName;
    const common = tr.find(v => /google.+türkçe|microsoft.+tr|natural/i.test(v.name));
    return common || tr[0] || voices.find(v => v.default) || voices[0] || null;
  }

  // ====== Avatar ağız hareketi (lip-flap) ======
  const mv = document.querySelector('model-viewer');
  let mouthTargets = []; // { mesh, index }
  let mouthAnimRaf = 0;
  let mouthAnimating = false;

  // Fallback: head-bob (kamera yörüngesini hafifçe sallama)
  let headBobRaf = 0;
  let headBobAnimating = false;
  let headBobBaseOrbit = null;

  function scanMouthTargets() {
    try {
      const model = mv && mv.model;
      if (!model) return;
      const candidates = ['jawOpen','mouthOpen','viseme_aa','viseme_ih','viseme_E','viseme_U','viseme_CH','viseme_TH','viseme_oh','viseme_ou'];
      const meshes = (model && model.meshes) || [];
      const found = [];
      for (const m of meshes) {
        const dict = m.morphTargetDictionary || m.userData?.morphTargetDictionary;
        const infl = m.morphTargetInfluences;
        if (!dict || !infl) continue;
        for (const name of candidates) {
          if (Object.prototype.hasOwnProperty.call(dict, name)) {
            found.push({ mesh: m, index: dict[name] });
          }
        }
      }
      mouthTargets = found;
      console.log("lip-sync: mouth targets", found.length);
    } catch (e) {
      console.warn("lip-sync: scan error", e.message);
    }
  }

  mv && mv.addEventListener('load', () => {
    scanMouthTargets();
  });

  function setMouth(value) {
    if (!mouthTargets.length) return;
    for (const t of mouthTargets) {
      try {
        if (Array.isArray(t.mesh.morphTargetInfluences)) {
          t.mesh.morphTargetInfluences[t.index] = value;
        }
      } catch {}
    }
  }

  function startHeadBob() {
    if (!mv || headBobAnimating) return;
    try {
      const orbit = mv.getCameraOrbit ? mv.getCameraOrbit() : null;
      headBobBaseOrbit = orbit ? { theta: orbit.theta, phi: orbit.phi, radius: orbit.radius } : null;
    } catch {}
    headBobAnimating = true;
    const base = performance.now();
    const loop = (now) => {
      const t = (now - base) / 1000;
      const thetaDeg = Math.sin(t * Math.PI * 2 * 1.8) * 3; // ±3°
      const phiDeg = 75; // sabit eğim
      const radius = 2; // default
      mv && mv.setAttribute('camera-orbit', `${thetaDeg}deg ${phiDeg}deg ${radius}m`);
      if (headBobAnimating) headBobRaf = requestAnimationFrame(loop);
    };
    headBobRaf = requestAnimationFrame(loop);
  }
  function stopHeadBob() {
    headBobAnimating = false;
    if (headBobRaf) cancelAnimationFrame(headBobRaf);
    try {
      if (mv && headBobBaseOrbit) {
        const { theta, phi, radius } = headBobBaseOrbit;
        mv.setAttribute('camera-orbit', `${theta} ${phi} ${radius}`);
      }
    } catch {}
  }

  function startMouthAnimation() {
    if (mouthAnimating) return;
    // Eğer morph target yoksa fallback olarak head-bob kullan
    if (!mouthTargets.length) {
      console.warn("lip-sync: no mouth targets found, falling back to head-bob");
      startHeadBob();
      return;
    }
    mouthAnimating = true;
    let t0 = performance.now();
    const baseRate = 2.2 + Math.random()*0.6; // ~2-3 Hz lip-flap
    const amp = 0.8;
    const loop = (now) => {
      const dt = (now - t0) / 1000;
      const value = Math.max(0, Math.min(1, (Math.sin(dt * baseRate * Math.PI*2) * 0.5 + 0.5) * amp));
      setMouth(value);
      if (mouthAnimating) mouthAnimRaf = requestAnimationFrame(loop);
    };
    mouthAnimRaf = requestAnimationFrame(loop);
  }
  function stopMouthAnimation() {
    if (!mouthTargets.length) {
      stopHeadBob();
      return;
    }
    mouthAnimating = false;
    if (mouthAnimRaf) cancelAnimationFrame(mouthAnimRaf);
    setMouth(0);
  }

  function speak(text, onstart, onend) {
    if (!text || mute) { onend && onend(); return; }
    const u = new SpeechSynthesisUtterance(text);
    const v = pickTurkishFemaleVoice();
    if (v) u.voice = v;
    u.lang = (v && v.lang) || "tr-TR";
    u.pitch = 1.08; u.rate = 1.0; u.volume = 1.0;
    u.onstart = () => { try { scanMouthTargets(); } catch {}; startMouthAnimation(); onstart && onstart(); };
    u.onend = () => { stopMouthAnimation(); onend && onend(); };
    u.onerror = () => { stopMouthAnimation(); onend && onend(); };
    synth.speak(u);
  }
  if ("onvoiceschanged" in synth) synth.onvoiceschanged = () => synth.getVoices();

  /* =======================
     Panel (HOME -> CONVO)
  ======================= */
  const panel = document.createElement("div");
  panel.className = "sr-panel sr-docked sr-home"; // ilk görünüm: HOME
  panel.innerHTML = `
    <div class="sr-header">
      <div class="sr-logo">
        <span class="dot">R</span>
        <div class="t">
          <div class="tt">ŞİMDİ / REHBER</div>
          <div class="ts">Dijital Asistan</div>
        </div>
      </div>
      <div class="sr-actions">
        <button id="sr-mute" class="sr-icon" title="Sesi aç/kapat" aria-label="Sesi aç/kapat">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M11 5L6 9H3v6h3l5 4V5z"></path>
            <path d="M19 5a8 8 0 0 1 0 14"></path>
            <line x1="22" y1="2" x2="2" y2="22"></line>
          </svg>
        </button>
        <button id="sr-close" class="sr-icon" title="Kapat" aria-label="Kapat">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M18 6L6 18M6 6l12 12"/>
          </svg>
        </button>
      </div>
    </div>

    <!-- HOME -->
    <section class="sr-hero">
      <div class="sr-hero-inner">
        <h1>Nasıl yardımcı olabilirim?</h1>
        <div class="sr-hero-input">
          <span class="plus">+</span>
          <input id="sr-hero-q" type="text" placeholder="Herhangi bir şey sor" />
          <div class="icons">
            <span class="mic"></span>
            <span class="eq"></span>
          </div>
        </div>
        <button id="sr-hero-send" class="sr-hero-send">Gönder</button>
      </div>
    </section>

    <!-- CONVO -->
    <div class="sr-body" id="sr-body" aria-live="polite"></div>

    <div class="sr-composer">
      <div class="sr-compose-inner">
        <span class="plus">+</span>
        <input id="sr-input" type="text" placeholder="Herhangi bir şey sor" />
        <div class="icons">
          <span class="mic"></span>
          <button id="sr-send" class="send" aria-label="Gönder">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M22 2 11 13"></path>
              <path d="M22 2 15 22l-4-9-9-4 20-7z"></path>
            </svg>
          </button>
        </div>
      </div>
    </div>
  `;
  root.appendChild(panel);

  // refs
  const hero = panel.querySelector(".sr-hero");
  const heroQ = panel.querySelector("#sr-hero-q");
  const heroSend = panel.querySelector("#sr-hero-send");
  const body = panel.querySelector("#sr-body");
  const input = panel.querySelector("#sr-input");
  const sendBtn = panel.querySelector("#sr-send");
  const closeBtn = panel.querySelector("#sr-close");
  const muteBtn = panel.querySelector("#sr-mute");

  /* =======================
     Yardımcılar
  ======================= */
  function toConvo() {
    if (!panel.classList.contains("sr-convo")) {
      panel.classList.remove("sr-home");
      panel.classList.add("sr-convo");
      setTimeout(() => input.focus(), 20);
    }
  }
  function bubble(text, who = "bot") {
    const d = document.createElement("div");
    d.className = `sr-msg ${who}`;
    d.textContent = text;
    body.appendChild(d);
    body.scrollTop = body.scrollHeight;
  }
  async function askBackend(text) {
    const r = await fetch("/api/message", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, senderId: "browser-user" }),
    });
    const data = await r.json();
    return data.reply || "Yanıt alınamadı.";
  }
  async function handleMessage(text) {
    toConvo();
    bubble(text, "user");
    try {
      const reply = await askBackend(text);
      bubble(reply, "bot");
      speak(reply);
    } catch {
      bubble("Sunucuya ulaşılamıyor.", "bot");
    }
  }

  /* =======================
     Olaylar
  ======================= */
  heroSend.addEventListener("click", () => {
    const t = heroQ.value.trim();
    if (!t) return;
    heroQ.value = "";
    handleMessage(t);
  });
  heroQ.addEventListener("keydown", e => { if (e.key === "Enter") heroSend.click(); });

  sendBtn.addEventListener("click", () => {
    const t = input.value.trim();
    if (!t) return;
    input.value = "";
    handleMessage(t);
  });
  input.addEventListener("keydown", e => { if (e.key === "Enter") sendBtn.click(); });

  closeBtn.addEventListener("click", () => {
    panel.style.display = "none";
    if (synth.speaking) synth.cancel();
    stopMouthAnimation();
  });
  muteBtn.addEventListener("click", () => {
    mute = !mute;
    muteBtn.classList.toggle("muted", mute);
    if (mute && synth.speaking) synth.cancel();
    if (mute) stopMouthAnimation();
  });
})();
