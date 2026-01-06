const express = require("express");
const cors = require("cors");
const axios = require("axios");
const morgan = require("morgan");
require("dotenv").config();

const fs = require("fs");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json());
app.use(morgan("dev"));
app.use(express.static("public"));

const USE_RASA = String(process.env.USE_RASA).toLowerCase() === "true";
const RASA_URL = process.env.RASA_URL || "http://localhost:5005/webhooks/rest/webhook";

function mockResponder(text) {
  const t = (text || "").toLowerCase();
  if (t.includes("merhaba") || t.includes("selam")) {
    return "Merhaba! Ben Şimdi / Rehber Asistanı. Nasıl yardımcı olabilirim?";
  }
  if (t.includes("iletişim") || t.includes("telefon")) {
    return "Bize iletişim formundan ya da 0xxx xxx xx xx numarasından ulaşabilirsiniz.";
  }
  if (t.includes("hücresel") || t.includes("dolgu") || t.includes("sistem")) {
    return "Hücresel dolgu sistemi, zemin taşıma gücünü artıran ve oturmaları kontrol eden bir çözümdür.";
  }
  return "Sorunuzu anladım. Bilgileri sisteme ekledikçe daha detaylı yanıtlayacağım.";
}

// Lightweight KB loader + search over scraped pages
let KB = [];
(function loadKB() {
  try {
    const f = path.join(process.cwd(), "data", "pages.json");
    if (fs.existsSync(f)) {
      const j = JSON.parse(fs.readFileSync(f, "utf8"));
      KB = (j.pages || []).map(p => ({ url: p.url, title: p.title, text: p.text }));
      console.log(`Loaded KB: ${KB.length} pages`);
    } else {
      console.log("No KB found at data/pages.json");
    }
  } catch (e) {
    console.warn("KB load error:", e.message);
  }
})();

function findAnswerFromKB(query) {
  if (!KB.length || !query) return null;
  const q = String(query).toLowerCase();
  // naive scoring: term frequency of tokens across pages
  const tokens = q.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const scores = KB.map((p, idx) => {
    const lt = (p.text || "").toLowerCase();
    let s = 0;
    for (const tok of tokens) {
      const m = lt.match(new RegExp(`\\b${tok}\\b`, "g"));
      if (m) s += m.length;
    }
    return { idx, s };
  }).sort((a, b) => b.s - a.s);

  const best = scores[0];
  if (!best || best.s === 0) return null;
  const page = KB[best.idx];

  // extract a short snippet around first match
  const lt = page.text.toLowerCase();
  let pos = -1;
  for (const tok of tokens) {
    const i = lt.indexOf(tok);
    if (i >= 0) { pos = i; break; }
  }
  if (pos < 0) pos = 0;
  const start = Math.max(0, pos - 240);
  const end = Math.min(page.text.length, pos + 560);
  const snippet = page.text.slice(start, end).replace(/\s+/g, " ").trim();

  return `${page.title ? page.title + " — " : ""}${snippet}\n\nKaynak: ${page.url}`;
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, useRasa: USE_RASA, kb: KB.length });
});

app.post("/api/message", async (req, res) => {
  const { message, senderId } = req.body || {};
  if (!message) return res.status(400).json({ error: "message is required" });

  try {
    if (USE_RASA) {
      const { data } = await axios.post(
        RASA_URL,
        { sender: senderId || "browser-user", message },
        { timeout: 12000 }
      );
      const texts = (data || []).map(x => x.text).filter(Boolean);
      const reply = texts.join("\n") || "Boş yanıt döndü.";
      return res.json({ reply, source: "rasa" });
    } else {
      const kbReply = findAnswerFromKB(message);
      const reply = kbReply || mockResponder(message);
      return res.json({ reply, source: kbReply ? "kb" : "mock" });
    }
  } catch (err) {
    console.error("Message error:", err.message);
    return res.status(500).json({ error: "backend_error" });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Chat backend running: http://localhost:${port} (USE_RASA=${USE_RASA})`);
});
