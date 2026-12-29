/**
 * Presupuesto de venta — PDF (pdf-lib, mismas fuentes estándar que el recibo y el KuDE).
 * Una hoja A4 por cada tramo de productos; el total, las condiciones y el pie van al final.
 */
import fs from "node:fs";
import path from "node:path";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";

const W = 595.28;
const H = 841.89;
const M = 42;
const ACENTO: RGB = rgb(0.16, 0.5, 0.52);
const FONDO: RGB = rgb(0.93, 0.97, 0.97);
const NEGRO: RGB = rgb(0.1, 0.12, 0.15);
const GRIS: RGB = rgb(0.42, 0.45, 0.5);
const LINEA: RGB = rgb(0.86, 0.88, 0.9);

export type DatosPresupuestoPdf = {
  numero: number;
  fecha: string; // ISO
  valido_hasta: string; // YYYY-MM-DD
  emisor: { nombre: string; ruc: string | null; telefono: string | null; email: string | null; direccion: string | null };
  cliente: { nombre: string; documento: string | null; telefono: string | null; email: string | null };
  vendedor: string | null;
  items: { nombre: string; sku: string | null; cantidad: number; precio_unitario: number; subtotal: number }[];
  total: number;
  condiciones: string | null;
};

/** Las fuentes estándar solo dibujan Latin-1: lo demás se reemplaza para que no falle el PDF. */
function limpio(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201C\u201D\u2033]/g, '"').replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...").replace(/\u2022/g, "-").replace(/[\t\r]/g, " ")
    .replace(/[^\n\x20-\x7E\xA1-\xFF]/g, "");
}

function partir(texto: string, fuente: PDFFont, tam: number, ancho: number): string[] {
  const out: string[] = [];
  for (const parrafo of limpio(texto).split("\n")) {
    let linea = "";
    for (const palabra of parrafo.split(/\s+/).filter(Boolean)) {
      const prueba = linea ? `${linea} ${palabra}` : palabra;
      if (fuente.widthOfTextAtSize(prueba, tam) <= ancho || !linea) linea = prueba;
      else { out.push(linea); linea = palabra; }
    }
    out.push(linea);
  }
  return out;
}

const gs = (n: number) => `Gs. ${Math.round(Number(n) || 0).toLocaleString("es-PY")}`;
const dia = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;
const cant = (n: number) => Number(n).toLocaleString("es-PY", { maximumFractionDigits: 3 });

function logo(): Uint8Array | null {
  try {
    const p = path.join(process.cwd(), "public", "logo-neura.png");
    return fs.existsSync(p) ? new Uint8Array(fs.readFileSync(p)) : null;
  } catch {
    return null;
  }
}

