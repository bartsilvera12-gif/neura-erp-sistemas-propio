"use client";

/**
 * Estado de cuenta — PANTALLA DE PRUEBA (no reemplaza a /reportes/estado-cuenta).
 * Saldos por cuenta (apertura → ingresos → egresos → cierre), libro de movimientos con saldo
 * acumulado, comparación contra el extracto del banco y lo comprometido que todavía no se movió.
 * Solo lectura.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Landmark, Banknote, CreditCard, Wallet, Upload, ArrowDownLeft, ArrowUpRight, FlaskConical } from "lucide-react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import { ymdInicioFinMesLocal, toCalendarDateStr } from "@/lib/fechas/calendario";
import { FechaSelect } from "@/components/ui/FechaSelect";

const INPUT_CLS =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm transition-colors hover:border-[#4FAEB2]/60 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/20";
const LABEL_CLS = "block text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500 mb-1.5";
const CARD = "rounded-2xl border border-[#4FAEB2]/45 bg-white shadow-sm";
const BTN = "rounded-xl bg-[#4FAEB2] px-4 py-2.5 text-xs font-semibold text-white shadow-sm shadow-[#4FAEB2]/25 transition-colors hover:bg-[#3F8E91] disabled:opacity-50";
const BTN_SEC = "rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:border-[#4FAEB2]/60 hover:bg-[#4FAEB2]/5 hover:text-[#3F8E91] disabled:opacity-50";

type Cuenta = "Banco" | "Efectivo" | "Tarjeta" | "Otros";
type Tipo = "cobro" | "caja" | "gasto" | "pago_proveedor" | "compra";
type Mov = { id: string; fecha: string; tipo: Tipo; cuenta: Cuenta; medio: string | null; detalle: string; contraparte: string | null; referencia: string | null; ingreso: number; egreso: number; link: string | null };
type Saldo = { cuenta: Cuenta; apertura: number; ingresos: number; egresos: number; cierre: number; movimientos: number };
type Reporte = {
  periodo: { desde: string; hasta: string };
  cuentas: Saldo[];
  total: { apertura: number; ingresos: number; egresos: number; cierre: number };
  movimientos: Mov[];
  truncado: boolean;
  comprometido: {
    por_cobrar: { total: number; cantidad: number; vencido: number; vencidas: number; top: { id: string; numero: string; cliente: string; vence: string | null; saldo: number }[] };
    por_pagar: { total: number; cantidad: number; top: { id: string; numero: string | null; proveedor: string; fecha: string; saldo: number }[] };
    gastos_por_aprobar: { total: number; cantidad: number; en_directorio: number };
    gastos_mensuales: { total: number; cantidad: number };
    proyeccion: number;
  };
};
type TxBanco = { fecha: string | null; monto: number; tipo: "credito" | "debito"; referencia: string | null; descripcion: string | null };
type Lado = { sistema: number; banco: number; diferencia: number; conciliados: number; monto_conciliado: number; solo_sistema: Mov[]; solo_banco: TxBanco[] };
type Cruce = { archivo: string; via: string; banco: string | null; moneda: string | null; fuera_de_rango: number; ingresos: Lado; egresos: Lado };

const gs = (v: number) => `₲ ${Math.round(Number(v) || 0).toLocaleString("es-PY")}`;
const gsSigno = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}${gs(Math.abs(v))}`;
function fFecha(s: string | null): string {
  if (!s) return "—";
  const [y, m, d] = s.split("-");
  return d ? `${d}/${m}/${y}` : s;
}

const TIPO: Record<Tipo, { label: string; cls: string }> = {
  cobro: { label: "Cobro", cls: "border-emerald-200 bg-emerald-50 text-emerald-700" },
  caja: { label: "Caja", cls: "border-teal-200 bg-teal-50 text-teal-700" },
  gasto: { label: "Gasto", cls: "border-violet-200 bg-violet-50 text-violet-700" },
  pago_proveedor: { label: "Pago proveedor", cls: "border-amber-200 bg-amber-50 text-amber-700" },
  compra: { label: "Compra", cls: "border-orange-200 bg-orange-50 text-orange-700" },
};
const ICONO: Record<Cuenta, React.ReactNode> = {
  Banco: <Landmark className="h-4 w-4" />, Efectivo: <Banknote className="h-4 w-4" />,
  Tarjeta: <CreditCard className="h-4 w-4" />, Otros: <Wallet className="h-4 w-4" />,
};
const NOMBRE_CUENTA: Record<Cuenta, string> = { Banco: "Banco (transferencias y débito)", Efectivo: "Efectivo", Tarjeta: "Tarjeta", Otros: "Otros medios" };

export default function EstadoCuentaPruebaPage() {
  const mes = ymdInicioFinMesLocal();
  const [desde, setDesde] = useState(mes.inicioYmd);
  const [hasta, setHasta] = useState(mes.finYmd);
  const [data, setData] = useState<Reporte | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fCuenta, setFCuenta] = useState<"todas" | Cuenta>("todas");
  const [fTipo, setFTipo] = useState<"todos" | "ingresos" | "egresos">("todos");
  const [q, setQ] = useState("");

  const [cruce, setCruce] = useState<Cruce | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [errorCruce, setErrorCruce] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async (d: string, h: string) => {
    setCargando(true); setError(null); setCruce(null); setErrorCruce(null);
    try {
      const res = await fetchWithSupabaseSession(`/api/reportes/estado-cuenta-prueba?desde=${d}&hasta=${h}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (json?.success && json.data) setData(json.data as Reporte);
      else { setData(null); setError(json?.error ?? "No se pudo cargar el estado de cuenta."); }
    } catch { setData(null); setError("No se pudo cargar el estado de cuenta."); }
    finally { setCargando(false); }
  }, []);

  useEffect(() => {
    void cargar(mes.inicioYmd, mes.finYmd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function subirExtracto(file: File) {
    if (!data) return;
    setSubiendo(true); setErrorCruce(null); setCruce(null);
    try {
      const fd = new FormData();
      fd.set("file", file); fd.set("desde", data.periodo.desde); fd.set("hasta", data.periodo.hasta);
      const res = await fetchWithSupabaseSession("/api/reportes/estado-cuenta-prueba/extracto", { method: "POST", body: fd });
      const json = await res.json().catch(() => null);
      if (json?.success && json.data) setCruce(json.data as Cruce);
      else setErrorCruce(json?.error ?? "No se pudo analizar el extracto.");
    } catch { setErrorCruce("No se pudo analizar el extracto."); }
    finally { setSubiendo(false); if (fileRef.current) fileRef.current.value = ""; }
  }

  /** Movimientos filtrados + saldo acumulado (de la cuenta elegida, o de todas). */
  const filas = useMemo(() => {
    if (!data) return { apertura: 0, lista: [] as (Mov & { saldo: number })[], ingresos: 0, egresos: 0 };
    const apertura = fCuenta === "todas" ? data.total.apertura : data.cuentas.find((c) => c.cuenta === fCuenta)?.apertura ?? 0;
    const palabras = q.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/\s+/).filter(Boolean);
    let saldo = apertura, ingresos = 0, egresos = 0;
    const lista: (Mov & { saldo: number })[] = [];
    for (const m of data.movimientos) {
      if (fCuenta !== "todas" && m.cuenta !== fCuenta) continue;
      saldo += m.ingreso - m.egreso; // el saldo corre con todos los movimientos de la cuenta
      if (fTipo === "ingresos" && m.ingreso <= 0) continue;
      if (fTipo === "egresos" && m.egreso <= 0) continue;
      if (palabras.length) {
        const texto = `${m.detalle} ${m.contraparte ?? ""} ${m.referencia ?? ""} ${m.medio ?? ""}`.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
        if (!palabras.every((p) => texto.includes(p))) continue;
      }
      ingresos += m.ingreso; egresos += m.egreso;
      lista.push({ ...m, saldo });
    }
    return { apertura, lista, ingresos, egresos };
  }, [data, fCuenta, fTipo, q]);

  function descargarCsv() {
    if (!data) return;
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lineas = [["Fecha", "Tipo", "Detalle", "Cliente / proveedor", "Cuenta", "Medio", "Referencia", "Ingreso", "Egreso", "Saldo"].map(esc).join(";")];
    for (const m of filas.lista) lineas.push([fFecha(m.fecha), TIPO[m.tipo].label, m.detalle, m.contraparte ?? "", m.cuenta, m.medio ?? "", m.referencia ?? "", m.ingreso || "", m.egreso || "", m.saldo].map(esc).join(";"));
    const blob = new Blob(["﻿" + lineas.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `estado-de-cuenta_${data.periodo.desde}_a_${data.periodo.hasta}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const c = data?.comprometido;

  return (
    <div className="w-full min-w-0 max-w-full space-y-6">
      {/* Encabezado */}
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span aria-hidden className="inline-block h-2 w-2 shrink-0 rounded-full bg-[#4FAEB2] shadow-[0_0_0_3px_rgba(79,174,178,0.18)]" />
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#4FAEB2]">Reportes · Finanzas</p>
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-700">
            <FlaskConical className="h-3 w-3" /> Pantalla de prueba
          </span>
        </div>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Estado de cuenta (nuevo)</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-500">
          Cuánta plata había, cuánta entró, cuánta salió y cuánta queda, por cuenta. Es solo de lectura y no cambia el reporte actual.
        </p>
      </div>

      {/* Filtros */}
      <div className={`${CARD} p-5`}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[10rem]"><label className={LABEL_CLS}>Desde</label><FechaSelect value={desde} onChange={(e) => setDesde(e.target.value)} className={INPUT_CLS} /></div>
          <div className="min-w-[10rem]"><label className={LABEL_CLS}>Hasta</label><FechaSelect value={hasta} onChange={(e) => setHasta(e.target.value)} className={INPUT_CLS} /></div>
          <button type="button" className={BTN} disabled={cargando} onClick={() => void cargar(toCalendarDateStr(desde), toCalendarDateStr(hasta))}>Ver período</button>
          <button type="button" className={BTN_SEC} disabled={cargando} onClick={() => { const m = ymdInicioFinMesLocal(); setDesde(m.inicioYmd); setHasta(m.finYmd); void cargar(m.inicioYmd, m.finYmd); }}>Este mes</button>
          <Link href="/reportes" className="ml-auto self-center text-xs font-semibold text-[#4FAEB2] hover:text-[#3F8E91] hover:underline">← Volver a Reportes</Link>
        </div>
      </div>

      {error ? <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">{error}</div> : null}
      {cargando ? (
        <div className={`${CARD} flex items-center justify-center gap-3 py-14 text-sm text-slate-500`}><span className="inline-block h-2 w-2 animate-pulse rounded-full bg-[#4FAEB2]" />Cargando…</div>
      ) : null}

      {data && !cargando ? (
        <>
          {/* 1 · Saldos */}
          <Seccion titulo="Saldos por cuenta" ayuda="El saldo de apertura es lo acumulado en el sistema antes del período. Todavía no hay un saldo inicial cargado por cuenta.">
            <div className={`${CARD} overflow-hidden`}>
              <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 lg:grid-cols-4 lg:divide-y-0">
                <Cifra l="Saldo de apertura" v={gs(data.total.apertura)} sub={`al ${fFecha(data.periodo.desde)}`} />
                <Cifra l="Entró" v={gs(data.total.ingresos)} cls="text-emerald-700" icono={<ArrowDownLeft className="h-3.5 w-3.5" />} />
                <Cifra l="Salió" v={gs(data.total.egresos)} cls="text-rose-700" icono={<ArrowUpRight className="h-3.5 w-3.5" />} />
                <Cifra l="Saldo de cierre" v={gs(data.total.cierre)} cls="text-[#3F8E91]" sub={`al ${fFecha(data.periodo.hasta)}`} destacado />
              </div>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              {data.cuentas.map((s) => (
                <button key={s.cuenta} type="button" onClick={() => setFCuenta(fCuenta === s.cuenta ? "todas" : s.cuenta)}
                  className={`rounded-xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${fCuenta === s.cuenta ? "border-[#4FAEB2] ring-2 ring-[#4FAEB2]/20" : "border-slate-200"}`}>
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#4FAEB2]/30 bg-[#4FAEB2]/10 text-[#3F8E91]">{ICONO[s.cuenta]}</span>
                    <p className="min-w-0 truncate text-sm font-semibold text-slate-800">{NOMBRE_CUENTA[s.cuenta]}</p>
                  </div>
                  <p className="mt-3 text-xl font-semibold tabular-nums tracking-tight text-slate-900">{gs(s.cierre)}</p>
                  <dl className="mt-2 space-y-0.5 text-xs text-slate-500">
                    <Renglon l="Apertura" v={gs(s.apertura)} />
                    <Renglon l="Entró" v={gs(s.ingresos)} cls="text-emerald-700" />
                    <Renglon l="Salió" v={gs(s.egresos)} cls="text-rose-700" />
                  </dl>
                  <p className="mt-2 text-[11px] text-slate-400">{s.movimientos} movimiento{s.movimientos === 1 ? "" : "s"} · tocá para filtrar</p>
                </button>
              ))}
            </div>
          </Seccion>

          {/* 2 · Sistema vs banco */}
          <Seccion titulo="Sistema contra banco" ayuda="Subí el extracto del período y se compara lo que entró y lo que salió según el sistema contra lo que dice el banco. No se guarda ni modifica nada.">
            <div className={`${CARD} p-5`}>
              <div className="flex flex-wrap items-center gap-3">
                <input ref={fileRef} type="file" accept=".pdf,.xlsx,.xls,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void subirExtracto(f); }} />
                <button type="button" className={`${BTN} inline-flex items-center gap-2`} disabled={subiendo} onClick={() => fileRef.current?.click()}>
                  <Upload className="h-3.5 w-3.5" /> {subiendo ? "Leyendo el extracto…" : "Cargar extracto (PDF o Excel)"}
                </button>
                <p className="text-xs text-slate-500">
                  {subiendo ? "Puede tardar hasta un minuto si es un PDF." : `Se compara con el período ${fFecha(data.periodo.desde)} — ${fFecha(data.periodo.hasta)}, sin el efectivo.`}
                </p>
              </div>
              {errorCruce ? <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{errorCruce}</p> : null}
              {cruce ? (
                <div className="mt-4 space-y-4">
                  <p className="text-xs text-slate-500">
                    <b className="text-slate-700">{cruce.archivo}</b>{cruce.banco ? ` · ${cruce.banco}` : ""}
                    {cruce.fuera_de_rango > 0 ? ` · ${cruce.fuera_de_rango} movimiento(s) del extracto quedaron fuera del período y no se compararon` : ""}
                  </p>
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <LadoCruce titulo="Ingresos" lado={cruce.ingresos} soloSistema="En el sistema, pero no en el banco" soloBanco="En el banco, pero sin registrar en el sistema" campo="ingreso" />
                    <LadoCruce titulo="Egresos" lado={cruce.egresos} soloSistema="Gastos y pagos del sistema que no salieron del banco" soloBanco="Salidas del banco sin registrar en el sistema" campo="egreso" />
                  </div>
                </div>
              ) : null}
            </div>
          </Seccion>

          {/* 3 · Movimientos */}
          <Seccion titulo="Movimientos del período" ayuda="Los gastos aparecen en la fecha en que se aprobaron, porque el sistema todavía no registra cuándo ni de qué cuenta se pagan.">
            <div className={`${CARD} overflow-hidden`}>
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
                <Pastillas valor={fCuenta} onChange={(v) => setFCuenta(v as "todas" | Cuenta)} opciones={[["todas", "Todas las cuentas"], ...data.cuentas.map((s) => [s.cuenta, s.cuenta] as [string, string])]} />
                <Pastillas valor={fTipo} onChange={(v) => setFTipo(v as "todos" | "ingresos" | "egresos")} opciones={[["todos", "Todo"], ["ingresos", "Ingresos"], ["egresos", "Egresos"]]} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar cliente, factura, referencia…"
                  className="min-w-[12rem] flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/20" />
                <button type="button" className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50" onClick={descargarCsv} disabled={filas.lista.length === 0}>Descargar Excel (CSV)</button>
              </div>
              <div className="max-h-[32rem] overflow-auto overscroll-contain">
                <table className="w-full border-separate border-spacing-0 text-sm" style={{ minWidth: "58rem" }}>
                  <thead className="sticky top-0 z-10 bg-slate-50">
                    <tr className="text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                      <th className="px-4 py-2.5">Fecha</th><th className="px-3 py-2.5">Tipo</th><th className="px-3 py-2.5">Detalle</th><th className="px-3 py-2.5">Cuenta</th>
                      <th className="px-3 py-2.5 text-right">Ingreso</th><th className="px-3 py-2.5 text-right">Egreso</th><th className="px-4 py-2.5 text-right">Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="bg-slate-50/50 text-xs text-slate-500">
                      <td className="px-4 py-2">{fFecha(data.periodo.desde)}</td><td colSpan={5} className="px-3 py-2 font-medium">Saldo de apertura{fCuenta !== "todas" ? ` · ${fCuenta}` : ""}</td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums text-slate-700">{gs(filas.apertura)}</td>
                    </tr>
                    {filas.lista.map((m) => (
                      <tr key={m.id} className="border-t border-slate-100 align-top hover:bg-[#4FAEB2]/[0.04]">
                        <td className="whitespace-nowrap border-t border-slate-100 px-4 py-2 tabular-nums text-slate-600">{fFecha(m.fecha)}</td>
                        <td className="border-t border-slate-100 px-3 py-2"><span className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TIPO[m.tipo].cls}`}>{TIPO[m.tipo].label}</span></td>
                        <td className="border-t border-slate-100 px-3 py-2">
                          {m.link ? <Link href={m.link} className="font-medium text-slate-800 hover:text-[#3F8E91] hover:underline">{m.detalle}</Link> : <span className="font-medium text-slate-800">{m.detalle}</span>}
                          <p className="text-xs text-slate-500">{[m.contraparte, m.referencia ? `Ref. ${m.referencia}` : null].filter(Boolean).join(" · ") || "—"}</p>
                        </td>
                        <td className="border-t border-slate-100 px-3 py-2 text-xs text-slate-600">{m.cuenta}{m.medio ? <p className="text-[11px] text-slate-400">{m.medio}</p> : null}</td>
                        <td className="whitespace-nowrap border-t border-slate-100 px-3 py-2 text-right tabular-nums text-emerald-700">{m.ingreso ? gs(m.ingreso) : ""}</td>
                        <td className="whitespace-nowrap border-t border-slate-100 px-3 py-2 text-right tabular-nums text-rose-700">{m.egreso ? gs(m.egreso) : ""}</td>
                        <td className="whitespace-nowrap border-t border-slate-100 px-4 py-2 text-right font-medium tabular-nums text-slate-800">{gs(m.saldo)}</td>
                      </tr>
                    ))}
                    {filas.lista.length === 0 ? <tr><td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">No hay movimientos con ese filtro.</td></tr> : null}
                  </tbody>
                  <tfoot className="sticky bottom-0 bg-slate-50">
                    <tr className="text-xs font-semibold text-slate-700">
                      <td colSpan={4} className="border-t border-slate-200 px-4 py-2.5">{filas.lista.length} movimiento{filas.lista.length === 1 ? "" : "s"}</td>
                      <td className="border-t border-slate-200 px-3 py-2.5 text-right tabular-nums text-emerald-700">{gs(filas.ingresos)}</td>
                      <td className="border-t border-slate-200 px-3 py-2.5 text-right tabular-nums text-rose-700">{gs(filas.egresos)}</td>
                      <td className="border-t border-slate-200 px-4 py-2.5 text-right tabular-nums">{filas.lista.length ? gs(filas.lista[filas.lista.length - 1].saldo) : gs(filas.apertura)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {data.truncado ? <p className="border-t border-slate-100 px-4 py-2 text-xs text-amber-700">El período tiene más de 3.000 movimientos: se muestran los primeros. Achicá el rango de fechas.</p> : null}
            </div>
          </Seccion>

          {/* 4 · Comprometido */}
          {c ? (
            <Seccion titulo="Lo que todavía no se movió" ayuda="Es la foto de hoy, no depende del período elegido.">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                <div className={`${CARD} p-4`}>
                  <p className={LABEL_CLS}>Me deben (facturas por cobrar)</p>
                  <p className="text-xl font-semibold tabular-nums text-emerald-700">{gs(c.por_cobrar.total)}</p>
                  <p className="text-xs text-slate-500">{c.por_cobrar.cantidad} factura(s) · vencido {gs(c.por_cobrar.vencido)} ({c.por_cobrar.vencidas})</p>
                  <ul className="mt-3 space-y-1.5">
                    {c.por_cobrar.top.map((f) => (
                      <li key={f.id} className="flex items-baseline justify-between gap-3 text-xs">
                        <Link href={`/facturas/${f.id}`} className="min-w-0 truncate text-slate-700 hover:text-[#3F8E91] hover:underline">{f.cliente} <span className="text-slate-400">· {f.numero}</span></Link>
                        <span className="shrink-0 tabular-nums text-slate-800">{gs(f.saldo)}</span>
                      </li>
                    ))}
                  </ul>
                  {c.por_cobrar.cantidad > c.por_cobrar.top.length ? <p className="mt-2 text-[11px] text-slate-400">Se muestran las {c.por_cobrar.top.length} más grandes.</p> : null}
                </div>
                <div className={`${CARD} p-4`}>
                  <p className={LABEL_CLS}>Debo</p>
                  <p className="text-xl font-semibold tabular-nums text-rose-700">{gs(c.por_pagar.total + c.gastos_por_aprobar.total)}</p>
                  <dl className="mt-3 space-y-1.5 text-xs text-slate-600">
                    <Renglon l={`Proveedores (${c.por_pagar.cantidad} compra${c.por_pagar.cantidad === 1 ? "" : "s"} a crédito)`} v={gs(c.por_pagar.total)} />
                    <Renglon l={`Gastos por aprobar (${c.gastos_por_aprobar.cantidad}${c.gastos_por_aprobar.en_directorio ? `, ${c.gastos_por_aprobar.en_directorio} en Directorio` : ""})`} v={gs(c.gastos_por_aprobar.total)} />
                  </dl>
                  {c.por_pagar.top.length > 0 ? (
                    <ul className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
                      {c.por_pagar.top.map((p) => (
                        <li key={p.id} className="flex items-baseline justify-between gap-3 text-xs">
                          <span className="min-w-0 truncate text-slate-700">{p.proveedor} <span className="text-slate-400">· {p.numero ?? fFecha(p.fecha)}</span></span>
                          <span className="shrink-0 tabular-nums text-slate-800">{gs(p.saldo)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <p className="mt-3 text-[11px] text-slate-400">Gastos mensuales aprobados: {gs(c.gastos_mensuales.total)} por mes ({c.gastos_mensuales.cantidad}).</p>
                </div>
                <div className={`${CARD} p-4`}>
                  <p className={LABEL_CLS}>Si se cobra y se paga todo</p>
                  <p className={`text-xl font-semibold tabular-nums ${c.proyeccion >= 0 ? "text-[#3F8E91]" : "text-rose-700"}`}>{gs(c.proyeccion)}</p>
                  <dl className="mt-3 space-y-1.5 text-xs text-slate-600">
                    <Renglon l="Saldo de cierre" v={gs(data.total.cierre)} />
                    <Renglon l="+ Me deben" v={gs(c.por_cobrar.total)} cls="text-emerald-700" />
                    <Renglon l="− Debo" v={gs(c.por_pagar.total + c.gastos_por_aprobar.total)} cls="text-rose-700" />
                  </dl>
                </div>
              </div>
            </Seccion>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function Seccion({ titulo, ayuda, children }: { titulo: string; ayuda?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-[15px] font-semibold text-slate-800">{titulo}</h2>
      {ayuda ? <p className="mb-3 mt-0.5 max-w-3xl text-xs text-slate-500">{ayuda}</p> : <div className="mb-3" />}
      {children}
    </section>
  );
}

function Cifra({ l, v, sub, cls = "text-slate-900", icono, destacado }: { l: string; v: string; sub?: string; cls?: string; icono?: React.ReactNode; destacado?: boolean }) {
  return (
    <div className={`px-5 py-4 ${destacado ? "bg-[#4FAEB2]/[0.06]" : ""}`}>
      <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{icono}{l}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums tracking-tight sm:text-2xl ${cls}`}>{v}</p>
      {sub ? <p className="text-[11px] text-slate-400">{sub}</p> : null}
    </div>
  );
}

function Renglon({ l, v, cls = "text-slate-700" }: { l: string; v: string; cls?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="min-w-0 truncate">{l}</dt>
      <dd className={`shrink-0 tabular-nums ${cls}`}>{v}</dd>
    </div>
  );
}

function Pastillas({ valor, onChange, opciones }: { valor: string; onChange: (v: string) => void; opciones: [string, string][] }) {
  return (
    <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-0.5">
      {opciones.map(([v, l]) => (
        <button key={v} type="button" onClick={() => onChange(v)}
          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${valor === v ? "bg-white text-[#3F8E91] shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>{l}</button>
      ))}
    </div>
  );
}

function LadoCruce({ titulo, lado, soloSistema, soloBanco, campo }: { titulo: string; lado: Lado; soloSistema: string; soloBanco: string; campo: "ingreso" | "egreso" }) {
  const ok = lado.diferencia === 0 && lado.solo_sistema.length === 0 && lado.solo_banco.length === 0;
  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-800">{titulo}</p>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ok ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>{ok ? "Coincide" : "Hay diferencias"}</span>
      </div>
      <dl className="mt-3 space-y-1 text-sm text-slate-600">
        <Renglon l="Según el sistema" v={gs(lado.sistema)} />
        <Renglon l="Según el banco" v={gs(lado.banco)} />
        <Renglon l="Diferencia (banco − sistema)" v={gsSigno(lado.diferencia)} cls={lado.diferencia === 0 ? "text-emerald-700" : "font-semibold text-amber-700"} />
        <Renglon l={`Coinciden (${lado.conciliados})`} v={gs(lado.monto_conciliado)} cls="text-slate-500" />
      </dl>
      <ListaCruce titulo={soloSistema} vacio="Nada: todo lo del sistema está en el banco."
        filas={lado.solo_sistema.map((m) => ({ k: m.id, fecha: m.fecha, texto: [m.detalle, m.contraparte].filter(Boolean).join(" · "), monto: m[campo] }))} />
      <ListaCruce titulo={soloBanco} vacio="Nada: todo lo del banco está en el sistema."
        filas={lado.solo_banco.map((t, i) => ({ k: `b${i}`, fecha: t.fecha, texto: [t.descripcion, t.referencia ? `Ref. ${t.referencia}` : null].filter(Boolean).join(" · ") || "Movimiento", monto: t.monto }))} />
    </div>
  );
}

function ListaCruce({ titulo, vacio, filas }: { titulo: string; vacio: string; filas: { k: string; fecha: string | null; texto: string; monto: number }[] }) {
  const total = filas.reduce((s, f) => s + f.monto, 0);
  return (
    <div className="mt-4 border-t border-slate-100 pt-3">
      <p className="flex items-baseline justify-between gap-3 text-xs font-semibold text-slate-700">
        <span>{titulo} ({filas.length})</span>{filas.length ? <span className="tabular-nums">{gs(total)}</span> : null}
      </p>
      {filas.length === 0 ? <p className="mt-1 text-xs text-slate-400">{vacio}</p> : (
        <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto pr-1">
          {filas.map((f) => (
            <li key={f.k} className="flex items-baseline justify-between gap-3 text-xs">
              <span className="min-w-0 truncate text-slate-600"><span className="tabular-nums text-slate-400">{fFecha(f.fecha)}</span> · {f.texto}</span>
              <span className="shrink-0 tabular-nums text-slate-800">{gs(f.monto)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
