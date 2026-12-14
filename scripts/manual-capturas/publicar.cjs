const fs = require("fs"), path = require("path"), sharp = require("sharp");
const S = process.argv[2];
(async () => {
  let pg = fs.readFileSync("src/app/manual/page.tsx", "utf8");
  pg = pg.replace("Expand, FolderKanban,", "Expand, FolderKanban, Gauge, ShieldCheck,").replace('detalle: "Cómo viene el trabajo: estados, tiempos y carga del equipo", Icono: BarChart3', 'detalle: "Cómo viene el trabajo: estados, tiempos y carga del equipo", Icono: Gauge');
  fs.writeFileSync("src/app/manual/page.tsx", pg);
  const med = JSON.parse(fs.readFileSync(path.join(S, "marcas-t1.json"), "utf8"));
  const mj = JSON.parse(fs.readFileSync("src/lib/manual/marcas.json", "utf8"));
  const nuevas = Object.keys(med);
  // marcas usadas por imagen en el contenido
  const usadas = {}; let img = null;
  for (const l of fs.readFileSync("src/lib/manual/contenido.ts", "utf8").split(/\r?\n/)) {
    const i = l.match(/\bimg: "([^"]+)"/); if (i) img = i[1];
    for (const m of l.matchAll(/marca: "([^"]+)"/g)) (usadas[img] ??= new Set()).add(m[1]);
  }
  const faltan = [];
  for (const im of nuevas) {
    const quiero = new Set([...(usadas[im] ?? []), ...(im.startsWith("panel-") ? Object.keys(med[im]) : [])]);
    const o = {};
    for (const k of quiero) { const v = med[im][k]; if (!v) { faltan.push(im + " :: " + k); continue; } o[k] = { x: v.x, y: v.y }; }
    mj.neura[im] = o;
    await sharp(path.join(S, "crudas", im + ".png")).webp({ quality: 82 }).toFile("public/guias/neura/" + im + ".webp");
  }
  // imágenes usadas que no existen
  for (const im of Object.keys(usadas)) if (!fs.existsSync("public/guias/neura/" + im + ".webp")) faltan.push("SIN IMAGEN " + im);
  for (const im of Object.keys(usadas)) if (!nuevas.includes(im)) for (const k of usadas[im]) if (!mj.neura[im]?.[k]) faltan.push("(vieja) " + im + " :: " + k);
  fs.writeFileSync("src/lib/manual/marcas.json", JSON.stringify(mj, null, 1) + "\n");
  console.log("imagenes", nuevas.length, "\nFALTAN:\n" + faltan.join("\n"));
})();