"use client";

/**
 * Estado de cuenta — PANTALLA DE PRUEBA (no reemplaza a /reportes/estado-cuenta).
 * Resultado del período por cuenta (entró, salió, neto), comparación contra el extracto del banco y lo comprometido que todavía no se movió.
 * Solo lectura.
 */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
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
  costo_mensual: { total: number; salarios: { total: number; con_salario: number; sin_salario: number }; gastos_mensuales: { total: number; cantidad: number; en_periodo: number } };
  cuentas: Saldo[];
  total: { apertura: number; ingresos: number; egresos: number; cierre: number };
  movimientos: Mov[];
  truncado: boolean;
  comprometido: {
    por_cobrar: { total: number; cantidad: number; vencido: number; vencidas: number; por_tipo: { tipo: string; facturas: number; clientes: number; total: number; vencido: number }[]; por_antiguedad: { tramo: string; facturas: number; total: number }[] };
    por_pagar: { total: number; cantidad: number; top: { id: string; numero: string | null; proveedor: string; fecha: string; saldo: number }[] };
    gastos_por_aprobar: { total: number; cantidad: number; en_directorio: number };
    gastos_mensuales: { total: number; cantidad: number };
    reparto: {
      cobrar: { de_antes: number; de_antes_n: number; del_periodo: number; del_periodo_n: number; despues: number; despues_n: number };
      pagar: { de_antes: number; del_periodo: number; despues: number };
    };
    proyeccion: number;
  };
};
type Comisiones = { estado: "cargando" | "ok" | "sin_datos"; mes: string; total: number; vendedores: { nombre: string; comision: number }[] };
type TxBanco = { fecha: string | null; monto: number; tipo: "credito" | "debito"; referencia: string | null; descripcion: string | null };
type Lado = { sistema: number; banco: number; diferencia: number; conciliados: number; monto_conciliado: number; solo_sistema: Mov[]; solo_banco: TxBanco[] };
type Cruce = { archivo: string; via: string; banco: string | null; moneda: string | null; fuera_de_rango: number; ingresos: Lado; egresos: Lado };

const gs = (v: number) => `₲ ${Math.round(Number(v) || 0).toLocaleString("es-PY")}`;
const gsSigno = (v: number) => `${v < 0 ? "−" : v > 0 ? "+" : ""}${gs(Math.abs(v))}`;
function mesLargo(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  const nombres = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  return m ? `${nombres[m - 1]} ${y}` : ym;
}
function fFecha(s: string | null): string {
  if (!s) return "—";
  const [y, m, d] = s.split("-");
  return d ? `${d}/${m}/${y}` : s;
}

