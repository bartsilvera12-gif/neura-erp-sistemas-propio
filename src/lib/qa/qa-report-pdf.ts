/**
 * NEURA QA CENTER — generación del PDF de reporte de un run.
 *
 * Extraído de `/api/qa/runs/[id]/report/route.ts` para que lo use tanto el
 * endpoint (descarga HTTP) como el sync al CRM (adjuntar PDF en "Capturas"
 * del ticket de observación). Devuelve `Buffer` + nombre de archivo.
 */

import PDFDocument from "pdfkit";
import { buildQaRepo } from "./route-helpers";

const COLOR = {
  marca:    "#0B3A3D",
  cyan:     "#0EA5E9",
  rose:     "#DC2626",
  emerald:  "#059669",
  slateDeep:"#0F172A",
  slate:    "#475569",
  slateMuted:"#94A3B8",
  slateBg:  "#F8FAFC",
  slateLine:"#E2E8F0",
} as const;

type RepoNN = NonNullable<ReturnType<typeof buildQaRepo>>;
type RunLike = Awaited<ReturnType<RepoNN["getRun"]>>;
type ResultLike = Awaited<ReturnType<RepoNN["listResultsForRun"]>>[number];
type ProjectLike = Awaited<ReturnType<RepoNN["getProject"]>>;
type SuiteLike = Awaited<ReturnType<RepoNN["getSuite"]>>;

export type PdfRunResult = {
  buffer: Buffer;
  filename: string;
  failed: number;
  passed: number;
  skipped: number;
};

export type GenerarPdfRunError =
  | { ok: false; status: 400 | 500; message: string };

export async function generarPdfRun(
  runId: string
): Promise<{ ok: true } & PdfRunResult | GenerarPdfRunError> {
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!UUID_RE.test(runId)) return { ok: false, status: 400, message: "id debe ser UUID" };

  const repo = buildQaRepo();
  if (!repo) return { ok: false, status: 500, message: "QA_DB_URL no configurada" };

  const run = await repo.getRun(runId);
  if (!run) return { ok: false, status: 500, message: "run no encontrado" };
  const project = await repo.getProject(run.project_id);
  const suite = await repo.getSuite(run.suite_id);
  const results = await repo.listResultsForRun(runId);

  const buffer = await construirPdf({ run, project, suite, results });
  const filename = `qa-report-${project?.slug ?? "run"}-${runId.slice(0, 8)}.pdf`;

  const vistos = new Set<string>();
  const dedup = results.filter((r) => {
    const k = `${r.spec_file}|${r.test_title}|${r.status}`;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
  const failed = dedup.filter((r) => r.status === "failed" || r.status === "timed_out").length;
  const passed = dedup.filter((r) => r.status === "passed").length;
  const skipped = dedup.filter((r) => r.status === "skipped").length;

  return { ok: true, buffer, filename, failed, passed, skipped };
}

function safe(txt: unknown): string {
  if (txt == null) return "";
  return String(txt)
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[•‣◦]/g, "-")
    .replace(/…/g, "...")
    .replace(/·/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[^\x00-\xFF]/g, "?")
    .trim();
}

