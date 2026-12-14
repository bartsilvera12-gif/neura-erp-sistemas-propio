// Capturas del manual: navegador con la sesión del perfil local y SOLO LECTURA.
const R = "C:/Neura/neura-erp-sistemas-propio/node_modules/";
const { chromium } = require(R + "playwright");
const sharp = require(R + "sharp");
const path = require("path");
const BASE = "https://sistemas.neura.com.py";
const DIR = __dirname;

async function abrir() {
  const ctx = await chromium.launchPersistentContext(path.join(DIR, "perfil"), { headless: true, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });
  const bloqueados = [];
  // Solo lectura: se corta todo pedido que no sea GET/HEAD/OPTIONS, salvo renovar la sesión.
  await ctx.route("**/*", (route) => {
    const r = route.request(); const m = r.method();
    if (m === "GET" || m === "HEAD" || m === "OPTIONS") return route.continue();
    const u = new URL(r.url());
    if (u.pathname.startsWith("/auth/v1/token")) return route.continue();
    if (PERMITIDOS.some((p) => u.pathname.startsWith(p))) return route.continue();
    bloqueados.push(m + " " + u.pathname);
    return route.abort();
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  return { ctx, page, bloqueados };
}
/** Lecturas que la app hace por POST (se agregan de a una, después de revisar qué hacen). */
const PERMITIDOS = [];

async function ir(page, ruta, espera = 3500) {
  await page.goto(BASE + ruta, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(espera);
  if (new URL(page.url()).pathname.startsWith("/login")) throw new Error("SIN_SESION");
  await limpiar(page);
}

/** Oculta los avisos flotantes (gastos por aprobar, toasts) para que no tapen la captura. */
async function limpiar(page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll("div,section,aside")) {
      const t = (el.textContent || "").trim().toUpperCase();
      if (!t.startsWith("GASTO POR APROBAR") && !t.startsWith("PAGO POR APROBAR")) continue;
      let n = el;
      while (n.parentElement && getComputedStyle(n).position !== "fixed") n = n.parentElement;
      if (getComputedStyle(n).position === "fixed") n.style.visibility = "hidden";
    }
  });
}

/** Difumina el texto de los elementos que matchean (datos reales). */
async function difuminar(page, selectores) {
  if (!selectores || !selectores.length) return 0;
  return page.evaluate((sels) => {
    let n = 0;
    for (const s of sels) for (const el of document.querySelectorAll(s)) { el.style.filter = "blur(6px)"; n++; }
    return n;
  }, selectores);
}

/** Posición (% de la captura) del borde izquierdo y el centro vertical de cada texto. */
async function medir(page, textos) {
  const out = {};
  for (const t of textos || []) {
    out[t] = await page.evaluate((txt) => {
      const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
      const flojo = (s) => norm(s).replace(/^[^\p{L}\p{N}]+/u, "").toLowerCase();
      const obj = txt.toLowerCase();
      const dlgs = [...document.querySelectorAll("[role=dialog],[aria-modal=true]")].filter((d) => d.getBoundingClientRect().width > 50);
      const raiz = dlgs.length ? dlgs[dlgs.length - 1] : document;
      const cands = [...raiz.querySelectorAll("button,a,label,input,textarea,select,[role=tab],[role=button],th,h1,h2,h3,h4,span,p,div")];
      let mejor = null, nivel = 9;
      for (const el of cands) {
        let n = 9;
        if (norm(el.getAttribute("placeholder")) === txt || norm(el.getAttribute("aria-label")) === txt || norm(el.getAttribute("title")) === txt || norm(el.textContent) === txt) n = 0;
        else if (el.tagName === "SELECT" && norm(el.selectedOptions[0]?.textContent) === txt) n = 0;
        else if (flojo(el.textContent) === obj && (el.children.length === 0 || /^(BUTTON|A|TH|LABEL)$/.test(el.tagName) || el.getAttribute("role"))) n = 1;
        if (n === 9) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || r.left > innerWidth) continue;
        const arriba = document.elementFromPoint(Math.min(r.left + r.width / 2, innerWidth - 1), r.top + r.height / 2);
        if (arriba && !(el.contains(arriba) || arriba.contains(el))) continue;
        if (n < nivel || (n === nivel && r.width * r.height < mejor.width * mejor.height)) { mejor = r; nivel = n; }
      }
      if (!mejor) return null;
      return { xd: Math.round((mejor.right / innerWidth) * 1000) / 10, x: Math.round((mejor.left / innerWidth) * 1000) / 10, y: Math.round(((mejor.top + mejor.height / 2) / innerHeight) * 1000) / 10, w: Math.round(mejor.width) };
    }, t);
  }
  return out;
}
/** Captura cruda (png 1920x1200) + vista chica para revisar. */
async function foto(page, nombre) {
  await limpiar(page);
  await page.waitForTimeout(250);
  const png = path.join(DIR, "crudas", nombre + ".png");
  await page.screenshot({ path: png });
  await sharp(png).resize({ width: 1100 }).jpeg({ quality: 70 }).toFile(path.join(DIR, "crudas", nombre + ".vista.jpg"));
  return png;
}