const TIPO_CLIENTE: Record<string, string> = { saas: "SaaS", web: "Web", mixto: "Mixto", marketing: "Marketing", otro: "Otro", "sin tipo": "Sin tipo" };
const TRAMO: Record<string, { label: string; barra: string }> = {
  "0": { label: "Todavía no vencido", barra: "bg-emerald-400" },
  "1": { label: "Atrasado 1 a 30 días", barra: "bg-amber-400" },
  "2": { label: "Atrasado 31 a 60 días", barra: "bg-orange-400" },
  "3": { label: "Atrasado 61 a 90 días", barra: "bg-rose-400" },
  "4": { label: "Atrasado más de 90 días", barra: "bg-rose-600" },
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
  const [cruce, setCruce] = useState<Cruce | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [errorCruce, setErrorCruce] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Comisiones estimadas del mes: se toman de la vista previa del módulo Comisiones (no se recalculan acá).
  const [comis, setComis] = useState<Comisiones | null>(null);

  const cargarComisiones = useCallback(async (mesYm: string) => {
    setComis({ estado: "cargando", mes: mesYm, total: 0, vendedores: [] });
    try {
      const res = await fetchWithSupabaseSession(`/api/comisiones/preview?mes=${mesYm}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      const d = json?.data;
      if (!res.ok || !json?.success || d?.estado !== "ok" || d?.meta?.alcance !== "empresa") {
        setComis({ estado: "sin_datos", mes: mesYm, total: 0, vendedores: [] });
        return;
      }
      const vendedores = ((d.por_vendedor ?? []) as Record<string, unknown>[])
        .map((v) => ({ nombre: String(v.vendedor_nombre ?? "—"), comision: Math.round(Number(v.comision_estimada) || 0) }))
        .filter((v) => v.comision > 0)
        .sort((a, b) => b.comision - a.comision);
      setComis({ estado: "ok", mes: mesYm, total: Math.round(Number(d.kpis?.comision_estimada_total) || 0), vendedores });
    } catch { setComis({ estado: "sin_datos", mes: mesYm, total: 0, vendedores: [] }); }
  }, []);

  const cargar = useCallback(async (d: string, h: string) => {
    setCargando(true); setError(null); setCruce(null); setErrorCruce(null);
    void cargarComisiones(h.slice(0, 7));
    try {
      const res = await fetchWithSupabaseSession(`/api/reportes/estado-cuenta-prueba?desde=${d}&hasta=${h}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (json?.success && json.data) setData(json.data as Reporte);
      else { setData(null); setError(json?.error ?? "No se pudo cargar el estado de cuenta."); }
    } catch { setData(null); setError("No se pudo cargar el estado de cuenta."); }
    finally { setCargando(false); }
  }, [cargarComisiones]);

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

  const c = data?.comprometido;
  const comisTotal = comis?.estado === "ok" ? comis.total : 0;
  // Costo mensual que todavía no figura como egreso del período (los gastos mensuales ya
  // aprobados dentro del período están en "Salió": no se restan dos veces).
  const costoPendiente = data ? data.costo_mensual.total + comisTotal - data.costo_mensual.gastos_mensuales.en_periodo : 0;
  const neto = data ? data.total.ingresos - data.total.egresos - costoPendiente : 0;
  const r = c?.reparto;
  const cierrePeriodo = r ? neto + r.cobrar.del_periodo - r.pagar.del_periodo : 0;
  const conArrastre = r ? cierrePeriodo + r.cobrar.de_antes - r.pagar.de_antes : 0;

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
          <Seccion titulo="Resultado del período" ayuda="Lo que entró y salió entre las fechas elegidas, descontando el costo mensual (salarios, gastos mensuales aprobados y comisiones estimadas) para saber si falta o sobra.">
            <div className={`${CARD} overflow-hidden`}>
              <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 lg:grid-cols-4 lg:divide-y-0">
                <Cifra l="Costo mensual de la empresa" v={gs(data.costo_mensual.total + comisTotal)}
                  sub={`Fijo ${gs(data.costo_mensual.total)}${comis?.estado === "ok" ? ` + comisiones ${gs(comisTotal)}` : comis?.estado === "cargando" ? " · calculando comisiones…" : ""}`} />
                <Cifra l="Entró" v={gs(data.total.ingresos)} cls="text-emerald-700" icono={<ArrowDownLeft className="h-3.5 w-3.5" />} />
                <Cifra l="Salió" v={gs(data.total.egresos)} cls="text-rose-700" icono={<ArrowUpRight className="h-3.5 w-3.5" />} />
                <Cifra l={neto >= 0 ? "Sobra en el período" : "Falta en el período"} v={gs(Math.abs(neto))} cls={neto >= 0 ? "text-[#3F8E91]" : "text-rose-700"} sub="Entró − salió − costo mensual" destacado />
              </div>
            </div>
            <div className={`${CARD} mt-3 p-4`}>
              <p className={LABEL_CLS}>Cómo se compone el costo mensual</p>
              <dl className="max-w-xl space-y-1 text-sm text-slate-600">
                <Renglon l={`Salarios fijos (${data.costo_mensual.salarios.con_salario} personas)`} v={gs(data.costo_mensual.salarios.total)} />
                <Renglon l={`Gastos mensuales aprobados (${data.costo_mensual.gastos_mensuales.cantidad})`} v={gs(data.costo_mensual.gastos_mensuales.total)} />
                <Renglon l={`Comisiones de venta estimadas · ${mesLargo(comis?.mes ?? data.periodo.hasta.slice(0, 7))}`}
                  v={comis?.estado === "ok" ? gs(comisTotal) : comis?.estado === "cargando" ? "calculando…" : "sin datos"} cls="text-amber-700" />
                {comis?.estado === "ok" ? comis.vendedores.map((v) => (
                  <div key={v.nombre} className="flex items-baseline justify-between gap-3 pl-4 text-xs text-slate-500">
                    <dt className="min-w-0 truncate">{v.nombre}</dt><dd className="shrink-0 tabular-nums">{gs(v.comision)}</dd>
                  </div>
                )) : null}
              </dl>
              <p className="mt-2 text-[11px] text-slate-400">
                {comis?.estado === "sin_datos"
                  ? "No se pudieron leer las comisiones (hace falta acceso de administrador al módulo Comisiones): el costo mostrado es solo el fijo."
                  : "Las comisiones salen de la vista previa del módulo Comisiones: son una estimación que cambia con los cobros del mes."}
              </p>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
              {data.cuentas.map((s) => (
                <div key={s.cuenta} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#4FAEB2]/30 bg-[#4FAEB2]/10 text-[#3F8E91]">{ICONO[s.cuenta]}</span>
                    <p className="min-w-0 truncate text-sm font-semibold text-slate-800">{NOMBRE_CUENTA[s.cuenta]}</p>
                  </div>
                  <p className="mt-3 text-xl font-semibold tabular-nums tracking-tight text-slate-900">{gs(s.ingresos - s.egresos)}</p>
                  <dl className="mt-2 space-y-0.5 text-xs text-slate-500">
                    <Renglon l="Entró" v={gs(s.ingresos)} cls="text-emerald-700" />
                    <Renglon l="Salió" v={gs(s.egresos)} cls="text-rose-700" />
                  </dl>
                  <p className="mt-2 text-[11px] text-slate-400">{s.movimientos} movimiento{s.movimientos === 1 ? "" : "s"}</p>
                </div>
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

          {/* 3 · Comprometido */}
          {c ? (
            <Seccion titulo="Lo que todavía no se movió" ayuda="Es la foto de hoy, no depende del período elegido.">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div className={`${CARD} p-4 lg:col-span-2`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <div>
                      <p className={LABEL_CLS}>Me deben (facturas por cobrar)</p>
                      <p className="text-xl font-semibold tabular-nums text-emerald-700">{gs(c.por_cobrar.total)}</p>
                    </div>
                    <p className="text-xs text-slate-500">
                      {c.por_cobrar.cantidad} facturas · atrasado <b className="tabular-nums text-rose-700">{gs(c.por_cobrar.vencido)}</b> ({c.por_cobrar.vencidas})
                    </p>
                  </div>
                  <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div>
                      <p className="mb-1.5 text-xs font-semibold text-slate-700">Por tipo de cliente</p>
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left text-[10px] uppercase tracking-wider text-slate-400">
                            <th className="py-1 font-semibold">Tipo</th><th className="py-1 text-right font-semibold">Fact.</th>
                            <th className="py-1 text-right font-semibold">Deben</th><th className="py-1 text-right font-semibold">Atrasado</th>
                          </tr>
                        </thead>
                        <tbody>
                          {c.por_cobrar.por_tipo.map((t) => (
                            <tr key={t.tipo} className="border-t border-slate-100">
                              <td className="py-1.5 text-slate-700">{TIPO_CLIENTE[t.tipo] ?? t.tipo} <span className="text-slate-400">· {t.clientes} cliente{t.clientes === 1 ? "" : "s"}</span></td>
                              <td className="py-1.5 text-right tabular-nums text-slate-500">{t.facturas}</td>
                              <td className="py-1.5 text-right tabular-nums text-slate-800">{gs(t.total)}</td>
                              <td className={`py-1.5 text-right tabular-nums ${t.vencido > 0 ? "text-rose-700" : "text-slate-400"}`}>{gs(t.vencido)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div>
                      <p className="mb-1.5 text-xs font-semibold text-slate-700">Desde cuándo deben</p>
                      <ul className="space-y-2">
                        {c.por_cobrar.por_antiguedad.map((a) => {
                          const pct = c.por_cobrar.total > 0 ? Math.round((a.total / c.por_cobrar.total) * 100) : 0;
                          const meta = TRAMO[a.tramo];
                          return (
                            <li key={a.tramo}>
                              <div className="flex items-baseline justify-between gap-3 text-xs">
                                <span className="text-slate-700">{meta.label} <span className="text-slate-400">· {a.facturas}</span></span>
                                <span className="tabular-nums text-slate-800">{gs(a.total)}</span>
                              </div>
                              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                                <div className={`h-full rounded-full ${meta.barra}`} style={{ width: `${pct}%` }} />
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  </div>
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
                {r ? (
                  <div className={`${CARD} p-4`}>
                    <p className={LABEL_CLS}>Cómo cerraría el período</p>
                    <p className={`text-xl font-semibold tabular-nums ${cierrePeriodo >= 0 ? "text-[#3F8E91]" : "text-rose-700"}`}>{gs(cierrePeriodo)}</p>
                    <p className="text-[11px] text-slate-400">Solo con lo que vence entre {fFecha(data.periodo.desde)} y {fFecha(data.periodo.hasta)}.</p>
                    <dl className="mt-3 space-y-1.5 text-xs text-slate-600">
                      <Renglon l="Ya cobrado − ya salido" v={gs(data.total.ingresos - data.total.egresos)} />
                      <Renglon l="− Costo mensual (salarios, fijos y comisiones)" v={gs(costoPendiente)} cls="text-rose-700" />
                      <Renglon l={`+ Por cobrar que vence en el período (${r.cobrar.del_periodo_n})`} v={gs(r.cobrar.del_periodo)} cls="text-emerald-700" />
                      <Renglon l="− Por pagar del período" v={gs(r.pagar.del_periodo)} cls="text-rose-700" />
                    </dl>
                    <div className="mt-3 border-t border-dashed border-slate-200 pt-3">
                      <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">Arrastrado de antes del período</p>
                      <dl className="space-y-1.5 text-xs text-slate-600">
                        <Renglon l={`+ Me deben de antes (${r.cobrar.de_antes_n} facturas atrasadas)`} v={gs(r.cobrar.de_antes)} cls="text-emerald-700" />
                        <Renglon l="− Debo de antes" v={gs(r.pagar.de_antes)} cls="text-rose-700" />
                        <Renglon l="Si además se recupera lo atrasado" v={gs(conArrastre)} cls="font-semibold text-slate-800" />
                      </dl>
                    </div>
                    {r.cobrar.despues > 0 || r.pagar.despues > 0 ? (
                      <p className="mt-3 text-[11px] text-slate-400">
                        No se cuenta lo que vence después del período: por cobrar {gs(r.cobrar.despues)} ({r.cobrar.despues_n}), por pagar {gs(r.pagar.despues)}.
                      </p>
                    ) : null}
                  </div>
                ) : null}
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
