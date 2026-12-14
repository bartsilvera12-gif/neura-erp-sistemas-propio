const sharp = require("C:/Neura/neura-erp-sistemas-propio/node_modules/sharp");
const path = require("path");
(async () => {
  const [out, ...ns] = process.argv.slice(2); const W = 780, H = Math.round(780 * 800 / 1280);
  const comp = [];
  for (let i = 0; i < ns.length; i++) comp.push({ input: await sharp(path.join(__dirname, "crudas", ns[i] + ".png")).resize({ width: W }).toBuffer(), left: (i % 2) * (W + 8), top: Math.floor(i / 2) * (H + 8) });
  await sharp({ create: { width: W * 2 + 8, height: (H + 8) * Math.ceil(ns.length / 2), channels: 3, background: "#f00" } }).composite(comp).jpeg({ quality: 72 }).toFile(path.join(__dirname, "crudas", out + ".jpg"));
})();