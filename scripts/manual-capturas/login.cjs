// Abre una ventana para que la persona inicie sesión; la sesión queda en el perfil local.
const { chromium } = require("C:/Neura/neura-erp-sistemas-propio/node_modules/playwright");
(async () => {
  const ctx = await chromium.launchPersistentContext(process.argv[2], { headless: false, viewport: null, args: ["--window-size=1100,800"] });
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.goto("https://sistemas.neura.com.py/login");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 15 * 60 * 1000 });
  await page.waitForTimeout(4000);
  console.log("SESION_OK", new URL(page.url()).pathname);
  await ctx.close();
})().catch((e) => { console.log("ERROR", e.message.slice(0, 200)); process.exit(1); });