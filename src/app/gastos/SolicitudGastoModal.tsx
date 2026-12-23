"use client";

/**
 * Gastos 2.0 — formulario simple de Solicitud de gasto (reemplaza el formulario fiscal).
 * Campos: tipo de gasto, único/mensual, descripción, método de pago, moneda
 * (con conversión a Gs tipo Google), checkbox "compra internacional" (+10%),
 * checkbox "Delivery" con su costo de envío en Gs y,
 * si es mensual, fecha de vencimiento. Crea una solicitud (borrador) que avisa a
 * Guillermo; al Revisar se abre en modo edición con Aprobar / Rechazar.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import MontoInput from "@/components/ui/MontoInput";
import { nombrePeriodo } from "@/lib/gastos/actions";
import {
  crearSolicitudGasto, actualizarSolicitudGasto, aprobarSolicitudGasto, rechazarSolicitudGasto, getGastoDetalle, getCotizacionMercado, buscarClientesGasto,
  buscarProveedoresGasto, crearProveedorGasto,
  type SolicitudGastoForm, type ClienteGastoOpcion, type ProveedorGastoOpcion,
} from "@/lib/gastos/servicios-client";

export const TIPOS_GASTO = [
  "Servicios (luz, agua, internet)", "Alquiler", "Sueldos y honorarios", "Impuestos",
  "Software y suscripciones", "Dominio", "Marketing", "Pauta Publicitaria", "Equipos e insumos", "Hardware y Accesorios", "Mantenimiento", "Viáticos", "Otros",
];
export const METODOS_PAGO = ["Efectivo", "Transferencia", "Tarjeta de crédito", "Tarjeta de débito", "Cheque"];
const INTERES = 0.10;
// Dominio: tope US$ 15 (internacional) o ₲ 150.000 si es .com.py (se distingue por la moneda).
const DOMINIO = "Dominio";
const OTROS = "Otros";
const MAX_DOM_USD = 15;
const MAX_DOM_PYG = 150000;

const gs = (n: number) => `₲ ${Math.round(n).toLocaleString("es-PY")}`;
const usd = (n: number) => `US$ ${Number(n).toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function emptyForm(): SolicitudGastoForm {
  return {
    tipo_gasto: null, descripcion: null, recurrencia: "unico", metodo_pago: "Efectivo",
    moneda: "PYG", tipo_cambio: null, internacional: false, monto_origen: 0, delivery: false, costo_envio: 0, fecha_vencimiento: null, dia_vencimiento: null, hora_aviso: "08:00",
    cliente_id: null, cliente_nombre: null,
    proveedor_id: null, proveedor_nombre: null,
    transf_banco: null, transf_cuenta: null, transf_titular: null, transf_documento: null, transf_alias: null,
  };
}

export default function SolicitudGastoModal({
  mode, gastoId, puedeAprobar = false, onClose, onSaved,
}: {
  /** "nuevo" = crear solicitud · "revisar" = editar + Aprobar/Rechazar. */
  mode: "nuevo" | "revisar";
  gastoId: string | null;
  /** Solo el encargado de gastos (Guillermo) o un administrador aprueba o rechaza. */
  puedeAprobar?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<SolicitudGastoForm>(emptyForm());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(mode !== "nuevo");
  const [done, setDone] = useState(false);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [solicito, setSolicito] = useState<string | null>(null);
  /** Gasto de UN mes de un gasto mensual: nombre del mes ("diciembre 2026"). No puede volverse mensual. */
  const [mesDe, setMesDe] = useState<string | null>(null);
  /** Copia de lo guardado, para saber si el usuario cambió algo (ahí recién aparece "Guardar"). */
  const [original, setOriginal] = useState<string | null>(null);
  const [cotizInfo, setCotizInfo] = useState<{ fuente: string; stale?: boolean } | null>(null);
  const cotizCargada = useRef(false);

  function set<K extends keyof SolicitudGastoForm>(k: K, v: SolicitudGastoForm[K]) { setForm((f) => ({ ...f, [k]: v })); }

  // Cargar cotización de mercado (una vez) para prellenar al pasar a USD.
  const cargarCotiz = async (force = false) => {
    if (cotizCargada.current && !force) return;
    cotizCargada.current = true;
    const r = await getCotizacionMercado();
    if (r.ok) {
      setCotizInfo({ fuente: r.data.fuente, stale: r.data.stale });
      setForm((f) => (f.tipo_cambio ? f : { ...f, tipo_cambio: r.data.venta }));
    }
  };

  // Detalle al revisar.
  useEffect(() => {
    if (mode === "nuevo" || !gastoId) return;
    getGastoDetalle(gastoId).then((r) => {
      if (!r.ok) { setError(r.error); setLoading(false); return; }
      const h = r.data.header as Record<string, unknown>;
      const cargado: SolicitudGastoForm = {
        tipo_gasto: (h.categoria as string | null) ?? null,
        descripcion: (h.descripcion as string | null) ?? null,
        recurrencia: h.recurrente ? "mensual" : "unico",
        metodo_pago: (h.metodo_pago as string | null) ?? null,
        moneda: (h.moneda as string) === "USD" ? "USD" : "PYG",
        tipo_cambio: h.tipo_cambio != null ? Number(h.tipo_cambio) : null,
        internacional: Boolean(h.internacional),
        monto_origen: h.monto_origen != null ? Number(h.monto_origen) : Number(h.total) || 0,
        delivery: h.costo_envio != null,
        costo_envio: h.costo_envio != null ? Number(h.costo_envio) : 0,
        fecha_vencimiento: h.fecha_vencimiento ? String(h.fecha_vencimiento).slice(0, 10) : null,
        // Día del mes: el guardado, o (solicitudes viejas) el día de su fecha de vencimiento.
        dia_vencimiento: h.dia_vencimiento != null ? Number(h.dia_vencimiento)
          : h.fecha_vencimiento ? Number(String(h.fecha_vencimiento).slice(8, 10)) : null,
        hora_aviso: h.hora_aviso ? String(h.hora_aviso).slice(0, 5) : "08:00",
        cliente_id: (h.cliente_id as string | null) ?? null,
        cliente_nombre: (h.cliente_nombre as string | null) ?? null,
        proveedor_id: (h.proveedor_id as string | null) ?? null,
        proveedor_nombre: (h.proveedor_nombre as string | null) ?? null,
        transf_banco: (h.transf_banco as string | null) ?? null,
        transf_cuenta: (h.transf_cuenta as string | null) ?? null,
        transf_titular: (h.transf_titular as string | null) ?? null,
        transf_documento: (h.transf_documento as string | null) ?? null,
        transf_alias: (h.transf_alias as string | null) ?? null,
      };
      setForm(cargado);
      setOriginal(JSON.stringify(cargado));
      setSolicito((h.solicitado_por as string | null) ?? null);
      setMesDe(h.gasto_origen_id ? nombrePeriodo(h.periodo as string | null) || "este mes" : null);
      setLoading(false);
    });
  }, [mode, gastoId]);

  // Al elegir USD por primera vez, traer la cotización.
  useEffect(() => { if (form.moneda === "USD") cargarCotiz(); }, [form.moneda]);

  const esUSD = form.moneda === "USD";
  const esDominio = form.tipo_gasto === DOMINIO;
  // "Otros" pide aclarar qué es: se guarda como "Otros: <detalle>" en el tipo de gasto.
  const esOtros = (form.tipo_gasto ?? "").startsWith(OTROS);
  const otroDetalle = esOtros ? (form.tipo_gasto ?? "").slice(OTROS.length).replace(/^:\s?/, "") : "";
  const esComPy = esDominio && form.moneda === "PYG";
  const capDominio = esDominio ? (esComPy ? MAX_DOM_PYG : MAX_DOM_USD) : null;
  const { baseGs, totalGs, interes, envio } = useMemo(() => {
    const monto = Number(form.monto_origen) || 0;
    const base = esUSD ? Math.round(monto * (Number(form.tipo_cambio) || 0)) : Math.round(monto);
    const conInteres = form.internacional ? Math.round(base * (1 + INTERES)) : base;
    // El delivery va siempre en guaraníes y se suma al final (no lleva el +10%).
    const env = form.delivery ? Math.round(Number(form.costo_envio) || 0) : 0;
    return { baseGs: base, totalGs: conInteres + env, interes: conInteres - base, envio: env };
  }, [form.monto_origen, form.tipo_cambio, form.internacional, form.delivery, form.costo_envio, esUSD]);

  const canSubmit = useMemo(() => {
    if (!form.tipo_gasto) return false;
    if (esOtros && !otroDetalle.trim()) return false;
    if (!form.descripcion || !form.descripcion.trim()) return false;
    if (!(Number(form.monto_origen) > 0)) return false;
    if (capDominio != null && Number(form.monto_origen) > capDominio) return false;
    if (esUSD && !(Number(form.tipo_cambio) > 0)) return false;
    if (form.delivery && !(Number(form.costo_envio) > 0)) return false;
    if (form.recurrencia === "mensual" && !(Number(form.dia_vencimiento) >= 1 && Number(form.dia_vencimiento) <= 31)) return false;
    return true;
  }, [form, esUSD, capDominio, esOtros, otroDetalle]);

  async function crear() {
    if (busy || !canSubmit) return;
    setBusy(true); setError(null);
    try {
      const r = await crearSolicitudGasto(form);
      if (!r.ok) { setError(r.error); return; }
      setDone(true);
    } finally { setBusy(false); }
  }
  async function guardar(): Promise<boolean> {
    if (!gastoId) return false;
    const r = await actualizarSolicitudGasto(gastoId, form);
    if (!r.ok) { setError(r.error); return false; }
    return true;
  }
  async function aprobar() {
    if (busy || !canSubmit || !gastoId) return;
    setBusy(true); setError(null);
    try {
      if (!(await guardar())) return; // persiste ediciones antes de aprobar
      const r = await aprobarSolicitudGasto(gastoId);
      if (!r.ok) { setError(r.error); return; }
      onSaved();
    } finally { setBusy(false); }
  }
  async function rechazar() {
    if (busy || !gastoId || motivo.trim().length < 3) return;
    setBusy(true); setError(null);
    try {
      const r = await rechazarSolicitudGasto(gastoId, motivo.trim());
      if (!r.ok) { setError(r.error); return; }
      onSaved();
    } finally { setBusy(false); }
  }
  async function guardarSolo() {
    if (busy || !canSubmit) return;
    setBusy(true); setError(null);
    try { if (await guardar()) onSaved(); } finally { setBusy(false); }
  }

  // ¿Hay cambios sin guardar? (solo al revisar una solicitud existente)
  const hayCambios = original != null && JSON.stringify(form) !== original;

  const titulo = mode === "nuevo" ? "Nueva solicitud de gasto" : mesDe ? `Revisar gasto mensual · ${mesDe}` : "Revisar solicitud de gasto";

  return (
    <div className="fixed inset-0 z-[120] flex items-start justify-center bg-slate-900/60 px-0 pt-0 backdrop-blur-sm sm:px-4 sm:pt-10" onClick={onClose}>
      <div className="flex h-[100dvh] max-h-[100dvh] w-full max-w-2xl flex-col overflow-hidden rounded-none border-0 bg-white shadow-2xl ring-1 ring-black/5 sm:h-auto sm:max-h-[90dvh] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        {/* Cabecera */}
        <div className="relative flex items-center justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-[#4FAEB2]/12 via-white to-white px-5 py-4">
          <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#4FAEB2] to-[#3F8E91]" />
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#4FAEB2]/15 text-[#3F8E91]">
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" /><path d="M8 13h8M8 17h5" /></svg>
            </div>
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-slate-900">{titulo}</h2>
              <p className="text-xs text-slate-500">{mode === "revisar" && solicito ? `Solicitó ${solicito}.` : "Al crearla, Guillermo recibe el aviso; después la aprueba Directorio."}</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50/50 p-5">
          {done ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 ring-8 ring-emerald-50">
                <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              </div>
              <p className="text-lg font-semibold text-slate-800">Solicitud de gasto creada</p>
              <p className="text-sm text-slate-500">Queda pendiente de aprobación. Se le avisó a Guillermo.</p>
            </div>
          ) : loading ? (
            <p className="text-sm text-slate-400">Cargando…</p>
          ) : (
            <>
              {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
              {mesDe ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  <p className="font-semibold">Es el pago de <span className="capitalize">{mesDe}</span> de un gasto mensual.</p>
                  <p className="mt-0.5 text-xs">Viene con el monto del último mes: si este mes cambió, corregilo antes de dar el visto bueno. Después lo aprueba Directorio.</p>
                </div>
              ) : null}

              {/* Tipo + recurrencia */}
              <section className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2">
                <Field label="Tipo de gasto *">
                  <Select value={esOtros ? OTROS : form.tipo_gasto ?? ""} onChange={(e) => {
                    const t = e.target.value || null;
                    if (t === DOMINIO) setForm((f) => ({ ...f, tipo_gasto: t, moneda: "USD", monto_origen: MAX_DOM_USD }));
                    else set("tipo_gasto", t);
                  }}>
                    <option value="">(Elegir tipo)</option>
                    {TIPOS_GASTO.map((t) => <option key={t} value={t}>{t}</option>)}
                  </Select>
                </Field>
                {mesDe ? (
                  <Field label="¿Cada cuánto?">
                    <div className="flex min-h-[42px] items-center rounded-xl border border-amber-200 bg-amber-50 px-3 text-sm font-semibold capitalize text-amber-800">Mensual · {mesDe}</div>
                  </Field>
                ) : (
                  <Field label="¿Cada cuánto?">
                    <Segmented
                      value={form.recurrencia}
                      onChange={(v) => set("recurrencia", v as "unico" | "mensual")}
                      options={[{ v: "unico", l: "Único" }, { v: "mensual", l: "Mensual" }]}
                    />
                  </Field>
                )}
                {esOtros && (
                  <div className="sm:col-span-2">
                    <Field label="¿Qué tipo de gasto es? *">
                      <input autoFocus className={INPUT} placeholder="Ej: regalo para un cliente, trámite municipal…" maxLength={80}
                        value={otroDetalle} onChange={(e) => set("tipo_gasto", e.target.value ? `${OTROS}: ${e.target.value}` : OTROS)} />
                    </Field>
                  </div>
                )}
                <div className="sm:col-span-2">
                  <Field label="Descripción *">
                    <input className={INPUT} placeholder="¿Qué gasto es? (ej. Netflix, alquiler oficina, pago de luz)"
                      value={form.descripcion ?? ""} onChange={(e) => set("descripcion", e.target.value || null)} />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Proveedor (opcional)">
                    <ProveedorPicker
                      id={form.proveedor_id} nombre={form.proveedor_nombre}
                      onChange={(p) => setForm((f) => ({ ...f, proveedor_id: p?.id ?? null, proveedor_nombre: p?.nombre ?? null }))}
                    />
                  </Field>
                </div>
                <div className="sm:col-span-2">
                  <Field label="Cliente (opcional)">
                    <ClientePicker
                      id={form.cliente_id} nombre={form.cliente_nombre}
                      onChange={(c) => setForm((f) => ({ ...f, cliente_id: c?.id ?? null, cliente_nombre: c?.nombre ?? null }))}
                    />
                  </Field>
                </div>
              </section>

              {/* Monto + moneda */}
              <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {esDominio ? (
                    <Field label="Tipo de dominio">
                      <label className="flex min-h-[42px] cursor-pointer items-center gap-2.5 rounded-xl border border-[#4FAEB2]/25 bg-white px-3 py-2 shadow-sm transition hover:border-[#4FAEB2]/50">
                        <input type="checkbox" checked={esComPy}
                          onChange={(e) => { const py = e.target.checked; setForm((f) => ({ ...f, moneda: py ? "PYG" : "USD", monto_origen: py ? MAX_DOM_PYG : MAX_DOM_USD })); }}
                          className="h-4 w-4 shrink-0 rounded border-slate-300 text-[#3F8E91] focus:ring-[#4FAEB2]" />
                        <span className="truncate text-sm font-semibold text-slate-700">Es dominio .com.py</span>
                      </label>
                      <p className="mt-1 text-[11px] text-slate-500">Nacional: se carga en guaraníes.</p>
                    </Field>
                  ) : (
                    <Field label="Moneda">
                      <Segmented
                        value={form.moneda}
                        onChange={(v) => set("moneda", v as "PYG" | "USD")}
                        options={[{ v: "PYG", l: "Guaraníes ₲" }, { v: "USD", l: "Dólares US$" }]}
                      />
                    </Field>
                  )}
                  <Field label={`Monto ${esUSD ? "(US$)" : "(₲)"} *`}>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-[#3F8E91]">{esUSD ? "US$" : "₲"}</span>
                      {esUSD ? (
                        <MontoDecimal value={form.monto_origen} max={capDominio} onChange={(n) => set("monto_origen", n)} placeholder="0,00" className={`${INPUT} pl-11 text-right font-semibold tabular-nums`} />
                      ) : (
                        <MontoInput value={form.monto_origen} onChange={(n) => set("monto_origen", capDominio != null ? Math.min(n, capDominio) : n)} decimals={false} placeholder="0" className={`${INPUT} pl-7 text-right font-semibold tabular-nums`} />
                      )}
                    </div>
                    {esDominio && <p className="mt-1 text-[11px] font-medium text-[#3F8E91]">Tope: {esComPy ? "₲ 150.000" : "US$ 15"} para dominios{esComPy ? " .com.py" : ""}.</p>}
                  </Field>
                </div>

                {esUSD && (
                  <div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Cotización del día (₲ por US$ 1)">
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-[#3F8E91]">₲</span>
                          <MontoInput value={form.tipo_cambio ?? 0} onChange={(n) => set("tipo_cambio", n)} decimals={false} placeholder="0" className={`${INPUT} pl-7 text-right font-semibold tabular-nums`} />
                        </div>
                      </Field>
                      <Field label="Equivale a">
                        <div className="flex min-h-[42px] items-center justify-end rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-500 ring-1 ring-slate-200">
                          <span className="truncate">{usd(Number(form.monto_origen) || 0)} × {gs(Number(form.tipo_cambio) || 0).replace("₲ ", "")} =&nbsp;</span>
                          <b className="shrink-0 tabular-nums text-slate-800">{gs(baseGs)}</b>
                        </div>
                      </Field>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      <p className="truncate text-[11px] text-slate-400">{cotizInfo ? (cotizInfo.stale ? "Sin conexión con el mercado: ajustala a mano." : `Fuente: ${cotizInfo.fuente}`) : "Cotización de mercado"}</p>
                      <button type="button" onClick={() => cargarCotiz(true)} className="shrink-0 rounded-md bg-[#4FAEB2]/10 px-2 py-0.5 text-[11px] font-semibold text-[#3F8E91] transition hover:bg-[#4FAEB2]/20">Usar mercado</button>
                    </div>
                  </div>
                )}

                {/* Compra internacional */}
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 transition hover:border-[#4FAEB2]/40">
                  <input type="checkbox" checked={form.internacional} onChange={(e) => set("internacional", e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#3F8E91] focus:ring-[#4FAEB2]" />
                  <span className="text-sm">
                    <span className="font-semibold text-slate-700">Compra internacional</span>
                    <span className="block text-xs text-slate-500">Suma 10% de interés al total (compras del exterior).</span>
                  </span>
                </label>

                {/* Delivery */}
                <div className={`rounded-xl border p-3 transition ${form.delivery ? "border-[#4FAEB2]/40 bg-[#4FAEB2]/[0.05]" : "border-slate-200 bg-slate-50/60 hover:border-[#4FAEB2]/40"}`}>
                  <label className="flex cursor-pointer items-start gap-3">
                    <input type="checkbox" checked={form.delivery}
                      onChange={(e) => setForm((f) => ({ ...f, delivery: e.target.checked, costo_envio: e.target.checked ? f.costo_envio : 0 }))}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#3F8E91] focus:ring-[#4FAEB2]" />
                    <span className="text-sm">
                      <span className="font-semibold text-slate-700">Delivery</span>
                      <span className="block text-xs text-slate-500">Marcalo si el gasto tiene envío: el costo se suma al total.</span>
                    </span>
                  </label>
                  {form.delivery && (
                    <div className="mt-3 sm:max-w-[16rem]">
                      <Field label="Costo del envío (₲) *">
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-[#3F8E91]">₲</span>
                          <MontoInput value={form.costo_envio} onChange={(n) => set("costo_envio", n)} decimals={false} placeholder="0" className={`${INPUT} pl-7 text-right font-semibold tabular-nums`} />
                        </div>
                      </Field>
                    </div>
                  )}
                </div>

                {/* Método de pago */}
                <Field label="Método de pago">
                  <Select value={form.metodo_pago ?? ""} onChange={(e) => set("metodo_pago", e.target.value || null)}>
                    <option value="">(Elegir método)</option>
                    {METODOS_PAGO.map((m) => <option key={m} value={m}>{m}</option>)}
                  </Select>
                </Field>

                {/* Datos para transferir (solo si el método es Transferencia) */}
                {form.metodo_pago === "Transferencia" && (
                  <div className="rounded-xl border border-[#4FAEB2]/30 bg-[#4FAEB2]/[0.05] p-3">
                    <p className="text-sm font-semibold text-slate-700">Datos para la transferencia</p>
                    <p className="mb-3 text-xs text-slate-500">Opcionales. Los ve quien aprueba y quien paga, para transferir sin tener que pedirlos.</p>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Banco">
                        <input className={INPUT} maxLength={120} placeholder="Ej: Itaú, Continental, Sudameris"
                          value={form.transf_banco ?? ""} onChange={(e) => set("transf_banco", e.target.value || null)} />
                      </Field>
                      <Field label="N.º de cuenta">
                        <input className={INPUT} maxLength={120} placeholder="Ej: 66-584141-05"
                          value={form.transf_cuenta ?? ""} onChange={(e) => set("transf_cuenta", e.target.value || null)} />
                      </Field>
                      <Field label="Titular">
                        <input className={INPUT} maxLength={120} placeholder="Nombre o razón social"
                          value={form.transf_titular ?? ""} onChange={(e) => set("transf_titular", e.target.value || null)} />
                      </Field>
                      <Field label="RUC o CI">
                        <input className={INPUT} maxLength={120} placeholder="Ej: 80020843-9"
                          value={form.transf_documento ?? ""} onChange={(e) => set("transf_documento", e.target.value || null)} />
                      </Field>
                      <div className="sm:col-span-2">
                        <Field label="Alias">
                          <input className={INPUT} maxLength={120} placeholder="Alias de la cuenta (celular, RUC, correo…)"
                            value={form.transf_alias ?? ""} onChange={(e) => set("transf_alias", e.target.value || null)} />
                        </Field>
                      </div>
                    </div>
                  </div>
                )}
              </section>

              {/* Vencimiento (solo mensual) */}
              {form.recurrencia === "mensual" && (
                <section className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 shadow-sm">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Día de vencimiento *">
                      <Select value={form.dia_vencimiento != null ? String(form.dia_vencimiento) : ""} onChange={(e) => set("dia_vencimiento", e.target.value ? Number(e.target.value) : null)}>
                        <option value="">(Elegir día del mes)</option>
                        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Día {d} de cada mes</option>)}
                      </Select>
                    </Field>
                    <Field label="Hora del aviso">
                      <input type="time" className={INPUT} value={form.hora_aviso ?? "08:00"} onChange={(e) => set("hora_aviso", e.target.value || "08:00")} />
                    </Field>
                  </div>
                  <p className="mt-2 text-xs text-amber-700">Vence ese día todos los meses (si el mes no tiene ese día, el último). Dos días antes, a la hora que elijas, se avisa a Guillermo y Juliana; el día del vencimiento aparece un recordatorio al iniciar sesión.</p>
                </section>
              )}

              {mode === "revisar" && !puedeAprobar && (
                <p className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500">Solo Guillermo (o un administrador) puede aprobar o rechazar esta solicitud. Vos podés corregirla y guardar.</p>
              )}

              {rechazando && (
                <section className="rounded-2xl border border-rose-200 bg-white p-4 shadow-sm">
                  <p className="text-sm font-semibold text-slate-800">¿Por qué la rechazás?</p>
                  <p className="mt-0.5 text-xs text-slate-500">El motivo es obligatorio: lo ve quien la solicitó y queda en el reporte de Gastos.</p>
                  <textarea autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={500}
                    placeholder="Ej: no está presupuestado este mes"
                    className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none focus:border-rose-400 focus:ring-4 focus:ring-rose-100" />
                </section>
              )}

              {/* Total */}
              <div className="overflow-hidden rounded-2xl border border-[#4FAEB2]/30 bg-gradient-to-r from-[#4FAEB2]/10 to-[#4FAEB2]/[0.04]">
                <div className="flex flex-wrap items-center justify-end gap-x-8 gap-y-1 px-4 py-3 text-sm">
                  {(form.internacional || envio > 0) && <span className="text-slate-500">Base: <b className="text-slate-800 tabular-nums">{gs(baseGs)}</b></span>}
                  {form.internacional && <span className="text-slate-500">Interés 10%: <b className="text-slate-800 tabular-nums">{gs(interes)}</b></span>}
                  {envio > 0 && <span className="text-slate-500">Delivery: <b className="text-slate-800 tabular-nums">{gs(envio)}</b></span>}
                  <span className="text-slate-600">Total: <b className="text-lg text-[#2f6f72] tabular-nums">{gs(totalGs)}</b></span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-white p-4">
          {done ? (
            <button onClick={onSaved} className="rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:brightness-105">Cerrar</button>
          ) : mode === "nuevo" ? (
            <>
              <button onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50">Cancelar</button>
              <button onClick={crear} disabled={busy || loading || !canSubmit} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none">
                {busy ? "Creando…" : "Crear solicitud"}
              </button>
            </>
          ) : (
            <>
              {rechazando ? (
                <>
                  <button onClick={() => { setRechazando(false); setError(null); }} disabled={busy} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50">Volver</button>
                  <button onClick={rechazar} disabled={busy || motivo.trim().length < 3} className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-rose-600/20 transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none">
                    {busy ? "Rechazando…" : "Confirmar rechazo"}
                  </button>
                </>
              ) : (
                <>
                  {puedeAprobar && (
                    <button onClick={() => setRechazando(true)} disabled={busy} className="mr-auto inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-sm font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-40">Rechazar</button>
                  )}
                  <button onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50">Cancelar</button>
                  {hayCambios && (
                    <button onClick={guardarSolo} disabled={busy || loading || !canSubmit} className="rounded-xl border border-[#4FAEB2]/40 bg-white px-4 py-2.5 text-sm font-semibold text-[#3F8E91] transition hover:bg-[#4FAEB2]/10 disabled:opacity-40">Guardar cambios</button>
                  )}
                  {puedeAprobar && (
                    <button onClick={aprobar} disabled={busy || loading || !canSubmit} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-emerald-500/25 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none">
                      {busy ? "Enviando…" : "Aprobar y enviar a Directorio"}
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const INPUT = "w-full rounded-xl border border-[#4FAEB2]/25 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm transition placeholder:text-slate-400 hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25";

/**
 * Monto con decimales (dólares): permite escribir "54,50" o "54.50". El input común de
 * montos reformatea en cada tecla y se come la coma, por eso este guarda el texto tal cual.
 */
function MontoDecimal({ value, onChange, max, className, placeholder }: {
  value: number; onChange: (n: number) => void; max?: number | null; className?: string; placeholder?: string;
}) {
  const aTexto = (n: number) => (n ? String(Math.round(n * 100) / 100).replace(".", ",") : "");
  const [txt, setTxt] = useState(() => aTexto(Number(value) || 0));
  // Si el valor cambia desde afuera (ej. al elegir "Dominio" o cargar la solicitud), se refleja.
  useEffect(() => {
    const actual = parseFloat(txt.replace(",", ".")) || 0;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Math.abs(actual - (Number(value) || 0)) > 0.0001) setTxt(aTexto(Number(value) || 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      type="text"
      inputMode="decimal"
      value={txt}
      placeholder={placeholder}
      className={className}
      onChange={(e) => {
        // Solo dígitos y UN separador decimal (coma o punto), con hasta 2 decimales.
        let t = e.target.value.replace(/[^\d.,]/g, "").replace(/\./g, ",");
        const i = t.indexOf(",");
        if (i !== -1) t = t.slice(0, i + 1) + t.slice(i + 1).replace(/,/g, "").slice(0, 2);
        let n = parseFloat(t.replace(",", ".")) || 0;
        if (max != null && n > max) { n = max; t = aTexto(max); }
        setTxt(t);
        onChange(n);
      }}
    />
  );
}

function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const { className, children, ...rest } = props;
  return (
    <div className="relative">
      <select {...rest} className={`${INPUT} cursor-pointer appearance-none pr-9 ${className ?? ""}`}>{children}</select>
      <svg className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#3F8E91]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
    </div>
  );
}

/** Buscador de cliente (opcional): si se elige uno, el gasto queda asociado a su ficha. */
function ClientePicker({ id, nombre, onChange }: { id: string | null; nombre: string | null; onChange: (c: ClienteGastoOpcion | null) => void }) {
  const [q, setQ] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [opciones, setOpciones] = useState<ClienteGastoOpcion[]>([]);
  const [buscando, setBuscando] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    const t = setTimeout(async () => {
      setBuscando(true);
      const r = await buscarClientesGasto(q);
      if (!vivo) return;
      setOpciones(r.ok ? r.data.clientes : []);
      setBuscando(false);
    }, 220);
    return () => { vivo = false; clearTimeout(t); };
  }, [q, abierto]);

  if (id) {
    return (
      <div>
        <div className="flex min-h-[42px] items-center justify-between gap-2 rounded-xl border border-[#4FAEB2]/40 bg-[#4FAEB2]/[0.07] px-3 py-2">
          <span className="truncate text-sm font-semibold text-slate-800">{nombre || "Cliente"}</span>
          <button type="button" onClick={() => onChange(null)} className="shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold text-slate-500 transition hover:bg-white hover:text-rose-600">Quitar</button>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">El gasto va a aparecer en la ficha de este cliente.</p>
      </div>
    );
  }
  return (
    <div className="relative">
      <div className="relative">
        <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
        <input className={`${INPUT} pl-9`} placeholder="Buscar cliente por nombre o RUC…" value={q}
          onChange={(e) => { setQ(e.target.value); setAbierto(true); }}
          onFocus={() => setAbierto(true)}
          onBlur={() => setTimeout(() => setAbierto(false), 150)} />
      </div>
      {abierto && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {buscando && opciones.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-400">Buscando…</p>
          ) : opciones.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-400">Ningún cliente coincide.</p>
          ) : opciones.map((c) => (
            <button key={c.id} type="button" onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onChange(c); setQ(""); setAbierto(false); }}
              className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition hover:bg-[#4FAEB2]/10">
              <span className="truncate font-medium text-slate-800">{c.nombre}</span>
              {c.ruc ? <span className="shrink-0 text-[11px] tabular-nums text-slate-400">{c.ruc}</span> : null}
            </button>
          ))}
        </div>
      )}
      <p className="mt-1 text-[11px] text-slate-400">Si el gasto es por un cliente, elegilo y queda en su ficha.</p>
    </div>
  );
}

/**
 * Buscador de proveedor (opcional): a quién se le paga el gasto. Si no está en la lista,
 * se carga ahí mismo con nombre y RUC (opcional) y queda guardado en Proveedores.
 */
function ProveedorPicker({ id, nombre, onChange }: { id: string | null; nombre: string | null; onChange: (p: ProveedorGastoOpcion | null) => void }) {
  const [q, setQ] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [opciones, setOpciones] = useState<ProveedorGastoOpcion[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [nuevo, setNuevo] = useState<{ nombre: string; ruc: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    const t = setTimeout(async () => {
      setBuscando(true);
      const r = await buscarProveedoresGasto(q);
      if (!vivo) return;
      setOpciones(r.ok ? r.data.proveedores : []);
      setBuscando(false);
    }, 220);
    return () => { vivo = false; clearTimeout(t); };
  }, [q, abierto]);

  const guardarNuevo = async () => {
    if (!nuevo || guardando) return;
    if (nuevo.nombre.trim().length < 2) { setError("Escribí el nombre del proveedor."); return; }
    setGuardando(true); setError(null);
    const r = await crearProveedorGasto(nuevo.nombre.trim(), nuevo.ruc.trim() || null);
    setGuardando(false);
    if (!r.ok) { setError(r.error); return; }
    onChange(r.data.proveedor);
    setNuevo(null); setQ("");
  };

  if (id) {
    return (
      <div className="flex min-h-[42px] items-center justify-between gap-2 rounded-xl border border-[#4FAEB2]/40 bg-[#4FAEB2]/[0.07] px-3 py-2">
        <span className="truncate text-sm font-semibold text-slate-800">{nombre || "Proveedor"}</span>
        <button type="button" onClick={() => onChange(null)} className="shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold text-slate-500 transition hover:bg-white hover:text-rose-600">Quitar</button>
      </div>
    );
  }
  if (nuevo) {
    return (
      <div className="rounded-xl border border-[#4FAEB2]/40 bg-[#4FAEB2]/[0.05] p-3">
        <p className="mb-2 text-xs font-semibold text-slate-700">Nuevo proveedor</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_11rem]">
          <input autoFocus className={INPUT} placeholder="Nombre del proveedor *" maxLength={150} value={nuevo.nombre}
            onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void guardarNuevo(); } }} />
          <input className={INPUT} placeholder="RUC (opcional)" maxLength={30} value={nuevo.ruc}
            onChange={(e) => setNuevo({ ...nuevo, ruc: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void guardarNuevo(); } }} />
        </div>
        {error ? <p className="mt-2 text-xs font-medium text-rose-600">{error}</p> : null}
        <div className="mt-2.5 flex justify-end gap-2">
          <button type="button" disabled={guardando} onClick={() => { setNuevo(null); setError(null); }}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-white">Cancelar</button>
          <button type="button" disabled={guardando} onClick={() => void guardarNuevo()}
            className="rounded-lg bg-[#4FAEB2] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#3F8E91] disabled:opacity-60">
            {guardando ? "Guardando…" : "Guardar proveedor"}
          </button>
        </div>
      </div>
    );
  }
  const abrirNuevo = () => { setNuevo({ nombre: q.trim(), ruc: "" }); setAbierto(false); setError(null); };
  return (
    <div className="relative">
      <div className="relative">
        <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
        <input className={`${INPUT} pl-9`} placeholder="Buscar proveedor por nombre o RUC…" value={q}
          onChange={(e) => { setQ(e.target.value); setAbierto(true); }}
          onFocus={() => setAbierto(true)}
          onBlur={() => setTimeout(() => setAbierto(false), 150)} />
      </div>
      {abierto && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
          {buscando && opciones.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-400">Buscando…</p>
          ) : opciones.length === 0 ? (
            <p className="px-3 py-2 text-xs text-slate-400">Ningún proveedor coincide.</p>
          ) : opciones.map((p) => (
            <button key={p.id} type="button" onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onChange(p); setQ(""); setAbierto(false); }}
              className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition hover:bg-[#4FAEB2]/10">
              <span className="truncate font-medium text-slate-800">{p.nombre}</span>
              {p.ruc ? <span className="shrink-0 text-[11px] tabular-nums text-slate-400">{p.ruc}</span> : null}
            </button>
          ))}
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={abrirNuevo}
            className="flex w-full items-center gap-2 border-t border-slate-100 px-3 py-2 text-left text-sm font-semibold text-[#3F8E91] transition hover:bg-[#4FAEB2]/10">
            <span className="text-base leading-none">+</span>
            <span className="truncate">{q.trim() ? `Cargar "${q.trim()}" como proveedor nuevo` : "Cargar proveedor nuevo"}</span>
          </button>
        </div>
      )}
      <p className="mt-1 text-[11px] text-slate-400">A quién se le paga. Si no está en la lista, cargalo acá mismo.</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</label>
      {children}
    </div>
  );
}

function Segmented({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { v: string; l: string }[] }) {
  return (
    <div className="flex gap-1 rounded-xl border border-[#4FAEB2]/25 bg-white p-1 shadow-sm">
      {options.map((o) => (
        <button key={o.v} type="button" onClick={() => onChange(o.v)}
          className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-semibold transition ${value === o.v ? "bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] text-white shadow-sm" : "text-slate-500 hover:bg-slate-50"}`}>
          {o.l}
        </button>
      ))}
    </div>
  );
}
