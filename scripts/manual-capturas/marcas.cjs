const fs = require("fs"), path = require("path");
const out = {};
for (const f of ["t1.log", "t1b.log"]) { const l = fs.readFileSync(path.join(__dirname, f), "utf8").split(/\r?\n/).find((x) => x.startsWith("MARCAS ")); Object.assign(out, JSON.parse(l.slice(7))); }
fs.writeFileSync(path.join(__dirname, "marcas-t1.json"), JSON.stringify(out));
for (const [img, m] of Object.entries(out)) console.log(img + ": " + Object.entries(m).map(([k, v]) => v ? `${k}=${v.x},${v.y}` : `${k}=NULL`).join(" | "));