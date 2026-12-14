// Vocabulario de la interfaz: todo texto que está escrito en el código (lo demás se considera dato real).
const fs = require("fs"), path = require("path");
const raiz = "C:/Neura/neura-erp-sistemas-propio/src";
const set = new Set();
const norm = (s) => s.toLowerCase().replace(/\s+/g, " ").replace(/^[\s:·•\-–—>«»"'()*]+|[\s:·•\-–—…«»"'()*.,;!?]+$/g, "").trim();
const add = (s) => { const n = norm(s); if (n.length >= 2 && n.length <= 90 && /[a-záéíóúñ]/i.test(n)) set.add(n); };
const andar = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) andar(p); else if (/\.(tsx?|jsx?)$/.test(f.name)) leer(p); } };
function leer(p) {
  const t = fs.readFileSync(p, "utf8");
  for (const m of t.matchAll(/>([^<>{}\n]{2,90})</g)) add(m[1]);
  for (const m of t.matchAll(/>\s*\n?\s*([^<>{}\n]{2,90})\s*\n?\s*(?=<|\{)/g)) add(m[1]);
  for (const m of t.matchAll(/\}\s*([^<>{}\n]{2,60})\s*(?=<|\{)/g)) add(m[1]);
  for (const m of t.matchAll(/"((?:[^"\\\n]|\\.){2,90})"/g)) add(m[1]);
  for (const m of t.matchAll(/'((?:[^'\\\n]|\\.){2,90})'/g)) add(m[1]);
  for (const m of t.matchAll(/`([^`$\n]{2,90})`/g)) add(m[1]);
  for (const m of t.matchAll(/`([^`\n]{2,120})`/g)) for (const parte of m[1].split(/\$\{[^}]*\}/)) add(parte);
}
andar(raiz);
fs.writeFileSync(path.join(__dirname, "vocab.json"), JSON.stringify([...set]));
console.log("vocab", set.size);