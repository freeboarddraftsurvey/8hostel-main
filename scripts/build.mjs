// Builds 8hostel.com into ./site from the live Staylo website page. Public files only, no secrets.
import fs from "node:fs"; import path from "node:path"; import http from "node:http"; import puppeteer from "puppeteer-core";
const SRC = process.env.SRC || "https://raw.githubusercontent.com/freeboarddraftsurvey/freeboarddraftsurvey.github.io/main/staylo";
const DOMAIN = "https://8hostel.com", BOOK = "https://book.8hostel.com/", OUT = "site";
const PAGES = { "": "/", rooms: "/rooms/", gallery: "/photos/", reviews: "/reviews/", offers: "/special-offers/", loyalty: "/loyalty-program/", contacts: "/contacts/", about: "/about/", amen: "/amenities/", privacy: "/privacy-policy/", terms: "/terms-of-use/" };
// guide pages: content/<address>.html, first line = {n: menu name, t: title, d: description, live: false while it is a draft}
const GUIDES = {};
for (const f of fs.readdirSync("content").filter((x) => x.endsWith(".html"))) { const raw = fs.readFileSync("content/" + f, "utf8"), m = raw.match(/^<!--(\{.*\})-->\n/), k = f.replace(".html", ""); GUIDES[k] = Object.assign(JSON.parse(m[1]), { html: raw.slice(m[0].length) }); PAGES[k] = "/" + k + "/"; }
const draft = (r) => GUIDES[r] && !GUIDES[r].live;
// languages of the old website: every old address opens the same page in English
const LANGS = "ar-sa az-latn-az bg-bg cs-cz de-de el-gr en-gb es-es et-ee fi-fi fil-ph fr-fr hi-in hy-am id-id it-it ja-jp ka-ge kk-kz ko-kr lv-lv mk-mk ms-my pl-pl ro-ro ru-ru si-lk th-th tr-tr uk-ua uz-latn-uz vi-vn zh-cn".split(" ");
const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const put = (p, d) => { const f = path.join(OUT, p.endsWith("/") ? p + "index.html" : p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); };
async function get(f, bin) { for (let i = 0; ; i++) { try { const r = await fetch(`${SRC}/${f}?${Date.now()}`); if (r.ok) return bin ? Buffer.from(await r.arrayBuffer()) : await r.text(); throw new Error(f + " " + r.status); } catch (e) { if (i > 4) throw e; await new Promise((z) => setTimeout(z, 4000 * (i + 1))); } } }

fs.rmSync(OUT, { recursive: true, force: true });
let tpl = await get("site.html");
if (!tpl.includes("window.ROUTE")) throw new Error("site.html without page address support");
tpl = tpl.split("book.html").join(BOOK + "book.html").split('"assets/').join('"/assets/');
for (const f of ["8-icon-64.png", "8-icon-192.png", "8-icon-512.png", "8hostel-logo-email.png"]) put("/assets/" + f, await get("assets/" + f, true));
const inject = (r) => `<script>window.ROUTE=${JSON.stringify(r)};window.PATHS=${JSON.stringify(PAGES)};window.EXTRA=${JSON.stringify(Object.fromEntries(Object.entries(GUIDES).filter(([k, g]) => g.live || k === r).map(([k, g]) => [k, { n: g.n, live: g.live, ...(k === r ? { t: g.t, d: g.d, html: g.html } : {}) }]))).replace(/</g, "\\u003c")};</script>`;
const swap = (h, re, v) => { if (!re.test(h)) throw new Error("not found: " + re); return h.replace(re, () => v); };
const base = (r) => {
  const url = DOMAIN + PAGES[r]; let h = swap(tpl, /<link rel="canonical"[^>]*>/, `<link rel="canonical" href="${url}">`);
  h = swap(h, /<meta property="og:url"[^>]*>/, `<meta property="og:url" content="${url}">`);
  if (draft(r)) h = swap(h, /<meta name="robots"[^>]*>/, '<meta name="robots" content="noindex">');
  return swap(h, /<\/head>/, inject(r) + "</head>");
};
for (const r of Object.keys(PAGES)) put(PAGES[r], base(r));