async function construirPdf(args: {
  run: NonNullable<RunLike>;
  project: ProjectLike;
  suite: SuiteLike;
  results: ReadonlyArray<ResultLike>;
}): Promise<Buffer> {
  const { run, project, suite, results } = args;
  const doc = new PDFDocument({ size: "A4", margin: 50, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });

  const vistos = new Set<string>();
  const dedup = results.filter((r) => {
    const k = `${r.spec_file}|${r.test_title}|${r.status}`;
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });

  const fallidos = dedup.filter((r) => r.status === "failed" || r.status === "timed_out");
  const exitosos = dedup.filter((r) => r.status === "passed");
  const omitidos = dedup.filter((r) => r.status === "skipped");
  const aptoParaEntrega = fallidos.length === 0 && dedup.length > 0;

  const W = doc.page.width;
  const H = doc.page.height;
  const M = 50;
  const CW = W - 2 * M;
  let y = M;
  const nuevaPaginaSiHaceFalta = (needed: number = 80): void => {
    if (y + needed > H - 50) { doc.addPage(); y = M; }
  };

  doc.rect(0, 0, W, 180).fill(COLOR.marca);
  doc.fillColor("#FFFFFF").fontSize(10).font("Helvetica").text(safe("NEURA QA CENTER"), M, 45);
  doc.fontSize(9).fillColor("rgba(255,255,255,0.7)").text(safe("REPORTE DE EJECUCION AUTOMATIZADA"), M, 60);
  doc.fontSize(22).font("Helvetica-Bold").fillColor("#FFFFFF")
    .text(safe(project?.name ?? "Proyecto QA"), M, 85, { width: CW });
  doc.fontSize(10).font("Helvetica").fillColor("rgba(255,255,255,0.85)")
    .text(
      safe(`Run #${run.id.slice(0, 8)}   -   ${suite?.name ?? "Suite"}   -   ${formatearFecha(run.created_at)}`),
      M, 150, { width: CW }
    );
  y = 210;

  const vColor = aptoParaEntrega ? COLOR.emerald : fallidos.length > 0 ? COLOR.rose : COLOR.slate;
  const vTexto = aptoParaEntrega
    ? "APTO PARA ENTREGA"
    : fallidos.length > 0
    ? `NO APTO - ${fallidos.length} FALLA${fallidos.length > 1 ? "S" : ""} DETECTADA${fallidos.length > 1 ? "S" : ""}`
    : "SIN DATOS SUFICIENTES";

  doc.rect(M, y, CW, 90).fillAndStroke(COLOR.slateBg, COLOR.slateLine);
  doc.fillColor(COLOR.slate).fontSize(9).font("Helvetica").text("VEREDICTO DE LA EJECUCION", M + 16, y + 14);
  doc.fillColor(vColor).fontSize(18).font("Helvetica-Bold").text(safe(vTexto), M + 16, y + 32);
  doc.fillColor(COLOR.slate).fontSize(10).font("Helvetica")
    .text(safe(`${dedup.length} caso(s) evaluado(s)  -  ${exitosos.length} OK  -  ${fallidos.length} fallas  -  ${omitidos.length} omitidos`), M + 16, y + 62);
  y += 110;

  doc.fillColor(COLOR.marca).fontSize(13).font("Helvetica-Bold").text("Datos del proyecto", M, y);
  y += 18;
  doc.rect(M, y, 40, 2).fill(COLOR.marca);
  y += 10;
  const filasDatos: Array<[string, string]> = [
    ["ERP", project?.name ?? "-"],
    ["Repositorio", project?.repo_url ?? "-"],
    ["Entorno probado", run.target_base_url || "-"],
    ["Duracion del run", run.duration_ms != null ? `${(run.duration_ms / 1000).toFixed(1)} s` : "-"],
    ["Estado del run", traducirStatus(run.status)],
  ];
  for (const [k, v] of filasDatos) {
    doc.fillColor(COLOR.slate).fontSize(9).font("Helvetica-Bold").text(safe(k), M, y, { width: 110 });
    doc.fillColor(COLOR.slateDeep).fontSize(10).font("Helvetica").text(safe(v), M + 120, y, { width: CW - 120 });
    y += 16;
  }
  y += 10;

  if (fallidos.length > 0) {
    nuevaPaginaSiHaceFalta(60);
    doc.fillColor(COLOR.rose).fontSize(14).font("Helvetica-Bold").text(safe(`Bugs detectados (${fallidos.length})`), M, y);
    y += 20;
    doc.rect(M, y - 2, 50, 2).fill(COLOR.rose);
    y += 10;
    fallidos.forEach((r, idx) => {
      nuevaPaginaSiHaceFalta(140);
      const titulo = safe(r.test_title);
      const detalle = safe(r.error_message ?? "(sin detalle del error)");
      const modulo = safe(inferirModulo(r.spec_file));

      doc.rect(M, y, 4, 70).fill(COLOR.rose);
      doc.fillColor(COLOR.slateDeep).fontSize(11).font("Helvetica-Bold")
        .text(safe(`#${idx + 1}  ${titulo}`), M + 14, y, { width: CW - 14 });
      doc.fillColor(COLOR.slate).fontSize(9).font("Helvetica")
        .text(safe(`Modulo: ${modulo}   URL: ${run.target_base_url || "-"}`), M + 14, y + 18, { width: CW - 14 });
      y += 40;

      doc.font("Courier").fontSize(9);
      const alturaError = Math.max(50, doc.heightOfString(detalle, { width: CW - 30 }) + 24);
      nuevaPaginaSiHaceFalta(alturaError + 10);
      doc.rect(M, y, CW, alturaError).fillAndStroke("#FEF2F2", "#FECACA");
      doc.fillColor(COLOR.rose).fontSize(8).font("Helvetica-Bold").text("DETALLE PARA EL PROGRAMADOR", M + 14, y + 8);
      doc.fillColor(COLOR.slateDeep).fontSize(9).font("Courier").text(detalle, M + 14, y + 22, { width: CW - 30 });
      y += alturaError + 14;
    });
    y += 10;
  }

  if (exitosos.length > 0) {
    nuevaPaginaSiHaceFalta(60);
    doc.fillColor(COLOR.emerald).fontSize(13).font("Helvetica-Bold").text(safe(`Pruebas exitosas (${exitosos.length})`), M, y);
    y += 20;
    doc.rect(M, y - 2, 50, 2).fill(COLOR.emerald);
    y += 10;
    for (const r of exitosos) {
      nuevaPaginaSiHaceFalta(16);
      doc.fillColor(COLOR.emerald).fontSize(9).font("Helvetica-Bold").text("[OK]", M, y);
      doc.fillColor(COLOR.slateDeep).fontSize(9).font("Helvetica").text(safe(r.test_title), M + 30, y, { width: CW - 30 });
      y += 13;
    }
    y += 10;
  }

  nuevaPaginaSiHaceFalta(140);
  doc.fillColor(COLOR.marca).fontSize(13).font("Helvetica-Bold").text("Conclusion", M, y);
  y += 20;
  doc.rect(M, y - 2, 40, 2).fill(COLOR.marca);
  y += 10;
  const conclusionTexto = aptoParaEntrega
    ? "Todas las verificaciones ejecutadas por el agente QA concluyeron sin hallazgos. El ERP puede avanzar al proceso de entrega."
    : fallidos.length > 0
    ? `Se detectaron ${fallidos.length} hallazgo(s) que requieren correccion antes de entregar al cliente. Revisa la seccion "Bugs detectados" con el detalle tecnico de cada error.`
    : "El agente QA no pudo completar las verificaciones minimas. Revisa la ejecucion y reintenta antes de evaluar la aptitud para entrega.";
  doc.fillColor(COLOR.slateDeep).fontSize(11).font("Helvetica")
    .text(safe(conclusionTexto), M, y, { width: CW, align: "justify", lineGap: 3 });
  y += 60;

  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.fillColor(COLOR.slateMuted).fontSize(8).font("Helvetica")
      .text(
        safe(`NEURA QA Center  -  Run ${run.id.slice(0, 8)}  -  Pagina ${i - range.start + 1} de ${range.count}`),
        M, H - 35, { width: CW, align: "center" }
      );
  }

  doc.end();
  return done;
}

function inferirModulo(specFile: string): string {
  const m = specFile.match(/^ai-direct\/(.+)\.spec\.ts$/);
  if (m) return m[1].replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const m2 = specFile.match(/^erp-neura-(.+?)\.spec\.ts$/);
  if (m2) return m2[1];
  return specFile.replace(/\.spec\.ts$/, "");
}

function traducirStatus(s: string): string {
  const map: Record<string, string> = {
    passed: "Exitoso",
    failed: "Con fallas",
    aborted: "Abortado",
    error: "Error del runner",
    running: "En ejecución",
    queued: "En cola",
  };
  return map[s] ?? s;
}

function formatearFecha(iso: string): string {
  try {
    return new Date(iso).toLocaleString("es-PY", {
      day: "2-digit", month: "long", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return iso;
  }
}
