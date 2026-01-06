#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const axios = require("axios");
const cheerio = require("cheerio");

const ORIGIN = "https://www.simdirehber.com";

const OUTPUT_DIR = path.join(process.cwd(), "data");
const OUTPUT_FILE = path.join(OUTPUT_DIR, "pages.json");

function normalizeUrl(url) {
  try {
    const u = new URL(url, ORIGIN);
    if (u.hostname !== new URL(ORIGIN).hostname) return null;
    u.hash = "";
    if (u.pathname.length > 1 && u.pathname.endsWith("/")) {
      u.pathname = u.pathname.slice(0, -1);
    }
    return u.toString();
  } catch {
    return null;
  }
}

function extractText($) {
  [
    "script", "style", "noscript", "iframe",
    "header", "nav", "footer", "form",
    ".menu", ".sidebar", ".breadcrumbs", ".cookie", ".kvkk", ".kvkk-banner"
  ].forEach(sel => $(sel).remove());

  const article = $("main, article, .content, #content, .page, .entry, .site-content").first();
  const scope = article.length ? article : $("body");

  const parts = [];
  scope.find("h1, h2, h3, h4, h5, h6, p, li").each((_, el) => {
    const tag = el.tagName.toLowerCase();
    const text = $(el).text().replace(/\s+/g, " ").trim();
    if (!text) return;
    if (/^(gizlilik|kvkk|çerez)/i.test(text)) return;
    parts.push({ tag, text });
  });

  const plain = parts.map(p => p.text).join("\n");
  return { parts, plain };
}

async function fetchPage(url) {
  const res = await axios.get(url, { timeout: 20000, headers: { "User-Agent": "simdi-scraper/1.0" } });
  const $ = cheerio.load(res.data);
  const title = ($("title").text() || "").trim();
  const { parts, plain } = extractText($);

  const links = new Set();
  $("a[href]").each((_, a) => {
    const href = $(a).attr("href");
    const n = normalizeUrl(href);
    if (n) links.add(n);
  });

  return { title, parts, plain, links: Array.from(links) };
}

async function fetchSitemapUrls() {
  try {
    const res = await axios.get(`${ORIGIN}/sitemap.xml`, { timeout: 20000, headers: { "User-Agent": "simdi-scraper/1.0" } });
    const $ = cheerio.load(res.data, { xmlMode: true });
    const urls = [];
    $("url > loc").each((_, el) => {
      const loc = $(el).text().trim();
      const n = normalizeUrl(loc);
      if (n) urls.push(n);
    });
    return Array.from(new Set(urls));
  } catch (e) {
    console.warn("sitemap fetch failed:", e.message);
    return [];
  }
}

async function crawl() {
  const sitemapUrls = await fetchSitemapUrls();
  const seed = sitemapUrls.length ? sitemapUrls : [normalizeUrl("/")].filter(Boolean);
  const visited = new Set();
  const queue = [...seed];
  const pages = {};

  while (queue.length) {
    const url = queue.shift();
    if (!url || visited.has(url)) continue;
    visited.add(url);
    try {
      console.log("fetch:", url);
      const page = await fetchPage(url);
      pages[url] = { url, title: page.title, text: page.plain, parts: page.parts };

      // limit total pages to 120 to be safe
      for (const l of page.links) {
        if (visited.size + queue.length > 120) break;
        if (!visited.has(l) && l.startsWith(ORIGIN)) queue.push(l);
      }
    } catch (e) {
      console.warn("fail:", url, e.message);
    }
  }

  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify({ crawledAt: new Date().toISOString(), pages: Object.values(pages) }, null, 2), "utf8");
  console.log("saved:", OUTPUT_FILE, Object.keys(pages).length, "pages");
}

crawl().catch(err => { console.error(err); process.exit(1); }); 