/** Texto visible resumido: títulos, botones, pestañas y campos (para escribir la guía). */
async function mapa(page) {
  return page.evaluate(() => {
    const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
    const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.top < innerHeight && r.bottom > 0; };
    const uniq = (a) => [...new Set(a.filter(Boolean))];
    const dlg = [...document.querySelectorAll("[role=dialog],[aria-modal=true]")].filter(vis).pop(); const main = dlg || document.querySelector("main") || document.body;
    return {
      titulos: uniq([...main.querySelectorAll("h1,h2,h3")].filter(vis).map((e) => norm(e.textContent).slice(0, 60))).slice(0, 25),
      botones: uniq([...main.querySelectorAll("button,[role=tab],a[href]")].filter(vis).map((e) => norm(e.textContent || e.getAttribute("aria-label") || e.getAttribute("title")).slice(0, 40))).slice(0, 70),
      campos: uniq([...main.querySelectorAll("input,textarea,select")].filter(vis).map((e) => norm(e.getAttribute("placeholder") || e.getAttribute("aria-label") || e.name).slice(0, 50))).slice(0, 30),
      etiquetas: uniq([...main.querySelectorAll("label,th")].filter(vis).map((e) => norm(e.textContent).slice(0, 40))).slice(0, 40),
    };
  });
}
/**
 * Difumina todo texto que NO sea de la interfaz (no está escrito en el código): clientes, montos,
 * teléfonos, chats. Lo desconocido se difumina siempre. `mantener`: textos de catálogo que sí se dejan
 * (nombres de estados, tipos). `zonas`: dónde mirar (por defecto main + ventanas abiertas).
 */
const VOCAB = require("./vocab.json");
async function difuminarAuto(page, mantener = [], op = {}) {
  return page.evaluate(([vocab, mant, op]) => {
    const V = new Set(vocab);
    const norm = (s) => s.toLowerCase().replace(/\s+/g, " ").replace(/^[\s:·•\-–—>«»"'()*]+|[\s:·•\-–—…«»"'()*.,;!?]+$/g, "").trim();
    for (const m of mant) V.add(norm(m));
    const inocuo = (t) => /^[\d\s/:.,%\-–—+()#·•|↕↑↓→←×x]*$/.test(t) && !/\d{1,3}([.,]\d{3})+/.test(t) && t.replace(/\D/g, "").length <= 4
      || /^\d{1,2}\/\d{1,2}(\/\d{2,4})?([,\s]+\d{1,2}:\d{2}(:\d{2})?(\s*[ap]\.?\s*m\.?)?)?$/i.test(t) || /^\d{1,2}:\d{2}$/.test(t) || /^\d{4}-\d{2}(-\d{2})?$/.test(t);
    const conocido = (t) => {
      const n = norm(t); if (!n) return true;
      if (/bartsilvera|github\.com|https?:|www\.|@[a-z0-9]|\.(com|py|net|lat|org)\b/i.test(t)) return false;
      if (!/[\p{L}\p{N}]/u.test(t)) return true;
      if (V.has(n) || inocuo(n)) return true;
      const sinNum = norm(n.replace(/\d+/g, " ")); if (sinNum && V.has(sinNum) && n.replace(/\D/g, "").length <= 4) return true;
      const partes = n.split(/\s*[·|/:,(]\s*|\s+-\s+/).map(norm).filter(Boolean);
      return partes.length > 1 && partes.every((p) => V.has(p) || inocuo(p) || (V.has(norm(p.replace(/\d+/g, " "))) && p.replace(/\D/g, "").length <= 4));
    };
    const zonas = [...document.querySelectorAll(op.zonas || "main, [role=dialog], [aria-modal=true], [data-radix-popper-content-wrapper], [role=listbox], [role=menu]")];
    let n = 0; const vistos = new Set();
    for (const z of zonas) {
      const w = document.createTreeWalker(z, NodeFilter.SHOW_TEXT);
      const nodos = []; while (w.nextNode()) nodos.push(w.currentNode);
      for (const nodo of nodos) {
        const txt = nodo.nodeValue || ""; if (!txt.trim()) continue;
        const padre = nodo.parentElement; if (!padre || vistos.has(nodo) || padre.closest("script,style,[data-nodifuminar]")) continue;
        if (conocido(txt)) continue;
        // Texto partido en varios nodos ("Hay {n} ejecuciones"): si el elemento entero es conocido, se deja.
        if (padre.childNodes.length > 1 && padre.children.length === 0 && conocido(padre.textContent || "")) continue;
        const sp = document.createElement("span"); sp.style.filter = "blur(5px)"; sp.dataset.dif = "1";
        nodo.replaceWith(sp); sp.appendChild(nodo); n++;
      }
      for (const el of z.querySelectorAll("input, textarea")) {
        if (["checkbox", "radio", "date", "month", "number"].includes(el.type) && el.type !== "number") continue;
        if (el.value && !conocido(el.value)) { el.style.filter = "blur(5px)"; n++; }
      }
      for (const el of z.querySelectorAll("select")) { const o = el.selectedOptions[0]; if (o && !conocido(o.textContent || "")) { el.style.filter = "blur(5px)"; n++; } }
      for (const el of z.querySelectorAll(op.imagenes === false ? "x-nada" : "img")) { if (!/logo|icon/i.test(el.src + el.alt + el.className)) { el.style.filter = "blur(10px)"; n++; } }
    }
    return n;
  }, [VOCAB, mantener, op]);
}
module.exports = { difuminarAuto, abrir, ir, limpiar, difuminar, medir, foto, mapa, BASE, DIR };