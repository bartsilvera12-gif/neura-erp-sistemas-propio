/**
 * Scheduler Fastrax → Neura ERP.
 * Lanza los scripts de sync en los horarios configurados.
 *
 * Variables de entorno obligatorias (ver .env.example):
 *   FASTRAX_URL, FASTRAX_COD, FASTRAX_PAS
 *   SUPABASE_DB_URL  (postgres://...)
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *
 * Variables opcionales (override de cron):
 *   CRON_STOCK      (default "*\/30 * * * *")
 *   CRON_CATALOGO   (default "0 3 * * *")
 *   CRON_IMAGENES   (default "0 4 * * 0")   -- domingo 4am
 *   CRON_CAT_FOTOS  (default "30 3 * * *")  -- 03:30 todos los días (después del catálogo)
 *   TZ              (ej "America/Asuncion")
 *   FASTRAX_PEDIDOS_AUTO=1  enciende el envío de pedidos a Fastrax y la lectura de su estado
 *                           (CRON_PEDIDOS, CRON_ESTADO). Sin eso, esas dos tareas no corren.
 */
import cron from "node-cron";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = resolve(__dirname, "..", "scripts", "fastrax");
const TZ = process.env.TZ ?? "America/Asuncion";

type Job = {
  name: string;
  schedule: string;
  script: string;
  args: string[];
  // Evita que corra 2 veces en paralelo
  running: boolean;
};

// El envío de pedidos del Market a Fastrax (pedidos reales al proveedor) va APAGADO salvo
// que se encienda a propósito con FASTRAX_PEDIDOS_AUTO=1.
const PEDIDOS_AUTO = process.env.FASTRAX_PEDIDOS_AUTO === "1";
const JOBS_PEDIDOS = new Set(["pedidos-fastrax", "estado-fastrax"]);

const todos: Job[] = [
  {
    name: "stock-precio",
    schedule: process.env.CRON_STOCK ?? "*/30 * * * *",
    script: "sync-stock-precio.ts",
    args: ["--confirm"],
    running: false,
  },
  {
    // Pedidos que un usuario mandó a Fastrax desde el ERP ("Pedir a Fastrax"). Va siempre
    // encendido: solo envía lo que alguien pidió enviar, nada automático.
    name: "pedidos-erp",
    schedule: process.env.CRON_PEDIDOS_ERP ?? "* * * * *",
    script: "send-pedidos-erp.ts",
    args: [],
    running: false,
  },
  {
    name: "pedidos-fastrax",
    schedule: process.env.CRON_PEDIDOS ?? "*/5 * * * *",
    script: "send-pedidos-fastrax.ts",
    args: [],
    running: false,
  },
  {
    name: "estado-fastrax",
    schedule: process.env.CRON_ESTADO ?? "*/10 * * * *",
    script: "sync-estado-fastrax.ts",
    args: [],
    running: false,
  },
  {
    name: "catalogo",
    schedule: process.env.CRON_CATALOGO ?? "0 3 * * *",
    script: "sync-productos.ts",
    args: ["--confirm", "--page-size=200", "--detail-batch=100"],
    running: false,
  },
  {
    name: "categorias-fotos",
    schedule: process.env.CRON_CAT_FOTOS ?? "30 3 * * *",
    script: "set-categorias-fotos.ts",
    args: ["--confirm"],
    running: false,
  },
  {
    name: "imagenes",
    schedule: process.env.CRON_IMAGENES ?? "0 4 * * 0",
    script: "sync-imagenes-full.ts",
    args: ["--confirm", "--concurrency=6", "--img-max=10"],
    running: false,
  },
  {
    // Controlador: después de las tareas de la madrugada compara el ERP contra Fastrax y
    // revisa datos e imágenes. Solo lee; sale con error si encuentra algo grave.
    name: "control",
    schedule: process.env.CRON_CONTROL ?? "30 5 * * *",
    script: "verificar-sync.ts",
    args: [],
    running: false,
  },
];
const jobs = todos.filter((j) => PEDIDOS_AUTO || !JOBS_PEDIDOS.has(j.name));

function stamp(): string {
  return new Date().toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

function runJob(job: Job): Promise<number> {
  if (job.running) {
    console.log(`[${stamp()}] [${job.name}] YA está corriendo, se salta esta ejecución.`);
    return Promise.resolve(-1);
  }
  job.running = true;
  const scriptPath = join(SCRIPTS_DIR, job.script);
  console.log(`[${stamp()}] [${job.name}] ▶ iniciando: tsx ${scriptPath} ${job.args.join(" ")}`);
  return new Promise((resolveP) => {
    const child = spawn("npx", ["tsx", scriptPath, ...job.args], {
      cwd: resolve(__dirname, ".."), // raíz ERP (tiene .env.local y node_modules)
      stdio: "inherit",
      shell: process.platform === "win32",
      env: process.env,
    });
    const t0 = Date.now();
    child.on("exit", (code) => {
      job.running = false;
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(`[${stamp()}] [${job.name}] ◉ finalizó exit=${code} en ${secs}s`);
      resolveP(code ?? -1);
    });
    child.on("error", (err) => {
      job.running = false;
      console.error(`[${stamp()}] [${job.name}] ✗ error:`, err.message);
      resolveP(-2);
    });
  });
}

console.log(`[${stamp()}] Scheduler iniciado · TZ=${TZ} · ${jobs.length} jobs programados · envío de pedidos a Fastrax: ${PEDIDOS_AUTO ? "ENCENDIDO" : "apagado"}`);
for (const j of jobs) {
  console.log(`  - ${j.name.padEnd(20)} ${j.schedule}  → ${j.script}`);
  if (!cron.validate(j.schedule)) {
    console.error(`✗ cron inválido para job ${j.name}: ${j.schedule}`);
    process.exit(1);
  }
  cron.schedule(j.schedule, () => { runJob(j); }, { timezone: TZ });
}

// Manejo elegante de SIGTERM/SIGINT (Coolify/Docker)
let shuttingDown = false;
function shutdown(sig: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[${stamp()}] ${sig} recibido. Cerrando scheduler.`);
  // Espera 10s por si hay un job corriendo
  setTimeout(() => process.exit(0), 10000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// Señal de vida para el HEALTHCHECK del contenedor (archivo tocado cada minuto).
function latido() {
  try { writeFileSync("/tmp/worker-alive", String(Date.now())); } catch { /* fuera de Docker */ }
}
latido();
setInterval(latido, 60 * 1000);

// Ping inicial para saber que el process está vivo
setInterval(() => {
  const runningNow = jobs.filter(j => j.running).map(j => j.name);
  console.log(`[${stamp()}] heartbeat · corriendo=${runningNow.length ? runningNow.join(",") : "(ninguno)"}`);
}, 60 * 60 * 1000); // cada hora
