// Corre una lista de pasos (archivo JSON). Pasos: {ir}, {clic:"texto"}, {sel:"css"}, {escribir:[sel,texto]}, {tecla}, {espera}, {foto}, {mapa:true}, {scroll:[sel,x,y]}, {difuminar:[...]}, {medir:[...]}
const fs = require("fs");
const { abrir, ir, foto, mapa, difuminar, difuminarAuto, medir, limpiar, PERMITIDOS } = require("./cap.cjs");
(async () => {
  const pasos = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const { ctx, page, bloqueados } = await abrir();
  const marcas = {};
  try {
    for (const p of pasos) {
      try {
        if (p.clic || p.rol || p.sel) await limpiar(page);
        if (p.permitir !== undefined) { PERMITIDOS.length = 0; if (p.permitir) PERMITIDOS.push(p.permitir); continue; }
        if (p.ir) await ir(page, p.ir, p.espera0 || 3500);
        else if (p.clic) { const l = page.getByText(p.clic, { exact: p.exacto !== false }).filter({ visible: true }); await l.nth(p.n || 0).click({ timeout: 6000 }); await page.waitForTimeout(p.espera || 1800); }
        else if (p.rol) { await page.getByRole(p.rol[0], { name: p.rol[1], exact: true }).filter({ visible: true }).nth(p.n || 0).click({ timeout: 6000 }); await page.waitForTimeout(p.espera || 1800); }
        else if (p.sel) { await page.locator(p.sel).filter({ visible: true }).nth(p.n || 0).click({ timeout: 6000 }); await page.waitForTimeout(p.espera || 1800); }
        else if (p.escribir) { await page.locator(p.escribir[0]).filter({ visible: true }).first().fill(p.escribir[1]); await page.waitForTimeout(p.espera || 2500); }
        else if (p.tecla) { await page.keyboard.press(p.tecla); await page.waitForTimeout(800); }
        else if (p.scroll) { await page.evaluate(([s, x, y]) => { const el = s ? document.querySelector(s) : document.scrollingElement; if (el) el.scrollBy(x, y); }, p.scroll); await page.waitForTimeout(600); }
        else if (p.js) { console.log("js " + String(JSON.stringify(await page.evaluate(p.js))).slice(0, 1500)); }
        else if (p.rueda) { await page.mouse.move(800, 500); await page.mouse.wheel(0, p.rueda); await page.waitForTimeout(700); }
        else if (p.auto) console.log("auto " + (await difuminarAuto(page, p.auto === true ? [] : p.auto, p.op || {})));
        else if (p.difuminar) console.log("difuminados " + (await difuminar(page, p.difuminar)));
        else if (p.medir) { marcas[p.medir[0]] = await medir(page, p.medir.slice(1)); }
        else if (p.foto) { await foto(page, p.foto); console.log("foto " + p.foto + " " + new URL(page.url()).pathname + new URL(page.url()).search); }
        else if (p.mapa) console.log("mapa " + JSON.stringify(await mapa(page)));
      } catch (e) { console.log("FALLO " + JSON.stringify(p).slice(0, 80) + " :: " + e.message.split("\n")[0].slice(0, 140)); if (e.message === "SIN_SESION") break; }
    }
  } finally {
    if (Object.keys(marcas).length) console.log("MARCAS " + JSON.stringify(marcas));
    console.log("BLOQUEADOS " + JSON.stringify([...new Set(bloqueados)]));
    await ctx.close();
  }
})();