export async function buildPresupuestoPdf(d: DatosPresupuestoPdf): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Presupuesto ${d.numero}`);
  const f = await pdf.embedFont(StandardFonts.Helvetica);
  const b = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;

  const t = (s: string, x: number, yy: number, tam: number, fuente: PDFFont = f, color: RGB = NEGRO) =>
    page.drawText(limpio(s), { x, y: yy, size: tam, font: fuente, color });
  const der = (s: string, xDer: number, yy: number, tam: number, fuente: PDFFont = f, color: RGB = NEGRO) =>
    t(s, xDer - fuente.widthOfTextAtSize(limpio(s), tam), yy, tam, fuente, color);
  const raya = (yy: number) => page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: 0.7, color: LINEA });

  // ── Encabezado: empresa a la izquierda, número y fechas a la derecha
  let yEmisor = y - 12;
  const bytes = logo();
  if (bytes) {
    try {
      const img = await pdf.embedPng(bytes);
      const alto = 38;
      const ancho = Math.min(150, (img.width / img.height) * alto);
      page.drawImage(img, { x: M, y: y - alto, width: ancho, height: (ancho / img.width) * img.height });
      yEmisor = y - alto - 16;
    } catch { /* sin logo */ }
  }
  t(d.emisor.nombre, M, yEmisor, 11, b);
  let ye = yEmisor - 13;
  for (const linea of [d.emisor.ruc ? `RUC ${d.emisor.ruc}` : "", d.emisor.direccion ?? "", [d.emisor.telefono, d.emisor.email].filter(Boolean).join("  ·  ")].filter(Boolean)) {
    t(linea, M, ye, 8.5, f, GRIS);
    ye -= 11;
  }
  der("PRESUPUESTO", W - M, y - 18, 20, b, ACENTO);
  der(`N° ${String(d.numero).padStart(4, "0")}`, W - M, y - 36, 12, b);
  der(`Fecha: ${dia(new Date(d.fecha).toLocaleDateString("en-CA", { timeZone: "America/Asuncion" }))}`, W - M, y - 52, 9, f, GRIS);
  der(`Válido hasta: ${dia(d.valido_hasta)}`, W - M, y - 64, 9, b);
  y = Math.min(ye, y - 74) - 6;
  raya(y);
  y -= 18;

  // ── Cliente y vendedor
  t("CLIENTE", M, y, 7.5, b, GRIS);
  if (d.vendedor) t("ATENDIDO POR", W / 2 + 40, y, 7.5, b, GRIS);
  y -= 14;
  t(d.cliente.nombre, M, y, 11, b);
  if (d.vendedor) t(d.vendedor, W / 2 + 40, y, 10, f);
  y -= 13;
  for (const linea of [d.cliente.documento ? `RUC / CI: ${d.cliente.documento}` : "", d.cliente.telefono ? `Tel.: ${d.cliente.telefono}` : "", d.cliente.email ?? ""].filter(Boolean)) {
    t(linea, M, y, 9, f, GRIS);
    y -= 12;
  }
  y -= 8;

  // ── Tabla de productos
  const X_CANT = 372, X_PRECIO = 462, X_SUB = W - M - 8, ANCHO_DESC = 280;
  const cabecera = () => {
    page.drawRectangle({ x: M, y: y - 20, width: W - 2 * M, height: 20, color: FONDO });
    t("DESCRIPCIÓN", M + 8, y - 13.5, 8, b, ACENTO);
    der("CANT.", X_CANT, y - 13.5, 8, b, ACENTO);
    der("PRECIO UNIT.", X_PRECIO, y - 13.5, 8, b, ACENTO);
    der("SUBTOTAL", X_SUB, y - 13.5, 8, b, ACENTO);
    y -= 20;
  };
  cabecera();
  for (const it of d.items) {
    const lineas = partir(it.nombre, f, 9.5, ANCHO_DESC);
    const alto = lineas.length * 12 + (it.sku ? 10 : 0) + 10;
    if (y - alto < 110) {
      page = pdf.addPage([W, H]);
      y = H - M;
      cabecera();
    }
    let yy = y - 14;
    for (const l of lineas) { t(l, M + 8, yy, 9.5); yy -= 12; }
    if (it.sku) t(`Código ${it.sku}`, M + 8, yy + 1, 7.5, f, GRIS);
    der(cant(it.cantidad), X_CANT, y - 14, 9.5);
    der(gs(it.precio_unitario), X_PRECIO, y - 14, 9.5);
    der(gs(it.subtotal), X_SUB, y - 14, 9.5, b);
    y -= alto;
    raya(y);
  }

  // ── Total
  if (y < 150) { page = pdf.addPage([W, H]); y = H - M; }
  y -= 14;
  page.drawRectangle({ x: W - M - 230, y: y - 30, width: 230, height: 30, color: FONDO });
  t("TOTAL", W - M - 220, y - 20, 10, b, ACENTO);
  der(gs(d.total), X_SUB, y - 21, 15, b);
  y -= 44;
  der("Precios en guaraníes, IVA incluido.", W - M, y, 8.5, f, GRIS);
  y -= 26;

  // ── Condiciones
  if (d.condiciones?.trim()) {
    const lineas = partir(d.condiciones, f, 9.5, W - 2 * M);
    if (y - (lineas.length * 12 + 24) < 70) { page = pdf.addPage([W, H]); y = H - M; }
    t("CONDICIONES", M, y, 7.5, b, GRIS);
    y -= 14;
    for (const l of lineas) { t(l, M, y, 9.5); y -= 12; }
  }

  // ── Pie en todas las hojas
  const paginas = pdf.getPages();
  paginas.forEach((p, i) => {
    page = p;
    raya(46);
    t("Presupuesto sin valor fiscal. Precios sujetos a la disponibilidad de stock al momento de la compra.", M, 33, 7.5, f, GRIS);
    der(`Página ${i + 1} de ${paginas.length}`, W - M, 33, 7.5, f, GRIS);
  });
  return pdf.save();
}
