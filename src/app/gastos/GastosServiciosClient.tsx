"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getGastos, type Gasto } from "@/lib/gastos/actions";
import { getCuentasContablesOpciones, type CuentaContableOpcion } from "@/lib/compras/storage";
import { getProveedores } from "@/lib/proveedores/storage";
import type { Proveedor } from "@/lib/proveedores/types";
import MontoInput from "@/components/ui/MontoInput";
import {
  confirmarNuevo, confirmarExistente, guardarSolicitud, eliminarBorrador, anularGasto, getGastoDetalle,
  type GastoHeaderForm, type GastoItemForm, type IvaTipo, type GastoEstado,
} from "@/lib/gastos/servicios-client";
import { FechaSelect } from "@/components/ui/FechaSelect";

// IVA INCLUIDO: el monto ingresado es el total (con IVA); el IVA se deduce.
const IVA_FACTOR: Record<IvaTipo, number> = { exenta: 0, "5": 5 / 105, "10": 10 / 110 };
const TIPO_COMPROBANTES = ["Factura", "Factura Electrónica", "Factura Virtual", "Factura de Exportación", "Autofactura", "Boleta", "Nota de Crédito", "Nota de Débito", "Recibo", "Otro"];
const fmt = (n: number) => `₲ ${Math.round(n).toLocaleString("es-PY")}`;
/** Timbrado no requerido para Recibo / Otro (coincide con la regla del backend). */
function requiereTimbrado(tipo: string | null): boolean {
  const t = (tipo ?? "").trim().toLowerCase();
  return !(t === "" || t === "recibo" || t === "otro");
}
function genIdemKey(): string {
  try { if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID(); } catch {}
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const ESTADO_BADGE: Record<GastoEstado, string> = {
  borrador: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",
  confirmado: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
  anulado: "bg-rose-50 text-rose-600 ring-1 ring-rose-200",
  historico: "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
};
const ESTADO_LBL: Record<string, string> = {
  borrador: "Borrador", confirmado: "Confirmado", anulado: "Anulado", historico: "Histórico",
};

// Tarjetas de resumen (clickeables: filtran por estado).
const KPIS: { l: string; key: "total" | GastoEstado; estado: string; dot: string }[] = [
  { l: "Total", key: "total", estado: "", dot: "#4FAEB2" },
  { l: "Borradores", key: "borrador", estado: "borrador", dot: "#94a3b8" },
  { l: "Confirmados", key: "confirmado", estado: "confirmado", dot: "#10b981" },
  { l: "Anulados", key: "anulado", estado: "anulado", dot: "#f43f5e" },
  { l: "Históricos", key: "historico", estado: "historico", dot: "#f59e0b" },
];

/** Formatea el número de comprobante con guiones automáticos: 3-3-7 (001-001-0000001). */
function formatComprobante(raw: string): string {
  const d = raw.replace(/\D/g, "").slice(0, 13);
  let out = d.slice(0, 3);
  if (d.length > 3) out += "-" + d.slice(3, 6);
  if (d.length > 6) out += "-" + d.slice(6, 13);
  return out;
}

function firstOfMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type Mode = "nuevo" | "editar" | "completar";

export default function GastosServiciosClient({ ocultarBorradores = false }: { ocultarBorradores?: boolean } = {}) {
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtroEstado, setFiltroEstado] = useState<string>("");
  const [busqueda, setBusqueda] = useState("");
  const [desde, setDesde] = useState<string>(firstOfMonth());
  const [hasta, setHasta] = useState<string>(today());

  const [cuentas, setCuentas] = useState<CuentaContableOpcion[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("nuevo");
  const [editId, setEditId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setGastos(await getGastos());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error de red");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    getCuentasContablesOpciones().then(setCuentas);
    getProveedores().then((p) => setProveedores(p.filter((x) => x.estado === "activo")));
  }, [load]);

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return gastos.filter((g) => {
      if (ocultarBorradores && g.estado === "borrador") return false;
      if (filtroEstado && (g.estado ?? "") !== filtroEstado) return false;
      const fechaG = (g.fecha_comprobante ?? g.fecha ?? "").slice(0, 10);
      if (desde && fechaG && fechaG < desde) return false;
      if (hasta && fechaG && fechaG > hasta) return false;
      if (!q) return true;
      return (
        (g.numero ?? "").toLowerCase().includes(q) ||
        (g.proveedor_nombre ?? "").toLowerCase().includes(q) ||
        (g.descripcion ?? "").toLowerCase().includes(q) ||
        (g.numero_comprobante ?? "").toLowerCase().includes(q)
      );
    });
  }, [gastos, filtroEstado, busqueda, desde, hasta, ocultarBorradores]);

  const resumen = useMemo(() => {
    const by = (e: GastoEstado) => gastos.filter((g) => g.estado === e).length;
    return { total: gastos.length, borrador: by("borrador"), confirmado: by("confirmado"), anulado: by("anulado"), historico: by("historico") };
  }, [gastos]);

  function abrirNuevo() { setMode("nuevo"); setEditId(null); setFormOpen(true); }
  function abrirEditar(id: string) { setMode("editar"); setEditId(id); setFormOpen(true); }
  function abrirCompletar(id: string) { setMode("completar"); setEditId(id); setFormOpen(true); }

  async function accionEliminar(g: Gasto) {
    if (!window.confirm(`¿Eliminar el borrador? Esta acción no se puede deshacer.`)) return;
    setError(null);
    const r = await eliminarBorrador(g.id);
    if (!r.ok) { setError(r.error); return; }
    await load();
  }
  async function accionAnular(g: Gasto) {
    const motivo = window.prompt("Motivo de anulación (mín. 3 caracteres):") ?? "";
    if (motivo.trim().length < 3) { if (motivo !== "") setError("Motivo inválido."); return; }
    setError(null);
    const r = await anularGasto(g.id, motivo.trim());
    if (!r.ok) { setError(r.error); return; }
    await load();
  }

  const hayFiltros = !!(busqueda || desde || hasta || filtroEstado);

  return (
    <div className="space-y-6 pb-10">
      {/* Encabezado */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-[#4FAEB2] shadow-[0_0_0_3px_rgba(79,174,178,0.18)]" />
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#4FAEB2]">Finanzas · Gastos y Servicios</p>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Gastos y Servicios</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Documentos que no afectan inventario (servicios, alquiler, honorarios, etc.) con datos fiscales y contables.</p>
        </div>
        <button onClick={abrirNuevo} className="group inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:shadow-lg hover:brightness-105 active:scale-[0.98]">
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          Nuevo gasto o servicio
        </button>
      </div>

      {/* Resumen (tarjetas clickeables) */}
      <div className={`grid grid-cols-2 gap-3 ${ocultarBorradores ? "sm:grid-cols-4" : "sm:grid-cols-5"}`}>
        {(ocultarBorradores ? KPIS.filter((k) => k.key !== "borrador") : KPIS).map((k) => {
          const activa = filtroEstado === k.estado;
          const v = resumen[k.key];
          return (
            <button
              key={k.l}
              onClick={() => setFiltroEstado(activa && k.estado !== "" ? "" : k.estado)}
              className={`group relative overflow-hidden rounded-2xl border bg-white px-4 py-3.5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${activa ? "border-[#4FAEB2] ring-2 ring-[#4FAEB2]/25" : "border-slate-200/80"}`}
            >
              <span className="absolute inset-y-0 left-0 w-1" style={{ background: k.dot }} />
              <div className="flex items-center gap-1.5 pl-1">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: k.dot }} />
                <p className="text-[11px] font-medium text-slate-400">{k.l}</p>
              </div>
              <p className="mt-0.5 pl-1 text-2xl font-bold tabular-nums text-slate-800">{v}</p>
            </button>
          );
        })}
      </div>

      {/* Barra de filtros */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-sm">
        <div className="relative min-w-[16rem] flex-1">
          <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por número, proveedor, comprobante…"
            className="w-full rounded-xl border border-[#4FAEB2]/25 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 shadow-sm transition placeholder:text-slate-400 hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25" />
        </div>
        <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">Desde
          <FechaSelect value={desde} onChange={(e) => setDesde(e.target.value)} className={INPUT_SM} />
        </label>
        <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">Hasta
          <FechaSelect value={hasta} onChange={(e) => setHasta(e.target.value)} className={INPUT_SM} />
        </label>
        {(desde || hasta) && (
          <button onClick={() => { setDesde(""); setHasta(""); }} className="rounded-lg px-2 py-1 text-xs font-semibold text-[#3F8E91] transition hover:bg-[#4FAEB2]/10">Todas las fechas</button>
        )}
        <NativeSelect value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)} className="min-w-[10rem]">
          <option value="">Todos los estados</option>
          {!ocultarBorradores && <option value="borrador">Borradores</option>}
          <option value="confirmado">Confirmados</option>
          <option value="anulado">Anulados</option>
          <option value="historico">Históricos pendientes</option>
        </NativeSelect>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      {/* Tabla */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b border-slate-200 bg-gradient-to-r from-[#4FAEB2]/10 to-transparent text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Número</th>
                <th className="px-4 py-3 text-left">Proveedor</th>
                <th className="px-4 py-3 text-left">Comprobante</th>
                <th className="px-4 py-3 text-left">Fecha</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-center">Estado</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">Cargando…</td></tr>
              ) : filtradas.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-14 text-center">
                  <div className="mx-auto flex max-w-xs flex-col items-center gap-2 text-slate-400">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#4FAEB2]/10 text-[#4FAEB2]">
                      <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" /><path d="M8 13h8M8 17h5" /></svg>
                    </div>
                    <p className="text-sm font-medium text-slate-500">{hayFiltros ? "No hay gastos o servicios que coincidan." : "Todavía no cargaste gastos o servicios."}</p>
                  </div>
                </td></tr>
              ) : filtradas.map((g) => (
                <tr key={g.id} className={`transition hover:bg-[#4FAEB2]/[0.04] ${g.estado === "anulado" ? "opacity-60" : ""}`}>
                  <td className="px-4 py-2.5 text-xs">
                    <span className="font-mono font-medium text-slate-600">{g.numero ?? "—"}</span>
                    {(g.estado === "historico" || (g.estado === "confirmado" && g.estado_contable !== "contabilizado")) && (
                      <span className="mt-0.5 block text-[10px] italic text-slate-400">Sin asiento contable</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-slate-800">{g.proveedor_nombre ?? <span className="font-normal italic text-slate-400">Sin proveedor</span>}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{[g.tipo_comprobante, g.numero_comprobante].filter(Boolean).join(" ") || "—"}</td>
                  <td className="px-4 py-2.5 text-xs tabular-nums text-slate-500">{(g.fecha_comprobante ?? g.fecha ?? "").slice(0, 10) || "—"}</td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-800">{fmt(g.total ?? g.monto ?? 0)}</td>
                  <td className="px-4 py-2.5 text-center">
                    <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ESTADO_BADGE[(g.estado ?? "historico") as GastoEstado]}`}>
                      {ESTADO_LBL[g.estado ?? ""] ?? g.estado ?? "—"}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1.5 text-xs">
                      {g.estado === "borrador" && (
                        <>
                          <button onClick={() => abrirEditar(g.id)} className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white shadow-sm transition hover:bg-emerald-700">Abrir y confirmar</button>
                          <button onClick={() => accionEliminar(g)} className="rounded-lg px-2 py-1 font-medium text-rose-600 transition hover:bg-rose-50">Eliminar</button>
                        </>
                      )}
                      {g.estado === "confirmado" && (
                        <button onClick={() => accionAnular(g)} className="rounded-lg px-2 py-1 font-medium text-rose-600 transition hover:bg-rose-50">Anular</button>
                      )}
                      {g.estado === "historico" && (
                        <button onClick={() => abrirCompletar(g.id)} className="rounded-lg bg-amber-500 px-2.5 py-1 font-semibold text-white shadow-sm transition hover:bg-amber-600">Completar</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {formOpen && (
        <GastoFormModal
          mode={mode}
          gastoId={editId}
          cuentas={cuentas}
          proveedores={proveedores}
          onClose={() => setFormOpen(false)}
          onSaved={() => { setFormOpen(false); load(); }}
        />
      )}
    </div>
  );
}

function emptyItem(): GastoItemForm {
  return { descripcion: "", cuenta_contable_id: null, subtotal: 0, iva_tipo: "10" };
}

export function GastoFormModal({
  mode, gastoId, cuentas, proveedores, solicitud = false, onClose, onSaved, onRechazar,
}: {
  mode: Mode;
  gastoId: string | null;
  cuentas: CuentaContableOpcion[];
  proveedores: Proveedor[];
  /** true = pestaña "Solicitudes de gasto": crea borrador, y al revisar ofrece Aprobar/Rechazar. */
  solicitud?: boolean;
  onClose: () => void;
  onSaved: () => void;
  onRechazar?: () => void;
}) {
  const [form, setForm] = useState<GastoHeaderForm>({
    proveedor_id: null, descripcion: null, tipo_comprobante: "Factura", numero_comprobante: null,
    timbrado: null, fecha_comprobante: null, fecha_contable: null, tipo_pago: "contado",
    plazo_dias: null, fecha_vencimiento: null, moneda: "PYG", cuenta_contrapartida_id: null, items: [emptyItem()],
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadingDetalle, setLoadingDetalle] = useState(mode !== "nuevo");
  const [doneNumero, setDoneNumero] = useState<string | null>(null);
  const [idemKey] = useState(() => genIdemKey());

  // Sugerencia de cuenta de pago por defecto (Caja/Banco) desde Configuración Contable.
  useEffect(() => {
    if (mode !== "nuevo") return;
    (async () => {
      try {
        const { apiFetch } = await import("@/lib/api/fetch-with-supabase-session");
        const r = await apiFetch("/api/configuracion/contable");
        const j = await r.json().catch(() => ({}));
        const def = j?.data?.config?.cuenta_caja_id ?? j?.data?.config?.cuenta_banco_id ?? null;
        if (def) setForm((f) => (f.cuenta_contrapartida_id ? f : { ...f, cuenta_contrapartida_id: def }));
      } catch {}
    })();
  }, [mode]);

  useEffect(() => {
    if (mode === "nuevo" || !gastoId) return;
    getGastoDetalle(gastoId).then((r) => {
      if (!r.ok) { setError(r.error); setLoadingDetalle(false); return; }
      const h = r.data.header;
      setForm({
        proveedor_id: h.proveedor_id ?? null,
        descripcion: h.descripcion ?? null,
        tipo_comprobante: h.tipo_comprobante ?? "Factura",
        numero_comprobante: h.numero_comprobante ?? null,
        timbrado: h.timbrado ?? null,
        fecha_comprobante: h.fecha_comprobante ? String(h.fecha_comprobante).slice(0, 10) : null,
        fecha_contable: h.fecha_contable ? String(h.fecha_contable).slice(0, 10) : null,
        tipo_pago: (h.tipo_pago as "contado" | "credito") ?? "contado",
        plazo_dias: h.plazo_dias ?? null,
        fecha_vencimiento: h.fecha_vencimiento ? String(h.fecha_vencimiento).slice(0, 10) : null,
        moneda: h.moneda ?? "PYG",
        cuenta_contrapartida_id: (h.cuenta_contrapartida_id as string | null) ?? null,
        items: r.data.items.length
          ? r.data.items.map((it) => ({ descripcion: it.descripcion, cuenta_contable_id: it.cuenta_contable_id, subtotal: Number(it.subtotal), iva_tipo: it.iva_tipo }))
          : [emptyItem()],
      });
      setLoadingDetalle(false);
    });
  }, [mode, gastoId]);

  const totals = useMemo(() => {
    let sub = 0, iva = 0, total = 0;
    for (const it of form.items) {
      const monto = Number(it.subtotal) || 0; // total con IVA
      const ivaLinea = Math.round(monto * IVA_FACTOR[it.iva_tipo]);
      sub += monto - ivaLinea; iva += ivaLinea; total += monto;
    }
    return { sub, iva, total };
  }, [form.items]);

  function setField<K extends keyof GastoHeaderForm>(k: K, v: GastoHeaderForm[K]) { setForm((f) => ({ ...f, [k]: v })); }
  function setItem(i: number, patch: Partial<GastoItemForm>) {
    setForm((f) => ({ ...f, items: f.items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)) }));
  }
  function setItemCuenta(i: number, id: string | null) {
    const c = cuentas.find((x) => x.id === id);
    setForm((f) => ({
      ...f,
      items: f.items.map((it, idx) =>
        idx === i
          ? { ...it, cuenta_contable_id: id, descripcion: it.descripcion.trim() ? it.descripcion : (c?.denominacion ?? "") }
          : it
      ),
    }));
  }
  function addItem() { setForm((f) => ({ ...f, items: [...f.items, emptyItem()] })); }
  function removeItem(i: number) { setForm((f) => ({ ...f, items: f.items.length > 1 ? f.items.filter((_, idx) => idx !== i) : f.items })); }

  // Requisitos mínimos para habilitar "Confirmar" (mismos que valida el backend).
  const canSubmit = useMemo(() => {
    const has = (v: string | null) => !!v && String(v).trim() !== "";
    if (!has(form.proveedor_id)) return false;
    if (!has(form.tipo_comprobante)) return false;
    if (!has(form.numero_comprobante)) return false;
    if (!has(form.fecha_comprobante)) return false;
    if (!has(form.fecha_contable)) return false;
    if (!has(form.tipo_pago)) return false;
    if (requiereTimbrado(form.tipo_comprobante) && !has(form.timbrado)) return false;
    if (form.tipo_pago === "contado" && !has(form.cuenta_contrapartida_id)) return false;
    if (form.items.length === 0) return false;
    return form.items.every((it) => it.descripcion.trim() && it.cuenta_contable_id && Number(it.subtotal) > 0);
  }, [form]);

  async function confirmar() {
    if (busy) return; // evita doble clic
    setBusy(true); setError(null);
    try {
      const r = (solicitud && mode === "nuevo") ? await guardarSolicitud(form)
        : mode === "nuevo" ? await confirmarNuevo(form, idemKey)
        : await confirmarExistente(gastoId!, form);
      if (!r.ok) { setError(r.error); return; }
      setDoneNumero((r.data.gasto?.numero as string) ?? "");
    } finally { setBusy(false); }
  }

  // Requisitos mínimos para GUARDAR una solicitud (borrador): al menos una línea válida.
  const canSaveSolicitud = useMemo(
    () => form.items.length > 0 && form.items.every((it) => it.descripcion.trim() && it.cuenta_contable_id && Number(it.subtotal) > 0),
    [form.items],
  );

  const creandoSolicitud = solicitud && mode === "nuevo";
  const titulo = creandoSolicitud ? "Nueva solicitud de gasto"
    : solicitud ? "Revisar solicitud de gasto"
    : mode === "nuevo" ? "Nuevo gasto o servicio"
    : mode === "completar" ? "Completar histórico" : "Revisar y confirmar";

  return (
    <div className="fixed inset-0 z-[120] flex items-start justify-center bg-slate-900/60 px-0 pt-0 backdrop-blur-sm sm:px-4 sm:pt-10" onClick={onClose}>
      <div className="flex h-[100dvh] max-h-[100dvh] w-full max-w-3xl flex-col overflow-hidden rounded-none border-0 bg-white shadow-2xl ring-1 ring-black/5 sm:h-auto sm:max-h-[90dvh] sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        {/* Cabecera del modal */}
        <div className="relative flex items-center justify-between gap-4 border-b border-slate-100 bg-gradient-to-r from-[#4FAEB2]/12 via-white to-white px-5 py-4">
          <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#4FAEB2] to-[#3F8E91]" />
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#4FAEB2]/15 text-[#3F8E91]">
              <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" /><path d="M8 13h8M8 17h5" /></svg>
            </div>
            <div>
              <h2 className="text-lg font-semibold tracking-tight text-slate-900">{titulo}</h2>
              <p className="text-xs text-slate-500">Documento fiscal · no afecta inventario</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="flex h-9 w-9 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50/50 p-5">
          {doneNumero !== null ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 ring-8 ring-emerald-50">
                <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
              </div>
              <p className="text-lg font-semibold text-slate-800">{creandoSolicitud ? "Solicitud de gasto creada" : "Gasto o servicio confirmado"}</p>
              {creandoSolicitud ? (
                <p className="text-sm text-slate-500">Queda pendiente de aprobación.</p>
              ) : (
                <>
                  <p className="text-sm text-slate-500">Número generado: <b className="font-mono text-[#3F8E91]">{doneNumero || "—"}</b></p>
                  <p className="text-xs text-slate-400">Ya aparece en el Libro de Compras.</p>
                </>
              )}
            </div>
          ) : (
            <>
              {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
              {loadingDetalle ? (
                <p className="text-sm text-slate-400">Cargando…</p>
              ) : (
                <>
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
                    <svg className="mt-0.5 h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
                    <span>El control financiero de deuda (Cuentas por Pagar y pagos a proveedores) se habilitará en la <b>Fase 3</b>. Aquí solo se registra el documento fiscal.</span>
                  </div>

                  {/* Sección: datos del comprobante */}
                  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <SectionTitle>Datos del comprobante</SectionTitle>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Proveedor *">
                        <NativeSelect value={form.proveedor_id ?? ""} onChange={(e) => setField("proveedor_id", e.target.value || null)}>
                          <option value="">(Elegir proveedor)</option>
                          {proveedores.map((p) => <option key={p.id} value={String(p.id)}>{p.nombre}{p.ruc ? ` — ${p.ruc}` : ""}</option>)}
                        </NativeSelect>
                      </Field>
                      <Field label="Tipo de comprobante *">
                        <NativeSelect value={form.tipo_comprobante ?? ""} onChange={(e) => setField("tipo_comprobante", e.target.value || null)}>
                          {TIPO_COMPROBANTES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </NativeSelect>
                      </Field>
                      <Field label="Número de comprobante *"><input className={INPUT} inputMode="numeric" value={form.numero_comprobante ?? ""} onChange={(e) => setField("numero_comprobante", formatComprobante(e.target.value) || null)} placeholder="001-001-0000001" /></Field>
                      <Field label={`Timbrado${requiereTimbrado(form.tipo_comprobante) ? " *" : ""}`}><input className={INPUT} value={form.timbrado ?? ""} onChange={(e) => setField("timbrado", e.target.value || null)} placeholder="N° de timbrado" /></Field>
                      <Field label="Fecha de comprobante *"><FechaSelect className={INPUT} value={form.fecha_comprobante ?? ""} onChange={(e) => setField("fecha_comprobante", e.target.value || null)} /></Field>
                      <Field label="Fecha contable *"><FechaSelect className={INPUT} value={form.fecha_contable ?? ""} onChange={(e) => setField("fecha_contable", e.target.value || null)} /></Field>
                    </div>
                  </section>

                  {/* Sección: pago */}
                  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <SectionTitle>Pago</SectionTitle>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label="Condición *">
                        <NativeSelect value={form.tipo_pago ?? "contado"} onChange={(e) => setField("tipo_pago", e.target.value as "contado" | "credito")}>
                          <option value="contado">Contado</option>
                          <option value="credito">Crédito</option>
                        </NativeSelect>
                      </Field>
                      {form.tipo_pago === "contado" && (
                        <Field label="Cuenta de pago *">
                          <CuentaCombobox cuentas={cuentas} value={form.cuenta_contrapartida_id} onChange={(id) => setField("cuenta_contrapartida_id", id)} />
                        </Field>
                      )}
                      {form.tipo_pago === "credito" && (
                        <div className="grid grid-cols-2 gap-2">
                          <Field label="Plazo (días)"><input type="number" className={INPUT} value={form.plazo_dias ?? ""} onChange={(e) => setField("plazo_dias", e.target.value ? parseInt(e.target.value) : null)} /></Field>
                          <Field label="Vencimiento"><FechaSelect className={INPUT} value={form.fecha_vencimiento ?? ""} onChange={(e) => setField("fecha_vencimiento", e.target.value || null)} /></Field>
                        </div>
                      )}
                    </div>
                  </section>

                  {/* Sección: líneas */}
                  <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <div className="mb-3 flex items-center justify-between">
                      <SectionTitle className="mb-0">Líneas · cuenta contable por línea</SectionTitle>
                      <button onClick={addItem} className="inline-flex items-center gap-1 rounded-lg border border-[#4FAEB2]/30 bg-[#4FAEB2]/5 px-2.5 py-1 text-xs font-semibold text-[#3F8E91] transition hover:bg-[#4FAEB2]/15">
                        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                        Agregar línea
                      </button>
                    </div>
                    <div className="space-y-2.5">
                      {form.items.map((it, i) => {
                        const s = Number(it.subtotal) || 0; // total con IVA (incluido)
                        const ivaLinea = Math.round(s * IVA_FACTOR[it.iva_tipo]);
                        const ivaLbl = it.iva_tipo === "exenta" ? "Exento" : `IVA ${it.iva_tipo}%`;
                        return (
                          <div key={i} className="relative space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3 pl-4 transition hover:border-[#4FAEB2]/40">
                            <span className="absolute inset-y-2 left-0 w-1 rounded-full bg-[#4FAEB2]/35" />
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-slate-400">Línea {i + 1}</span>
                              {form.items.length > 1 && (
                                <button onClick={() => removeItem(i)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-rose-500 transition hover:bg-rose-50 hover:text-rose-700">
                                  <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /></svg>
                                  Quitar
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                              <div>
                                <label className={LBL}>Cuenta contable *</label>
                                <CuentaCombobox cuentas={cuentas} value={it.cuenta_contable_id} onChange={(id) => setItemCuenta(i, id)} />
                              </div>
                              <div>
                                <label className={LBL}>Descripción *</label>
                                <input className={INPUT} placeholder="Detalle de la línea" value={it.descripcion} onChange={(e) => setItem(i, { descripcion: e.target.value })} />
                              </div>
                            </div>
                            <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-3">
                              <div>
                                <label className={LBL}>Monto (IVA incluido) *</label>
                                <div className="relative">
                                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-[#3F8E91]">₲</span>
                                  <MontoInput value={it.subtotal} onChange={(n) => setItem(i, { subtotal: n })} decimals={false} placeholder="0" className={`${INPUT} pl-7 text-right font-semibold tabular-nums`} />
                                </div>
                              </div>
                              <div>
                                <label className={LBL}>Tipo de IVA</label>
                                <NativeSelect value={it.iva_tipo} onChange={(e) => setItem(i, { iva_tipo: e.target.value as IvaTipo })}>
                                  <option value="exenta">Exenta</option>
                                  <option value="5">5%</option>
                                  <option value="10">10%</option>
                                </NativeSelect>
                              </div>
                              <div className="rounded-lg bg-white px-3 py-2 text-right text-xs text-slate-500 ring-1 ring-slate-200">
                                <div>{ivaLbl}: <b className="text-slate-700 tabular-nums">{fmt(ivaLinea)}</b></div>
                                <div className="mt-0.5">Total línea: <b className="text-slate-900 tabular-nums">{fmt(s)}</b></div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  {/* Totales */}
                  <div className="overflow-hidden rounded-2xl border border-[#4FAEB2]/30 bg-gradient-to-r from-[#4FAEB2]/10 to-[#4FAEB2]/[0.04]">
                    <div className="flex flex-wrap items-center justify-end gap-x-8 gap-y-1 px-4 py-3 text-sm">
                      <span className="text-slate-500">Subtotal: <b className="text-slate-800 tabular-nums">{fmt(totals.sub)}</b></span>
                      <span className="text-slate-500">IVA: <b className="text-slate-800 tabular-nums">{fmt(totals.iva)}</b></span>
                      <span className="text-slate-600">Total de la operación: <b className="text-lg text-[#2f6f72] tabular-nums">{fmt(totals.total)}</b></span>
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-white p-4">
          {doneNumero !== null ? (
            <button onClick={onSaved} className="rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:brightness-105">Cerrar</button>
          ) : creandoSolicitud ? (
            <>
              <button onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50">Cancelar</button>
              <button onClick={confirmar} disabled={busy || loadingDetalle || !canSaveSolicitud} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none">
                {busy ? "Guardando…" : "Crear solicitud"}
              </button>
            </>
          ) : solicitud ? (
            <>
              {onRechazar ? (
                <button onClick={onRechazar} disabled={busy} className="mr-auto inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-sm font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-40">
                  Rechazar
                </button>
              ) : null}
              <button onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50">Cancelar</button>
              <button onClick={confirmar} disabled={busy || loadingDetalle || !canSubmit} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none">
                {busy ? "Aprobando…" : "Aprobar"}
              </button>
            </>
          ) : (
            <>
              <button onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50">Cancelar</button>
              <button onClick={confirmar} disabled={busy || loadingDetalle || !canSubmit} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none">
                {busy ? "Confirmando…" : "Confirmar gasto o servicio"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const INPUT = "w-full rounded-xl border border-[#4FAEB2]/25 bg-white px-3 py-2.5 text-sm text-slate-800 shadow-sm transition placeholder:text-slate-400 hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25";
const INPUT_SM = "rounded-lg border border-[#4FAEB2]/25 bg-white px-2.5 py-1.5 text-sm text-slate-800 shadow-sm transition hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25";
const LBL = "mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-500";

/** Select nativo con estilo propio (borde turquesa + chevron turquesa). */
function NativeSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const { className, children, ...rest } = props;
  return (
    <div className="relative">
      <select {...rest} className={`${INPUT} cursor-pointer appearance-none pr-9 ${className ?? ""}`}>
        {children}
      </select>
      <svg className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#3F8E91]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <path d="m6 9 6 6 6-6" />
      </svg>
    </div>
  );
}

function SectionTitle({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <h3 className={`mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 ${className}`}>
      <span className="h-3.5 w-1 rounded-full bg-[#4FAEB2]" />
      {children}
    </h3>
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

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

/** Combobox pequeño con buscador inteligente para elegir la cuenta contable. */
function CuentaCombobox({
  cuentas, value, onChange,
}: {
  cuentas: CuentaContableOpcion[];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const selected = cuentas.find((c) => c.id === value) ?? null;

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const filtered = useMemo(() => {
    const s = norm(q.trim());
    const base = s
      ? cuentas.filter((c) => c.cuenta.toLowerCase().includes(s) || norm(c.denominacion).includes(s))
      : cuentas;
    return base.slice(0, 40);
  }, [cuentas, q]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`${INPUT} flex cursor-pointer items-center justify-between gap-2 text-left ${open ? "border-[#4FAEB2] ring-2 ring-[#4FAEB2]/25" : ""}`}
      >
        <span className={`truncate ${selected ? "text-slate-700" : "text-slate-400"}`}>
          {selected ? `${selected.cuenta} — ${selected.denominacion}` : "(Cuenta contable)"}
        </span>
        <svg className={`h-4 w-4 shrink-0 text-[#3F8E91] transition ${open ? "rotate-180" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="absolute z-20 mt-1.5 w-full overflow-hidden rounded-xl border border-[#4FAEB2]/30 bg-white shadow-xl ring-1 ring-black/5">
          <div className="relative border-b border-slate-100">
            <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar por código o denominación…"
              className="w-full py-2.5 pl-9 pr-3 text-sm outline-none placeholder:text-slate-400"
            />
          </div>
          <ul className="max-h-56 overflow-y-auto py-1">
            {selected && (
              <li>
                <button type="button" onClick={() => { onChange(null); setOpen(false); setQ(""); }}
                  className="block w-full px-3 py-1.5 text-left text-xs text-slate-400 transition hover:bg-slate-50">
                  (Quitar cuenta)
                </button>
              </li>
            )}
            {filtered.length === 0 ? (
              <li className="px-3 py-3 text-center text-xs text-slate-400">Sin resultados</li>
            ) : filtered.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => { onChange(c.id); setOpen(false); setQ(""); }}
                  className={`block w-full px-3 py-2 text-left text-xs transition hover:bg-[#4FAEB2]/10 ${c.id === value ? "bg-[#4FAEB2]/10 font-semibold text-[#2f6f72]" : "text-slate-600"}`}
                >
                  <span className="font-mono text-slate-500">{c.cuenta}</span> — {c.denominacion}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