// open every page once and save its title, description and text in the file, so search engines read it without running scripts
const srv = http.createServer((q, s) => { let f = path.join(OUT, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html"; if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { "content-type": f.endsWith(".png") ? "image/png" : "text/html; charset=utf-8" }); s.end(fs.readFileSync(f)); }).listen(8123);
const br = await puppeteer.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const block = /google-analytics|googletagmanager|facebook|maps\.google|\.mp4/;
for (const r of Object.keys(PAGES)) {
  const pg = await br.newPage(); await pg.setViewport({ width: 412, height: 915, deviceScaleFactor: 1 }); await pg.setRequestInterception(true);
  pg.on("request", (q) => (block.test(q.url()) ? q.abort() : q.continue()));
  await pg.goto("http://localhost:8123" + PAGES[r], { waitUntil: "networkidle2", timeout: 60000 });
  await pg.waitForFunction("W && document.querySelector('header') && (ROOMS.length || true)", { timeout: 30000 }); await new Promise((z) => setTimeout(z, 1500));
  const d = await pg.evaluate(() => { const a = document.getElementById("app").cloneNode(true); a.querySelectorAll('img[src^="data:"]').forEach((i) => i.setAttribute("src", "/assets/8-icon-192.png")); a.querySelectorAll(".rv-o").forEach((e) => e.classList.remove("rv-o")); a.querySelectorAll("iframe,video").forEach((e) => e.remove());
    return { html: a.innerHTML, text: a.innerText.length, cls: document.body.className, css: document.documentElement.style.cssText, font: document.getElementById("gf").href, title: document.title, desc: document.querySelector("meta[name=description]").content, img: (document.querySelector('meta[property="og:image"]') || {}).content, ld: (document.getElementById("ldj") || {}).textContent, left: [...document.querySelectorAll('a[href^="#/"]')].map((x) => x.getAttribute("href")) }; });
  if (d.text < 200 || !d.title || /not found/i.test(d.html.slice(0, 5000).match(/<h2>[^<]*/)?.[0] || "")) throw new Error("page is empty: " + PAGES[r]);
  const url = DOMAIN + PAGES[r], home = d.ld ? d.ld.split("http://localhost:8123" + PAGES[r]).join(DOMAIN + "/").split("http://localhost:8123").join(DOMAIN) : "";
  let h = base(r);
  h = swap(h, /<title>[^<]*<\/title>/, `<title>${esc(d.title)}</title>`); h = swap(h, /<meta name="description"[^>]*>/, `<meta name="description" content="${esc(d.desc)}">`);
  h = swap(h, /<meta property="og:title"[^>]*>/, `<meta property="og:title" content="${esc(d.title)}">`); h = swap(h, /<meta property="og:description"[^>]*>/, `<meta property="og:description" content="${esc(d.desc)}">`);
  if (/^https:/.test(d.img || "")) h = swap(h, /<meta property="og:image"[^>]*>/, `<meta property="og:image" content="${esc(d.img)}">`);
  if (home) h = swap(h, /<\/head>/, `<script type="application/ld+json" id="ldj">${home.replace(/</g, "\\u003c")}</script></head>`);
  // same look from the first moment: theme class, colours and font are already in the file
  h = swap(h, /<html lang="en">/, `<html lang="en" style="${esc(d.css)}">`); h = swap(h, /<body>/, `<body class="${esc(d.cls)}">`);
  h = swap(h, /<link id="gf" rel="stylesheet" href="">/, `<link id="gf" rel="stylesheet" href="${esc(d.font)}">`);
  const a = h.indexOf('<div id="app">'), b = h.indexOf('<script src="https://cdn.jsdelivr.net', a); if (a < 0 || b < 0) throw new Error("app block not found");
  h = h.slice(0, a) + '<div id="app">' + d.html + "</div>\n" + h.slice(b);
  put(PAGES[r], h);
  fs.mkdirSync("shots", { recursive: true }); await pg.evaluate(() => { document.getElementById("ldr")?.remove(); document.querySelector(".cookie")?.remove(); }); await pg.screenshot({ path: `shots/${r || "home"}.png` }); await pg.close();
  console.log(`@@ ${PAGES[r]} | ${d.title} | text ${d.text} | left ${d.left.join(",") || "-"}`);
}
// the saved page must also open without errors
{ const pg = await br.newPage(), er = []; pg.on("pageerror", (e) => er.push(String(e))); await pg.goto("http://localhost:8123/rooms/", { waitUntil: "networkidle2", timeout: 60000 }); const t = await pg.title(), bk = await pg.evaluate(() => [...document.querySelectorAll("a.bk")].map((x) => x.href)); console.log("@@ second open:", t, "errors:", er.length, er[0] || "", bk[0]); if (er.length) throw new Error(er[0]); }
await br.close(); srv.close();

// old addresses
const go = (to) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>8 Hostel, Manila</title><link rel="canonical" href="${to}"><meta http-equiv="refresh" content="0;url=${to}"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="font:16px system-ui,sans-serif;text-align:center;padding:60px 20px"><a href="${to}">Go to 8 Hostel</a></body></html>`;
const OLD = Object.assign(Object.fromEntries(["/", "/rooms/", "/photos/", "/reviews/", "/special-offers/", "/loyalty-program/", "/contacts/", "/about/", "/privacy-policy/", "/terms-of-use/"].map((p) => [p, DOMAIN + p])), { "/booking/": BOOK + "book.html", "/guest-account/": BOOK + "manage.html" });
put("/booking/", go(OLD["/booking/"])); put("/guest-account/", go(OLD["/guest-account/"])); put("/book.html", go(OLD["/booking/"]));
for (const l of LANGS) for (const p of Object.keys(OLD)) put("/" + l + p, go(OLD[p]));
put("/404.html", `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>8 Hostel, Manila</title><script>location.replace(/privacy/i.test(location.pathname)?"/privacy-policy/":/book/i.test(location.pathname)?"${BOOK}book.html":"/");</script></head><body style="font:16px system-ui,sans-serif;text-align:center;padding:60px 20px"><p>Opening 8 Hostel…</p><p><a href="/">Go to the website</a> · <a href="${BOOK}book.html">Book a room</a></p></body></html>`);
put("/sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(PAGES).filter((r) => !draft(r)).map((r) => PAGES[r]).map((p) => `  <url><loc>${DOMAIN}${p}</loc></url>`).join("\n")}\n</urlset>\n`);
put("/robots.txt", `User-agent: *\nAllow: /\nSitemap: ${DOMAIN}/sitemap.xml\n`);
put("/CNAME", "8hostel.com\n"); put("/.nojekyll", "");
