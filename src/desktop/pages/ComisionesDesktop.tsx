"use client";

import { ChevronDown, ChevronsUpDown, ChevronUp, RefreshCw, Search, X } from "lucide-react";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import type { NeuraMarketComisionesPayload } from "@/app/api/comisiones/neura-market/route";
import { leerRespuestaApi } from "@/lib/api/leer-respuesta";
import { RegistrarPagoModal, type RegistrarPagoFacturaRef } from "@/components/pagos/RegistrarPagoModal";

const BASE_LABEL: Record<string, string> = {
  pago_registrado: "Cobros registrados",
  factura_emitida: "Facturas emitidas",
  factura_pagada: "Facturas cobradas",
};

const MOVIMIENTO_LABEL: Record<string, string> = {
  pago: "Cobro registrado",
  factura_emitida: "Factura emitida",
  factura_pagada: "Factura cobrada",
};

type Linea = {
  tipo: string;
  cliente_label: string;
  factura_id: string | null;
  numero_factura?: string | null;
  pago_id: string | null;
  fecha: string | null;
  monto_base: number;
  comision_estimada_linea: number;
  cobrado_periodo: number;
  saldo_pendiente: number;
  pendiente_por_comisionar: number;
  comisiona?: boolean;
  origen?: "auto" | "factura" | "override_incluir" | "override_excluir";
  override_motivo?: string | null;
  override_por?: string | null;
  override_at?: string | null;
  cliente_alta?: string | null;
  factura_monto_total?: number | null;
  tipo_proyecto?: string | null;
  monto_suscripcion?: number | null;
};

type VendedorRow = {
  vendedor_usuario_id: string;
  vendedor_nombre: string;
  salario_base?: number;
  /** Comisión del Neura Market (3% productos) del mes. Se suma a la comisión estimada. */
  market_total?: number;
  cantidad_movimientos: number;
  revenue_base: number;
  revenue_cobrado_total?: number;
  cobrado_periodo_total: number;
  saldo_pendiente_total: number;
  /** Total comisionable pendiente de cobro (balance-driven, = suma de la lista "A cobrar"). */
  a_cobrar_total?: number;
  /** Recurrencia NUEVA del mes del asesor (SaaS/Mixto nuevos). Métrica aparte: NO suma al revenue. */
  recurrencia_mes?: number;
  /** Detalle (clientes nuevos SaaS/Mixto) que componen la recurrencia del mes. */
  recurrencia_items?: RecurrenciaItem[];
  pendiente_por_comisionar_total: number;
  lineas_excluidas?: number;
  lineas_incluidas_manual?: number;
  escala_aplicada: string;
  porcentaje_tramo: number;
  premio_fijo_tramo: number;
  escala_actual_desde: number | null;
  escala_actual_hasta: number | null;
  escala_actual_porcentaje: number | null;
  escala_actual_premio_fijo: number | null;
  siguiente_escala_desde: number | null;
  siguiente_escala_porcentaje: number | null;
  falta_para_siguiente_escala: number | null;
  progreso_hacia_siguiente_pct: number | null;
  max_escala_alcanzada: boolean;
  comision_variable?: number;
  premio_fijo_aplicado?: number;
  comision_estimada: number;
  // Matriz 2D (no-null solo cuando el modo activo es "matriz").
  recurrencia_base?: number | null;
  matriz_porcentaje?: number | null;
  matriz_aplica?: boolean | null;
  matriz_revenue_tramo?: number | null;
  matriz_recurrencia_tramo?: number | null;
  lineas: Linea[];
};

type PreviewMeta = {
  preview?: boolean;
  periodo?: string;
  timezone?: string;
  modo_periodo?: string;
  fecha_inicio_local?: string;
  fecha_fin_local?: string;
  periodo_mes?: string;
  politica_nombre?: string;
  base_calculo?: string;
  sin_escalas?: boolean;
  /** "matriz" = comisión por la matriz 2D; "escalas" = modelo anterior. */
  modo_calculo?: "matriz" | "escalas";
  matriz_revenue_min?: number | null;
  matriz_recurrencia_min?: number | null;
  alcance?: string;
  viewer_role?: string | null;
  viewer_scope?: "admin" | "vendedor";
  viewer_usuario_id?: string;
  is_vendedor_view?: boolean;
  vendedor_detectado_por?: string;
  vendedor_clientes_asignados?: number;
  supervisor_equipos_pendiente?: boolean;
  alerta_neto_sin_nc?: string | null;
  documentacion_base?: Record<string, string>;
};

type PreviewKpis = {
  revenue_base_total: number;
  revenue_comisionable_total?: number;
  revenue_cobrado_total?: number;
  comision_variable_total?: number;
  premio_fijo_total?: number;
  comision_estimada_total: number;
  cobrado_periodo_total: number;
  saldo_pendiente_total: number;
  pendiente_por_comisionar_total: number;
  a_cobrar_total?: number;
  vendedores_con_comision: number;
  lineas_excluidas?: number;
  lineas_incluidas_manual?: number;
  fuentes_sin_vendedor: number;
  alertas_sin_vendedor_pagos: number;
  alertas_sin_vendedor_facturas: number;
};

type ACobrarProyecto = {
  estado_nombre: string;
  estado_color: string;
  pm_nombre: string | null;
  tiempo_en_estado_ms: number | null;
  tipo_nombre?: string | null;
};
type ACobrarFactura = {
  cliente_id: string | null;
  cliente_label: string;
  factura_id: string;
  numero_factura: string | null;
  fecha: string | null;
  monto_total: number;
  saldo_pendiente: number;
  moneda: "GS" | "USD";
  vendedor_usuario_id: string;
  /** Proyecto asociado a la factura (estado, PM, tiempo en estado). null si no tiene. */
  proyecto?: ACobrarProyecto | null;
  monto_suscripcion?: number | null;
};

type ACobrarVendedor = {
  vendedor_usuario_id: string;
  vendedor_nombre: string;
  cantidad_facturas: number;
  total_a_cobrar: number;
  facturas: ACobrarFactura[];
};

type PreviewPayload = {
  estado: string;
  mensaje?: string;
  meta: PreviewMeta | null;
  kpis: PreviewKpis | null;
  por_vendedor: VendedorRow[];
  a_cobrar_por_vendedor?: ACobrarVendedor[];
};

// ── Helpers ──────────────────────────────────────────────────────────────────

function fmtMoney(n: number): string {
  return new Intl.NumberFormat("es-PY", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);
}

function fmtPct(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${new Intl.NumberFormat("es-PY", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n)}%`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const ymd = iso.slice(0, 10);
  const [y, m, d] = ymd.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

/** Tiempo en el estado, igual que el tablero de Proyectos (reloj laboral). */

function currentMonthInputValue(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}


// ── CLIENTES DEL MES (cuadro único): una fila por cliente con todas las columnas ─────────────
// Merge por NOMBRE de cliente de las 4 fuentes: movimientos (revenue+comisión), A cobrar
// (pendiente), recurrencia (cuota) y Neura Market (3%). El cálculo no cambia: solo presentación.
type ConsCliente = {
  key: string;
  cliente: string;
  tipo: string | null; // saas | mixto
  estado: { nombre: string; color: string } | null;
  revenue: number;
  comision: number;
  pendiente: number;
  recurrencia: number;
  market: number;
  lineas: Linea[]; // movimientos (detalle + excluir)
  cobrables: ACobrarFactura[]; // facturas con saldo (detalle + cobrar)
  recItems: RecurrenciaItem[]; // suscripciones nuevas (detalle)
};

function mergeClientesDelMes(
  lineas: Linea[],
  cobrar: ACobrarFactura[],
  recItems: RecurrenciaItem[],
  marketPorCliente: Map<string, number>
): ConsCliente[] {
  const m = new Map<string, ConsCliente>();
  const g = (nombre: string): ConsCliente => {
    const key = (nombre || "—").trim().toLowerCase();
    let r = m.get(key);
    if (!r) {
      r = { key, cliente: nombre || "—", tipo: null, estado: null, revenue: 0, comision: 0, pendiente: 0, recurrencia: 0, market: 0, lineas: [], cobrables: [], recItems: [] };
      m.set(key, r);
    }
    return r;
  };
  for (const ln of lineas) {
    const r = g(ln.cliente_label);
    r.lineas.push(ln);
    if (ln.comisiona !== false) r.revenue += Number(ln.monto_base) || 0;
    r.comision += Number(ln.comision_estimada_linea) || 0;
  }
  for (const f of cobrar) {
    const r = g(f.cliente_label);
    r.cobrables.push(f);
    r.pendiente += Number(f.saldo_pendiente) || 0;
    if (!r.estado && f.proyecto) r.estado = { nombre: f.proyecto.estado_nombre, color: f.proyecto.estado_color };
  }
  for (const it of recItems) {
    const r = g(it.cliente);
    r.recItems.push(it);
    r.recurrencia += Number(it.monto) || 0;
    if (!r.tipo) r.tipo = it.tipo_cliente || null;
    if (!r.estado && it.proyecto) r.estado = { nombre: it.proyecto.estado_nombre, color: it.proyecto.estado_color };
  }
  for (const [nombre, com] of marketPorCliente) {
    const r = g(nombre);
    r.market += Number(com) || 0;
  }
  // Solo clientes con ALGÚN dato: sin revenue/pendiente/recurrencia/market/comisión no se muestran
  // (p. ej. movimientos no comisionables como cuotas de suscripción, que llegan con monto 0).
  return [...m.values()]
    .filter((r) => r.revenue !== 0 || r.pendiente !== 0 || r.recurrencia !== 0 || r.market !== 0 || r.comision !== 0)
    .sort(
      (a, b) => b.comision - a.comision || b.revenue - a.revenue || b.pendiente - a.pendiente || a.cliente.localeCompare(b.cliente)
    );
}

/** Map cliente→comisión del Market (Fastrax 3%) para un vendedor; vacío si no hay. */
function marketClientesDe(market: NeuraMarketComisionesPayload | null, vendedorId: string): Map<string, number> {
  const out = new Map<string, number>();
  if (!market) return out;
  const v = market.por_vendedor.find((x) => x.vendedor_id === vendedorId);
  if (!v) return out;
  for (const vt of v.ventas) {
    const cli = (vt.cliente ?? "").trim();
    if (!cli) continue;
    out.set(cli, (out.get(cli) ?? 0) + (Number(vt.comision) || 0));
  }
  return out;
}

/** Comisión total del Market (3% productos) de un vendedor en el mes; 0 si no hay. */
function marketTotalDe(market: NeuraMarketComisionesPayload | null | undefined, vendedorId: string): number {
  if (!market) return 0;
  const v = market.por_vendedor.find((x) => x.vendedor_id === vendedorId);
  return v ? Number(v.comision) || 0 : 0;
}

const TIPO_CONS_LABEL: Record<string, string> = { saas: "SaaS", mixto: "Mixto" };

function EstadoChip({ estado }: { estado: { nombre: string; color: string } | null }) {
  if (!estado) return <span className="text-[11px] text-slate-300">—</span>;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium"
      style={{ backgroundColor: `${estado.color}18`, color: estado.color }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: estado.color }} />
      {estado.nombre}
    </span>
  );
}

function ConsMonto({ value, cls }: { value: number; cls: string }) {
  if (!value) return <span className="text-slate-300">—</span>;
  return <span className={cls}>₲ {fmtMoney(value)}</span>;
}

/** Detalle expandible de un cliente: movimientos (Excluir) + por cobrar (Cobrar) + recurrencia. */
function ConsDetalle({ c, onCobrar, overrideCtx }: { c: ConsCliente; onCobrar?: (f: ACobrarFactura) => void; overrideCtx?: OverrideCtx }) {
  return (
    <div className="space-y-3 bg-slate-50/60 px-4 py-3 sm:px-6">
      {c.lineas.length > 0 && (
        <div>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Movimientos que comisionan</p>
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {c.lineas.map((ln, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                <span className="min-w-[110px] font-semibold text-slate-700">{ln.numero_factura || MOVIMIENTO_LABEL[ln.tipo] || "—"}</span>
                <span className="flex-1 text-slate-400">{formatDate(ln.fecha)}{ln.tipo_proyecto ? ` · ${ln.tipo_proyecto}` : ""}</span>
                <span className="tabular-nums text-slate-600">₲ {fmtMoney(ln.monto_base)}</span>
                <span className="w-24 text-right font-semibold tabular-nums text-[#3F8E91]">₲ {fmtMoney(ln.comision_estimada_linea)}</span>
                {overrideCtx ? <OverrideActions ln={ln} ctx={overrideCtx} /> : null}
              </div>
            ))}
          </div>
        </div>
      )}
      {c.cobrables.length > 0 && (
        <div>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Por cobrar</p>
          <div className="divide-y divide-slate-100 rounded-lg border border-amber-200/70 bg-white">
            {c.cobrables.map((f) => (
              <div key={f.factura_id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                <span className="min-w-[110px] font-semibold text-slate-700">{f.numero_factura || "s/n"}</span>
                <span className="flex-1 text-slate-400">{formatDate(f.fecha)}{f.proyecto?.tipo_nombre ? ` · ${f.proyecto.tipo_nombre}` : ""}</span>
                <span className="tabular-nums text-slate-500">Total ₲ {fmtMoney(f.monto_total)}</span>
                <span className="w-24 text-right font-bold tabular-nums text-amber-700">₲ {fmtMoney(f.saldo_pendiente)}</span>
                {onCobrar ? (
                  <button type="button" onClick={() => onCobrar(f)} className="rounded-lg bg-[#4FAEB2] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[#3F8E91]">
                    Cobrar
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      )}
      {c.recItems.length > 0 && (
        <div>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">Recurrencia nueva (informativo, no paga comisión)</p>
          <div className="divide-y divide-slate-100 rounded-lg border border-violet-200/70 bg-white">
            {c.recItems.map((it) => (
              <div key={it.suscripcion_id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                <span className="min-w-[110px] font-semibold text-slate-700">{it.plan || "Suscripción"}</span>
                <span className="flex-1 text-slate-400">arranca {formatDate(it.fecha)} · {TIPO_CONS_LABEL[it.tipo_cliente] ?? it.tipo_cliente}</span>
                <span className="w-24 text-right font-semibold tabular-nums text-violet-700">₲ {fmtMoney(it.monto)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

type SortKey = "cliente" | "estado" | "revenue" | "pendiente" | "recurrencia" | "market" | "comision";

/** Encabezado de columna ordenable (triangulito que alterna asc/desc). */
function SortableTh({
  k,
  label,
  align = "right",
  color = "",
  sort,
  onSort,
}: {
  k: SortKey;
  label: string;
  align?: "left" | "right";
  color?: string;
  sort: { key: SortKey; dir: "asc" | "desc" };
  onSort: (k: SortKey) => void;
}) {
  const active = sort.key === k;
  const base =
    align === "right"
      ? "border-l border-slate-100 px-3 py-2.5 text-right"
      : "px-3 py-2.5 text-left";
  return (
    <th className={`${base} ${color}`}>
      <button
        type="button"
        onClick={() => onSort(k)}
        className={`group inline-flex w-full cursor-pointer items-center gap-1 ${align === "right" ? "justify-end" : "justify-start"} hover:text-slate-600`}
        title="Ordenar"
      >
        <span>{label}</span>
        {active ? (
          sort.dir === "asc" ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
        ) : (
          <ChevronsUpDown className="h-3 w-3 opacity-30 group-hover:opacity-60" />
        )}
      </button>
    </th>
  );
}

function ClientesDelMes({
  lineas,
  cobrar,
  recItems,
  marketPorCliente,
  onCobrar,
  overrideCtx,
}: {
  lineas: Linea[];
  cobrar: ACobrarFactura[];
  recItems: RecurrenciaItem[];
  marketPorCliente: Map<string, number>;
  onCobrar?: (f: ACobrarFactura) => void;
  overrideCtx?: OverrideCtx;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "comision", dir: "desc" });
  const onSort = (key: SortKey) =>
    setSort((s) =>
      s.key === key
        ? { key, dir: s.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "cliente" || key === "estado" ? "asc" : "desc" }
    );
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const toggle = (k: string) =>
    setAbiertos((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k); else n.add(k);
      return n;
    });

  const rows = useMemo(
    () => mergeClientesDelMes(lineas, cobrar, recItems, marketPorCliente),
    [lineas, cobrar, recItems, marketPorCliente]
  );
  const filtradas = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter(
      (r) =>
        r.cliente.toLowerCase().includes(needle) ||
        r.lineas.some((l) => (l.numero_factura ?? "").toLowerCase().includes(needle)) ||
        r.cobrables.some((f) => (f.numero_factura ?? "").toLowerCase().includes(needle))
    );
  }, [rows, q]);
  const ordenadas = useMemo(() => {
    const arr = [...filtradas];
    const mul = sort.dir === "asc" ? 1 : -1;
    arr.sort((a, b) => {
      if (sort.key === "cliente") return mul * a.cliente.localeCompare(b.cliente, "es");
      if (sort.key === "estado") return mul * (a.estado?.nombre ?? "").localeCompare(b.estado?.nombre ?? "", "es");
      const av = Number(a[sort.key] ?? 0);
      const bv = Number(b[sort.key] ?? 0);
      return mul * (av - bv) || a.cliente.localeCompare(b.cliente, "es");
    });
    return arr;
  }, [filtradas, sort]);
  const tot = useMemo(
    () =>
      filtradas.reduce(
        (a, r) => ({
          revenue: a.revenue + r.revenue,
          pendiente: a.pendiente + r.pendiente,
          recurrencia: a.recurrencia + r.recurrencia,
          market: a.market + r.market,
          comision: a.comision + r.comision,
        }),
        { revenue: 0, pendiente: 0, recurrencia: 0, market: 0, comision: 0 }
      ),
    [filtradas]
  );

  const tdNum = "border-l border-slate-100 px-3 py-2.5 text-right";

  return (
    <section className="rounded-2xl border border-[#4FAEB2]/45 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="block h-5 w-1 rounded-full bg-[#4FAEB2]" />
          <h3 className="text-[13px] font-semibold text-slate-700">Clientes del mes <span className="text-slate-400">· {filtradas.length}</span></h3>
        </div>
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar cliente o comprobante…" className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-[#4FAEB2]/60" />
        </div>
      </div>

      {/* DESKTOP: tabla */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[920px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-semibold uppercase tracking-[0.05em] text-slate-400">
              <SortableTh k="cliente" label="Cliente" align="left" sort={sort} onSort={onSort} />
              <SortableTh k="estado" label="Estado" align="left" sort={sort} onSort={onSort} />
              <SortableTh k="revenue" label="Revenue" color="text-[#3F8E91]" sort={sort} onSort={onSort} />
              <SortableTh k="pendiente" label="Pendiente a cobrar" color="text-amber-600" sort={sort} onSort={onSort} />
              <SortableTh k="recurrencia" label="Recurrencia" color="text-violet-600" sort={sort} onSort={onSort} />
              <SortableTh k="market" label="Market 3%" color="text-emerald-600" sort={sort} onSort={onSort} />
              <SortableTh k="comision" label="Comisión" color="text-[#3F8E91]" sort={sort} onSort={onSort} />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {ordenadas.map((c) => (
              <Fragment key={c.key}>
                <tr className="cursor-pointer hover:bg-slate-50/70" onClick={() => toggle(c.key)}>
                  <td className="px-3 py-2.5">
                    <span className="flex items-center gap-2">
                      <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${abiertos.has(c.key) ? "rotate-180 text-[#4FAEB2]" : ""}`} />
                      <span className="max-w-[220px] truncate font-medium text-slate-800" title={c.cliente}>{c.cliente}</span>
                      {c.tipo ? <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[9px] font-bold uppercase text-emerald-600">{TIPO_CONS_LABEL[c.tipo] ?? c.tipo}</span> : null}
                    </span>
                  </td>
                  <td className="px-3 py-2.5"><EstadoChip estado={c.estado} /></td>
                  <td className={tdNum}><ConsMonto value={c.revenue} cls="font-semibold tabular-nums text-slate-800" /></td>
                  <td className={tdNum}>
                    {c.pendiente ? (
                      <span className="inline-flex flex-row-reverse items-center gap-2">
                        <span className="font-bold tabular-nums text-amber-700">₲ {fmtMoney(c.pendiente)}</span>
                        {onCobrar && c.cobrables.length === 1 ? (
                          <button type="button" onClick={(e) => { e.stopPropagation(); onCobrar(c.cobrables[0]); }} className="shrink-0 rounded-md bg-[#4FAEB2] px-2 py-0.5 text-[10px] font-bold text-white hover:bg-[#3F8E91]">Cobrar</button>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-slate-300">—</span>
                    )}
                  </td>
                  <td className={tdNum}><ConsMonto value={c.recurrencia} cls="font-semibold tabular-nums text-violet-700" /></td>
                  <td className={tdNum}><ConsMonto value={c.market} cls="font-semibold tabular-nums text-emerald-700" /></td>
                  <td className={tdNum}><ConsMonto value={c.comision} cls="font-bold tabular-nums text-[#3F8E91]" /></td>
                </tr>
                {abiertos.has(c.key) ? (
                  <tr>
                    <td colSpan={7} className="p-0"><ConsDetalle c={c} onCobrar={onCobrar} overrideCtx={overrideCtx} /></td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
            {filtradas.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-sm text-slate-400">Sin clientes en el período.</td></tr>
            ) : null}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50/70 text-xs font-bold text-slate-600">
              <td className="px-3 py-3" colSpan={2}>{filtradas.length} cliente{filtradas.length === 1 ? "" : "s"} del mes</td>
              <td className={`${tdNum} text-[15px] tabular-nums text-[#3F8E91]`}>₲ {fmtMoney(tot.revenue)}</td>
              <td className={`${tdNum} text-[15px] tabular-nums text-amber-700`}>₲ {fmtMoney(tot.pendiente)}</td>
              <td className={`${tdNum} text-[15px] tabular-nums text-violet-700`}>₲ {fmtMoney(tot.recurrencia)}</td>
              <td className={`${tdNum} text-[15px] tabular-nums text-emerald-700`}>₲ {fmtMoney(tot.market)}</td>
              <td className={`${tdNum} text-[15px] tabular-nums text-[#3F8E91]`}>₲ {fmtMoney(tot.comision)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* MOBILE: tarjeta por cliente */}
      <div className="divide-y divide-slate-100 md:hidden">
        {ordenadas.map((c) => (
          <div key={c.key} className="px-4 py-3">
            <button type="button" onClick={() => toggle(c.key)} className="flex w-full items-center justify-between gap-2 text-left">
              <span className="flex min-w-0 items-center gap-2">
                <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${abiertos.has(c.key) ? "rotate-180 text-[#4FAEB2]" : ""}`} />
                <span className="truncate font-semibold text-slate-800">{c.cliente}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-[9px] font-semibold uppercase text-slate-400">Comisión</span>
                <span className="font-bold tabular-nums text-[#3F8E91]">{c.comision ? `₲ ${fmtMoney(c.comision)}` : "—"}</span>
              </span>
            </button>
            <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
              <div className="flex justify-between"><span className="text-slate-400">Revenue</span><ConsMonto value={c.revenue} cls="font-semibold tabular-nums text-slate-700" /></div>
              <div className="flex justify-between"><span className="text-slate-400">Pendiente</span><ConsMonto value={c.pendiente} cls="font-semibold tabular-nums text-amber-700" /></div>
              <div className="flex justify-between"><span className="text-slate-400">Recurrencia</span><ConsMonto value={c.recurrencia} cls="font-semibold tabular-nums text-violet-700" /></div>
              <div className="flex justify-between"><span className="text-slate-400">Market 3%</span><ConsMonto value={c.market} cls="font-semibold tabular-nums text-emerald-700" /></div>
            </div>
            {abiertos.has(c.key) ? <div className="mt-2 -mx-4"><ConsDetalle c={c} onCobrar={onCobrar} overrideCtx={overrideCtx} /></div> : null}
          </div>
        ))}
        {filtradas.length === 0 ? <div className="px-4 py-8 text-center text-sm text-slate-400">Sin clientes en el período.</div> : null}
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 bg-slate-50/70 px-4 py-3 text-xs font-bold text-slate-600">
          <div className="flex justify-between"><span>Revenue</span><span className="tabular-nums text-[#3F8E91]">₲ {fmtMoney(tot.revenue)}</span></div>
          <div className="flex justify-between"><span>Pendiente</span><span className="tabular-nums text-amber-700">₲ {fmtMoney(tot.pendiente)}</span></div>
          <div className="flex justify-between"><span>Recurrencia</span><span className="tabular-nums text-violet-700">₲ {fmtMoney(tot.recurrencia)}</span></div>
          <div className="flex justify-between"><span>Comisión</span><span className="tabular-nums text-[#3F8E91]">₲ {fmtMoney(tot.comision)}</span></div>
        </div>
      </div>
    </section>
  );
}

function escalaActualLabel(r: VendedorRow): string {
  if (r.escala_actual_porcentaje == null) {
    return r.siguiente_escala_desde == null ? "Sin escalas configuradas" : "Sin escala alcanzada todavía";
  }
  const premio = r.escala_actual_premio_fijo ?? r.premio_fijo_tramo ?? 0;
  const premioTxt = premio > 0 ? ` + ₲ ${fmtMoney(premio)} fijo` : "";
  return `Escala actual: ${fmtPct(r.escala_actual_porcentaje)}${premioTxt}`;
}

function siguienteEscalaLabel(r: VendedorRow): string {
  if (r.escala_actual_porcentaje == null && r.siguiente_escala_desde == null)
    return "Configurá escalas para medir el progreso.";
  if (r.max_escala_alcanzada) return "Máxima escala alcanzada";
  if (r.siguiente_escala_desde == null) return "Sin siguiente escala";
  return `Siguiente escala: ${fmtPct(r.siguiente_escala_porcentaje)} desde ${fmtMoney(r.siguiente_escala_desde)}`;
}

function faltaEscalaLabel(r: VendedorRow): string {
  if (r.max_escala_alcanzada) return "Ya estás en el tramo más alto.";
  if (r.falta_para_siguiente_escala == null) return "Sin escala siguiente configurada.";
  if (r.falta_para_siguiente_escala <= 0) return "Ya alcanzaste la siguiente escala.";
  return `Te faltan ₲ ${fmtMoney(r.falta_para_siguiente_escala)} para llegar a la siguiente escala.`;
}

function mensajeFuentesSinVendedor(k: PreviewKpis): string {
  const total = k.fuentes_sin_vendedor;
  return `Hay ${total} ${total === 1 ? "movimiento" : "movimientos"} de clientes sin vendedor asignado. Asigná un vendedor responsable en la ficha del cliente para incluirlos en el cálculo.`;
}

// ── Avatar de iniciales (estable por hash) ──────────────────────────────────

const AVATAR_TONES = [
  "bg-[#4FAEB2]/12 text-[#3F8E91] border-[#4FAEB2]/30",
  "bg-violet-50 text-violet-700 border-violet-200",
  "bg-amber-50 text-amber-700 border-amber-200",
  "bg-emerald-50 text-emerald-700 border-emerald-200",
  "bg-rose-50 text-rose-700 border-rose-200",
  "bg-sky-50 text-sky-700 border-sky-200",
  "bg-indigo-50 text-indigo-700 border-indigo-200",
];

function avatarToneFor(label: string): string {
  let hash = 0;
  for (let i = 0; i < label.length; i++) hash = (hash * 31 + label.charCodeAt(i)) | 0;
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}
function avatarInitial(label: string): string {
  const cleaned = label.replace(/^[^A-Za-z0-9]+/, "");
  const m = cleaned.match(/[A-Za-z0-9]/);
  return (m?.[0] ?? "?").toUpperCase();
}

// ── KPI premium (reemplaza ConfigMetricCard slate) ───────────────────────────

function Kpi({
  label,
  value,
  sub,
  accent = "neutral",
  onClick,
}: {
  label: string;
  value: string | number;
  sub?: string;
  accent?: "neutral" | "featured" | "warning" | "success";
  onClick?: () => void;
}) {
  const baseWrap =
    accent === "featured"
      ? "relative overflow-hidden rounded-2xl border border-[#4FAEB2]/55 bg-gradient-to-br from-white via-white to-[#4FAEB2]/8 p-4 shadow-[0_4px_18px_rgba(79,174,178,0.08)]"
      : "rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]";
  const wrapCls = onClick
    ? `${baseWrap} cursor-pointer text-left transition-shadow hover:shadow-md hover:border-[#4FAEB2]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4FAEB2]/60`
    : baseWrap;
  const valueCls =
    accent === "featured"
      ? "text-[#3F8E91]"
      : accent === "warning"
        ? "text-amber-700"
        : accent === "success"
          ? "text-emerald-700"
          : "text-slate-900";
  const content = (
    <>
      {accent === "featured" ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#4FAEB2] via-[#4FAEB2]/70 to-[#4FAEB2]/30"
        />
      ) : null}
      <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</p>
      <p className={`mt-1.5 text-xl font-semibold tabular-nums tracking-tight sm:text-2xl ${valueCls}`}>
        {value}
      </p>
      {sub ? <p className="mt-1 text-[11px] text-slate-500">{sub}</p> : null}
      {onClick ? (
        <p className="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#3F8E91]">
          Ver detalle →
        </p>
      ) : null}
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${wrapCls} block w-full`}>
        {content}
      </button>
    );
  }
  return <div className={wrapCls}>{content}</div>;
}

// ── ScaleProgress (paleta turquesa) ──────────────────────────────────────────

function ScaleProgress({ row, compact = false }: { row: VendedorRow; compact?: boolean }) {
  const progress = row.max_escala_alcanzada ? 100 : row.progreso_hacia_siguiente_pct ?? 0;

  if (row.escala_actual_porcentaje == null && row.siguiente_escala_desde == null) {
    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-600">
        Sin escalas configuradas para esta política.
      </div>
    );
  }

  return (
    <div className={compact ? "space-y-2" : "rounded-xl border border-[#4FAEB2]/25 bg-[#4FAEB2]/[0.04] p-4"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-slate-900">{escalaActualLabel(row)}</p>
          <p className="text-xs text-slate-500">{siguienteEscalaLabel(row)}</p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
            row.max_escala_alcanzada
              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
              : "border-[#4FAEB2]/30 bg-[#4FAEB2]/10 text-[#3F8E91]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 rounded-full ${
              row.max_escala_alcanzada ? "bg-emerald-500" : "bg-[#4FAEB2]"
            }`}
          />
          {row.max_escala_alcanzada ? "Máxima escala" : `${progress}%`}
        </span>
      </div>
      <div className="h-2 rounded-full bg-white ring-1 ring-slate-200">
        <div
          className="h-2 rounded-full bg-gradient-to-r from-[#4FAEB2] to-[#3F8E91] transition-all"
          style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
        />
      </div>
      <p className="text-xs text-slate-600">{faltaEscalaLabel(row)}</p>
    </div>
  );
}

function MiniScaleSummary({ row }: { row: VendedorRow }) {
  const progress = row.max_escala_alcanzada ? 100 : row.progreso_hacia_siguiente_pct ?? 0;
  return (
    <div className="min-w-[200px] text-left sm:text-right">
      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
        Progreso de escala
      </p>
      <p className="mt-0.5 text-xs font-medium text-slate-700">
        {row.max_escala_alcanzada ? "Máxima escala alcanzada" : faltaEscalaLabel(row)}
      </p>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-1.5 rounded-full bg-gradient-to-r from-[#4FAEB2] to-[#3F8E91]"
          style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
        />
      </div>
    </div>
  );
}

// ── Matriz 2D: resumen cuando el modelo activo es la matriz ───────────────────
/** Modo matriz por fila: el preview deja matriz_porcentaje no-null solo en ese modo. */
function esModoMatriz(row: VendedorRow): boolean {
  return row.matriz_porcentaje != null;
}

function MatrizMiniResumen({ row }: { row: VendedorRow }) {
  const aplica = row.matriz_aplica !== false;
  const pct = row.matriz_porcentaje ?? 0;
  return (
    <div className="min-w-[200px] text-left sm:text-right">
      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">Matriz</p>
      <p className="mt-0.5 text-xs font-medium text-slate-700">
        {aplica ? `${fmtPct(pct)} · Rec ₲ ${fmtMoney(row.recurrencia_base ?? 0)}` : "No alcanza el mínimo"}
      </p>
    </div>
  );
}

function TotalsStrip({ row }: { row: VendedorRow }) {
  const premio = row.premio_fijo_aplicado ?? 0;
  const market = row.market_total ?? 0;
  // Comisión estimada = SaaS/servicios (preview) + 3% de productos (Neura Market).
  const comisionTotal = row.comision_estimada + market;
  const variable = (row.comision_variable ?? row.comision_estimada) + market;
  const salarioBase = row.salario_base ?? 0;
  const comisionMasSalario = comisionTotal + salarioBase;
  const comisionSub =
    premio > 0 && market > 0
      ? `Variable ₲ ${fmtMoney(variable)} + Premio fijo ₲ ${fmtMoney(premio)} (incluye Market ₲ ${fmtMoney(market)})`
      : premio > 0
        ? `Variable ₲ ${fmtMoney(variable)} + Premio fijo ₲ ${fmtMoney(premio)}`
        : market > 0
          ? `SaaS ₲ ${fmtMoney(row.comision_estimada)} + Market ₲ ${fmtMoney(market)}`
          : undefined;
  return (
    <div className="grid gap-2 grid-cols-2 lg:grid-cols-5">
      <Kpi label="Base comisionable" value={`₲ ${fmtMoney(row.revenue_base)}`} />
      <Kpi label="Pendiente de cobro" value={`₲ ${fmtMoney(row.a_cobrar_total ?? 0)}`} accent="warning" />
      <Kpi
        label="Recurrencia lograda"
        value={`₲ ${fmtMoney(row.recurrencia_mes ?? 0)}`}
        sub="SaaS/Mixto nuevos del mes · no suma al revenue"
      />
      <Kpi
        label="Comisión estimada"
        value={`₲ ${fmtMoney(comisionTotal)}`}
        accent="featured"
        sub={comisionSub}
      />
      <Kpi
        label="Comisión + salario base"
        value={`₲ ${fmtMoney(comisionMasSalario)}`}
        accent="success"
        sub={
          salarioBase > 0
            ? `Salario ₲ ${fmtMoney(salarioBase)} + comisión ₲ ${fmtMoney(comisionTotal)}`
            : "Sin salario base cargado"
        }
      />
    </div>
  );
}

export type OverrideCtx = {
  canOverride: boolean;
  busyPagoId: string | null;
  onOpen: (ln: Linea) => void;
  onClear: (pagoId: string) => void;
};

function OverrideActions({ ln, ctx }: { ln: Linea; ctx?: OverrideCtx }) {
  if (!ctx?.canOverride || ln.tipo !== "pago" || !ln.pago_id) return <span className="text-slate-300">—</span>;
  const busy = ctx.busyPagoId === ln.pago_id;
  const esOverride = ln.origen === "override_incluir" || ln.origen === "override_excluir";
  return (
    <div className="flex items-center justify-end gap-1.5">
      {esOverride ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => ctx.onClear(ln.pago_id as string)}
          className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 transition-colors hover:border-slate-300 disabled:opacity-50"
        >
          Quitar override
        </button>
      ) : null}
      <button
        type="button"
        disabled={busy}
        onClick={() => ctx.onOpen(ln)}
        className={`rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors disabled:opacity-50 ${
          ln.comisiona !== false
            ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
            : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
        }`}
      >
        {ln.comisiona !== false ? "Excluir" : "Incluir"}
      </button>
    </div>
  );
}

function OverrideModal({
  target,
  busy,
  onCancel,
  onConfirm,
}: {
  target: { ln: Linea; decision: "incluir" | "excluir" } | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (motivo: string) => void;
}) {
  const [motivo, setMotivo] = useState("");
  if (!target) return null;
  const accion = target.decision === "excluir" ? "Excluir de comisión" : "Incluir en comisión";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
        <h3 className="text-base font-semibold text-slate-900">{accion}</h3>
        <p className="mt-1 text-xs text-slate-500">
          {target.ln.cliente_label} · {target.ln.numero_factura ?? "—"} · ₲ {fmtMoney(target.ln.monto_base)}
        </p>
        <label className="mt-4 block">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Motivo (obligatorio)
          </span>
          <textarea
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            rows={3}
            placeholder="Ej.: cliente recurrente, no es venta nueva de implementación"
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/20"
          />
        </label>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onConfirm(motivo.trim())}
            disabled={busy || motivo.trim().length === 0}
            className="rounded-xl bg-[#3F8E91] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#357a7d] disabled:opacity-50"
          >
            {busy ? "Guardando…" : "Confirmar"}
          </button>
        </div>
      </div>
    </div>
  );
}

function motivoExclusionLabel(ln: Linea): string {
  if (ln.origen === "override_excluir") {
    return ln.override_motivo?.trim() ? ln.override_motivo : "Excluido manualmente";
  }
  if (ln.origen === "factura") return "Factura marcada no comisionable";
  return "No es venta nueva (cliente recurrente / suscripción)";
}

function motivoExclusionTag(ln: Linea): { label: string; tone: "manual" | "factura" | "auto" } {
  if (ln.origen === "override_excluir") return { label: "Manual", tone: "manual" };
  if (ln.origen === "factura") return { label: "Factura", tone: "factura" };
  return { label: "Auto", tone: "auto" };
}

type ExcluidaConVendedor = Linea & { _vendedorNombre: string; _vendedorId: string };

function LineasExcluidasDrawer({
  rows,
  meta,
  overrideCtx,
  onClose,
}: {
  rows: VendedorRow[];
  meta: PreviewMeta | null | undefined;
  overrideCtx?: OverrideCtx;
  onClose: () => void;
}) {
  const excluidas: ExcluidaConVendedor[] = useMemo(() => {
    const out: ExcluidaConVendedor[] = [];
    for (const v of rows) {
      for (const ln of v.lineas) {
        if (ln.comisiona === false) {
          out.push({ ...ln, _vendedorNombre: v.vendedor_nombre, _vendedorId: v.vendedor_usuario_id });
        }
      }
    }
    out.sort((a, b) => (a.fecha ?? "").localeCompare(b.fecha ?? ""));
    return out;
  }, [rows]);

  const totalMonto = useMemo(
    () => excluidas.reduce((sum, ln) => sum + (Number(ln.monto_base) || 0), 0),
    [excluidas]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-end">
      {/* backdrop */}
      <button
        type="button"
        aria-label="Cerrar"
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
      />
      {/* panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Detalle de líneas excluidas"
        className="relative z-10 flex h-full w-full max-w-3xl flex-col overflow-hidden border-l border-slate-200 bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-700">
              Resumen · Líneas excluidas
            </p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-900">
              {excluidas.length} línea{excluidas.length === 1 ? "" : "s"} no comisiona
              {excluidas.length === 1 ? "" : "n"} este período
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {meta?.periodo ?? "—"}
              {meta?.fecha_inicio_local ? (
                <span className="tabular-nums text-slate-400">
                  {" "}
                  · {meta.fecha_inicio_local} → {meta.fecha_fin_local}
                </span>
              ) : null}
              <span className="block text-[11px] text-slate-400">
                Total monto excluido: ₲ {fmtMoney(totalMonto)} · No incluye movimientos sin vendedor (se cuentan aparte).
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition-colors hover:border-slate-300 hover:text-slate-700"
            aria-label="Cerrar panel"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 overflow-auto">
          {excluidas.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-slate-500">
              No hay líneas excluidas en este período.
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-amber-50/95 backdrop-blur">
                <tr className="border-b border-amber-200">
                  {[
                    { h: "Fecha", right: false },
                    { h: "Cliente / Factura", right: false },
                    { h: "Concepto", right: false },
                    { h: "Monto", right: true },
                    { h: "Vendedor", right: false },
                    { h: "Motivo", right: false },
                    { h: "Origen", right: false },
                    ...(overrideCtx?.canOverride ? [{ h: "Acción", right: true as const }] : []),
                  ].map(({ h, right }) => (
                    <th
                      key={h}
                      className={`px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-amber-800 whitespace-nowrap ${
                        right ? "text-right" : "text-left"
                      }`}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-100/70">
                {excluidas.map((ln, i) => {
                  const tag = motivoExclusionTag(ln);
                  const tagCls =
                    tag.tone === "manual"
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : tag.tone === "factura"
                        ? "border-sky-200 bg-sky-50 text-sky-700"
                        : "border-amber-200 bg-amber-50 text-amber-800";
                  return (
                    <tr key={`${ln.pago_id ?? ""}-${ln.factura_id ?? ""}-${i}`} className="hover:bg-amber-50/40">
                      <td className="px-4 py-3 text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {formatDate(ln.fecha)}
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-sm font-medium text-slate-800">{ln.cliente_label}</p>
                        {ln.numero_factura ? (
                          <p className="text-[10px] text-slate-400">{ln.numero_factura}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {MOVIMIENTO_LABEL[ln.tipo] ?? ln.tipo}
                      </td>
                      <td className="px-4 py-3 text-right text-sm font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        ₲ {fmtMoney(ln.monto_base)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{ln._vendedorNombre}</td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {motivoExclusionLabel(ln)}
                        {ln.override_por ? (
                          <span className="block text-[10px] text-slate-400">{ln.override_por}</span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${tagCls}`}
                        >
                          {tag.label}
                        </span>
                      </td>
                      {overrideCtx?.canOverride ? (
                        <td className="px-4 py-3 text-right">
                          {ln.tipo === "pago" && ln.pago_id ? (
                            <button
                              type="button"
                              disabled={overrideCtx.busyPagoId === ln.pago_id}
                              onClick={() => overrideCtx.onOpen(ln)}
                              title="Incluir manualmente en la comisión de este período"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#4FAEB2]/40 bg-[#4FAEB2]/10 px-2 py-1 text-[10px] font-semibold text-[#3F8E91] transition-colors hover:bg-[#4FAEB2]/20 disabled:opacity-50"
                            >
                              + Agregar
                            </button>
                          ) : (
                            <span className="text-slate-300">—</span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <footer className="border-t border-slate-200 bg-slate-50 px-6 py-3 text-[11px] text-slate-500">
          Las líneas sin vendedor asignado no se cuentan acá; aparecen en la card{" "}
          <span className="font-semibold text-slate-700">Movimientos sin vendedor</span>.
        </footer>
      </aside>
    </div>
  );
}

// ── Vendedor view (vista del vendedor autenticado) ───────────────────────────

function renderVendedorView({
  sellerRow,
  aCobrar,
  onCobrar,
  selectedSellerMonth,
  onMonthChange,
  recurrencia,
  market,
}: {
  meta: PreviewMeta | null | undefined;
  sellerRow: VendedorRow | null;
  aCobrar: ACobrarVendedor[];
  onCobrar: (f: ACobrarFactura) => void;
  selectedSellerMonth: string;
  onMonthChange: (mes: string) => void;
  recurrencia?: RecurrenciaPayload | null;
  market?: NeuraMarketComisionesPayload | null;
}) {
  // "Pendiente de cobro" del asesor = su total comisionable a cobrar (mismo número que su lista).
  const sellerACobrarTotal = aCobrar[0]?.total_a_cobrar ?? 0;
  // Fila enriquecida para reutilizar los MISMOS componentes que la vista admin (TotalsStrip, etc.).
  const sellerRowView: VendedorRow | null = sellerRow
    ? {
        ...sellerRow,
        a_cobrar_total: sellerACobrarTotal,
        market_total: marketTotalDe(market, sellerRow.vendedor_usuario_id),
        recurrencia_mes: recurrencia?.total_recurrencia ?? 0,
        // En vista asesor el API ya viene scopeado a él → el único vendedor del payload es el propio.
        recurrencia_items: recurrencia?.por_vendedor?.[0]?.items ?? [],
      }
    : null;
  return (
    <div className="space-y-6 pb-10">
      <section className="rounded-2xl border border-[#4FAEB2]/45 bg-white px-6 py-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 shrink-0 rounded-full bg-[#4FAEB2] shadow-[0_0_0_3px_rgba(79,174,178,0.18)]"
            />
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#4FAEB2]">
              Mi comisión
            </p>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              Comisión del mes
            </h1>
          </div>
          <label className="flex items-center gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Mes a consultar
            </span>
            <input
              type="month"
              value={selectedSellerMonth}
              max={currentMonthInputValue()}
              onChange={(e) => onMonthChange(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:border-[#4FAEB2]/60 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/20"
            />
          </label>
        </div>
      </section>

      {!sellerRowView ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-12 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#4FAEB2]/25 bg-[#4FAEB2]/10 text-[#4FAEB2]">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-5 w-5"
              aria-hidden="true"
            >
              <line x1="12" y1="1" x2="12" y2="23" />
              <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
            </svg>
          </div>
          <p className="text-sm font-semibold text-slate-800">
            Todavía no tenés movimientos comisionables en este período.
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
            Cuando tus clientes registren movimientos dentro del período, vas a verlos acá.
          </p>
        </div>
      ) : (
        <>
          {/* Mismo bloque que la vista admin por-vendedor: dashboard → tabla de movimientos → A cobrar. */}
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span aria-hidden="true" className="block h-5 w-1 rounded-full bg-[#4FAEB2]" />
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-600">
                    Mini dashboard
                  </p>
                </div>
                <h2 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">
                  Mi comisión del mes
                </h2>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                  sellerRowView.max_escala_alcanzada
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-[#4FAEB2]/30 bg-[#4FAEB2]/10 text-[#3F8E91]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    sellerRowView.max_escala_alcanzada ? "bg-emerald-500" : "bg-[#4FAEB2]"
                  }`}
                />
                {sellerRowView.max_escala_alcanzada ? "Máxima escala alcanzada" : "En progreso"}
              </span>
            </div>

            {!esModoMatriz(sellerRowView) && <ScaleProgress row={sellerRowView} />}
            <TotalsStrip row={sellerRowView} />
          </section>

          <ClientesDelMes
            lineas={(sellerRowView.lineas ?? []).filter((l) => l.comisiona !== false)}
            cobrar={aCobrar[0]?.facturas ?? []}
            recItems={sellerRowView.recurrencia_items ?? []}
            marketPorCliente={marketClientesDe(market ?? null, sellerRowView.vendedor_usuario_id)}
            onCobrar={onCobrar}
          />
        </>
      )}
    </div>
  );
}

// ── Admin view (vista de gestión) ────────────────────────────────────────────

function renderAdminView({
  meta,
  kpis,
  rows,
  aCobrar,
  onCobrar,
  selectedMonth,
  onMonthChange,
  onReload,
  overrideCtx,
  onShowExcluidas,
  recurrencia,
  market,
}: {
  onShowExcluidas?: () => void;
  meta: PreviewMeta | null | undefined;
  kpis: PreviewKpis | null | undefined;
  rows: VendedorRow[];
  aCobrar: ACobrarVendedor[];
  onCobrar: (f: ACobrarFactura) => void;
  baseLabel: string;
  selectedMonth: string;
  onMonthChange: (mes: string) => void;
  onReload: () => void;
  overrideCtx?: OverrideCtx;
  recurrencia?: RecurrenciaPayload | null;
  market?: NeuraMarketComisionesPayload | null;
}) {
  // Recurrencia nueva del mes por vendedor (métrica aparte, NO suma al revenue).
  const recByVend = new Map<string, RecurrenciaVendedor>();
  for (const v of recurrencia?.por_vendedor ?? []) {
    if (v.vendedor_id) recByVend.set(v.vendedor_id, v);
  }
  // "Pendiente de cobro" por asesor = su total comisionable a cobrar (mismo número que la lista).
  const rowsView: VendedorRow[] = rows.map((r) => ({
    ...r,
    a_cobrar_total:
      aCobrar.find((a) => a.vendedor_usuario_id === r.vendedor_usuario_id)?.total_a_cobrar ?? 0,
    market_total: marketTotalDe(market, r.vendedor_usuario_id),
    recurrencia_mes: recByVend.get(r.vendedor_usuario_id)?.total ?? 0,
    recurrencia_items: recByVend.get(r.vendedor_usuario_id)?.items ?? [],
  }));
  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 shrink-0 rounded-full bg-[#4FAEB2] shadow-[0_0_0_3px_rgba(79,174,178,0.18)]"
            />
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#4FAEB2]">
              Comercial
            </p>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Comisiones</h1>
          <p className="mt-1 text-sm text-slate-500">
            Seguimiento mensual de comisiones según la política activa.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onReload}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:border-[#4FAEB2]/60 hover:text-[#3F8E91]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Recalcular
          </button>
          <Link
            href="/configuracion/comisiones"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:border-[#4FAEB2]/60 hover:text-[#3F8E91]"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-3.5 w-3.5"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
            Configuración
          </Link>
        </div>
      </div>

      {/* Período (seleccionable) */}
      <section className="rounded-2xl border border-[#4FAEB2]/45 bg-white px-6 py-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="block h-5 w-1 rounded-full bg-[#4FAEB2]" />
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-600">
              Período
            </p>
            <p className="text-base font-semibold capitalize tracking-tight text-slate-900">
              {meta?.periodo ?? "—"}
            </p>
          </div>
          <label className="flex items-center gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
              Mes a consultar
            </span>
            <input
              type="month"
              value={selectedMonth}
              max={currentMonthInputValue()}
              onChange={(e) => onMonthChange(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 shadow-sm transition-colors hover:border-[#4FAEB2]/60 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/20"
            />
          </label>
        </div>
      </section>

      {/* Resumen */}
      {kpis && (
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <span aria-hidden="true" className="block h-5 w-1 rounded-full bg-[#4FAEB2]" />
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-600">
              Resumen
            </h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Kpi label="Base comisionable" value={`₲ ${fmtMoney(kpis.revenue_base_total)}`} />
            <Kpi
              label="Comisión estimada"
              value={`₲ ${fmtMoney(kpis.comision_estimada_total + (market?.total_comision ?? 0))}`}
              accent="featured"
              sub={
                (kpis.premio_fijo_total ?? 0) > 0
                  ? `Variable ₲ ${fmtMoney(kpis.comision_variable_total ?? 0)} + Premio fijo ₲ ${fmtMoney(kpis.premio_fijo_total ?? 0)}${(market?.total_comision ?? 0) > 0 ? ` (+ Market ₲ ${fmtMoney(market?.total_comision ?? 0)})` : ""}`
                  : (market?.total_comision ?? 0) > 0
                    ? `SaaS ₲ ${fmtMoney(kpis.comision_estimada_total)} + Market ₲ ${fmtMoney(market?.total_comision ?? 0)}`
                    : undefined
              }
            />
            <Kpi
              label="Total pendiente de cobro"
              value={`₲ ${fmtMoney(kpis.a_cobrar_total ?? kpis.saldo_pendiente_total ?? 0)}`}
              accent="warning"
            />
            <Kpi
              label="Líneas excluidas"
              value={kpis.lineas_excluidas ?? 0}
              sub="No comisionan este período"
              accent={(kpis.lineas_excluidas ?? 0) > 0 ? "warning" : "neutral"}
              onClick={
                (kpis.lineas_excluidas ?? 0) > 0 && onShowExcluidas ? onShowExcluidas : undefined
              }
            />
            <Kpi
              label="Recurrencia nueva del mes"
              value={`₲ ${fmtMoney(recurrencia?.total_recurrencia ?? 0)}`}
              sub="SaaS/Mixto nuevos · no suma al revenue"
            />
          </div>
          {kpis.fuentes_sin_vendedor > 0 && (
            <div className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
              <div className="flex items-start gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-100 text-amber-700">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-4 w-4"
                    aria-hidden="true"
                  >
                    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                    <line x1="12" y1="9" x2="12" y2="13" />
                    <line x1="12" y1="17" x2="12.01" y2="17" />
                  </svg>
                </span>
                <p className="max-w-3xl text-sm text-amber-900">{mensajeFuentesSinVendedor(kpis)}</p>
              </div>
              <Link
                href="/clientes"
                className="shrink-0 rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-800 shadow-sm transition-colors hover:bg-amber-100"
              >
                Ir a Clientes
              </Link>
            </div>
          )}
        </section>
      )}

      {/* Por vendedor */}
      <section>
        <div className="mb-4 flex items-center gap-2">
          <span aria-hidden="true" className="block h-5 w-1 rounded-full bg-[#4FAEB2]" />
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-600">
            Por vendedor
          </h2>
          {rows.length > 0 ? (
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-slate-700">
              {rows.length}
            </span>
          ) : null}
        </div>
        {rows.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-12 text-center shadow-sm">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-400">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-5 w-5"
                aria-hidden="true"
              >
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </div>
            <p className="text-sm font-semibold text-slate-700">
              No hay movimientos con vendedor asignado en este período.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Cuando haya movimientos para la base seleccionada, vas a verlos acá.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {rowsView.map((r) => {
              const tone = avatarToneFor(r.vendedor_nombre);
              return (
                <details
                  key={r.vendedor_usuario_id}
                  className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition-shadow open:shadow-md hover:shadow-md"
                >
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-4 px-5 py-4 [&::-webkit-details-marker]:hidden">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border text-sm font-semibold ${tone}`}
                      >
                        {avatarInitial(r.vendedor_nombre)}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {r.vendedor_nombre}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          <span className="font-medium text-slate-600 tabular-nums">
                            {r.cantidad_movimientos}
                          </span>{" "}
                          movimientos ·{" "}
                          <span className="text-slate-700">{escalaActualLabel(r)}</span>
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-5 text-right">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                          Base
                        </p>
                        <p className="text-sm font-semibold tabular-nums text-slate-900">
                          ₲ {fmtMoney(r.revenue_base)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                          Comisión
                        </p>
                        <p className="text-sm font-semibold tabular-nums text-[#3F8E91]">
                          ₲ {fmtMoney(r.comision_estimada + (r.market_total ?? 0))}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                          Pendiente
                        </p>
                        <p className="text-sm font-semibold tabular-nums text-amber-700">
                          ₲ {fmtMoney(r.a_cobrar_total ?? 0)}
                        </p>
                      </div>
                      {esModoMatriz(r) ? <MatrizMiniResumen row={r} /> : <MiniScaleSummary row={r} />}
                      <ChevronDown className="h-5 w-5 shrink-0 text-[#4FAEB2] transition-transform group-open:rotate-180" />
                    </div>
                  </summary>
                  <div className="space-y-4 border-t border-slate-100 px-5 pb-5 pt-4">
                    {!esModoMatriz(r) && <ScaleProgress row={r} />}
                    <TotalsStrip row={r} />
                    <ClientesDelMes
                      lineas={r.lineas ?? []}
                      cobrar={aCobrar.find((a) => a.vendedor_usuario_id === r.vendedor_usuario_id)?.facturas ?? []}
                      recItems={r.recurrencia_items ?? []}
                      marketPorCliente={marketClientesDe(market ?? null, r.vendedor_usuario_id)}
                      onCobrar={onCobrar}
                      overrideCtx={overrideCtx}
                    />
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

// ── Página principal ────────────────────────────────────────────────────────

// ── Recurrencia por asesor (Paso 1: solo lectura, métrica SEPARADA del revenue) ──────────
type RecurrenciaItem = {
  suscripcion_id: string;
  cliente: string;
  tipo_cliente: string;
  plan: string | null;
  monto: number;
  moneda: string;
  fecha: string | null;
  proyecto?: {
    tipo_nombre: string | null;
    estado_nombre: string;
    estado_color: string;
    tiempo_en_estado_ms: number | null;
  } | null;
};
type RecurrenciaVendedor = {
  vendedor_id: string | null;
  vendedor_nombre: string;
  total: number;
  cantidad: number;
  items: RecurrenciaItem[];
};
type RecurrenciaPayload = {
  meta: { periodo: string; periodo_mes: string; is_vendedor_view: boolean; moneda: string };
  total_recurrencia: number;
  cantidad_suscripciones: number;
  por_vendedor: RecurrenciaVendedor[];
};


export default function ComisionesPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PreviewPayload | null>(null);
  const [recurrencia, setRecurrencia] = useState<RecurrenciaPayload | null>(null);
  const [market, setMarket] = useState<NeuraMarketComisionesPayload | null>(null);
  const [selectedMonth, setSelectedMonth] = useState("");
  const [overrideModal, setOverrideModal] = useState<
    { ln: Linea; decision: "incluir" | "excluir"; periodoYm: string } | null
  >(null);
  const [busyPagoId, setBusyPagoId] = useState<string | null>(null);
  const [excludedDrawerOpen, setExcludedDrawerOpen] = useState(false);
  // Cobro desde la lista "A cobrar": reutiliza el modal de pago del ERP (respeta oldest-first).
  const [cobrarRef, setCobrarRef] = useState<RegistrarPagoFacturaRef | null>(null);

  const load = useCallback(async (opts?: { mes?: string; silent?: boolean }) => {
    // `silent`: refresco en segundo plano (p. ej. tras registrar un cobro) que NO debe
    // prender el skeleton de pantalla completa. Si lo prendiera, el componente hace
    // early-return y DESMONTA el modal de cobro → se pierde su mensaje de confirmación
    // y el asesor cree que no se envió (y a veces re-carga, duplicando el pendiente).
    if (!opts?.silent) setLoading(true);
    setError(null);
    try {
      const qs = opts?.mes ? `?mes=${encodeURIComponent(opts.mes)}` : "";
      const res = await fetchWithSupabaseSession(`/api/comisiones/preview${qs}`, { cache: "no-store" });
      const r = await leerRespuestaApi<PreviewPayload>(res);
      if (!r.ok) throw new Error(r.mensaje);
      const json = { data: r.data };
      setData(r.data);
      // Recurrencia por asesor (métrica separada; si falla no derriba la página de comisiones).
      try {
        const resR = await fetchWithSupabaseSession(`/api/comisiones/recurrencia${qs}`, { cache: "no-store" });
        const rr = await leerRespuestaApi<RecurrenciaPayload>(resR);
        setRecurrencia(rr.ok ? rr.data : null);
      } catch {
        setRecurrencia(null);
      }
      // Neura Market (3% por productos Fastrax): se mergea como columna por cliente.
      try {
        const resM = await fetchWithSupabaseSession(`/api/comisiones/neura-market${qs}`, { cache: "no-store" });
        const rm = await leerRespuestaApi<NeuraMarketComisionesPayload>(resM);
        setMarket(rm.ok ? rm.data : null);
      } catch {
        setMarket(null);
      }
      // Sincroniza el selector de mes con el período efectivamente cargado
      // (aplica tanto a la vista de vendedor como a la de administración).
      if (!opts?.mes) {
        setSelectedMonth(json.data.meta?.periodo_mes ?? currentMonthInputValue());
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const confirmOverride = useCallback(
    async (motivo: string) => {
      if (!overrideModal || !overrideModal.ln.pago_id || !overrideModal.periodoYm) return;
      const ln = overrideModal.ln;
      setBusyPagoId(ln.pago_id);
      try {
        const res = await fetchWithSupabaseSession("/api/comisiones/override", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            periodo_ym: overrideModal.periodoYm,
            pago_id: ln.pago_id,
            factura_id: ln.factura_id,
            decision: overrideModal.decision,
            motivo,
          }),
        });
        const r = await leerRespuestaApi(res);
        if (!r.ok) throw new Error(r.mensaje);
        setOverrideModal(null);
        await load({ mes: overrideModal.periodoYm });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error al guardar el override");
      } finally {
        setBusyPagoId(null);
      }
    },
    [overrideModal, load]
  );

  const clearOverride = useCallback(
    async (pagoId: string, periodoYm: string) => {
      if (!periodoYm) return;
      setBusyPagoId(pagoId);
      try {
        const res = await fetchWithSupabaseSession(
          `/api/comisiones/override?periodo_ym=${encodeURIComponent(periodoYm)}&pago_id=${encodeURIComponent(pagoId)}`,
          { method: "DELETE" }
        );
        const r = await leerRespuestaApi(res);
        if (!r.ok) throw new Error(r.mensaje);
        await load({ mes: periodoYm });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error al quitar el override");
      } finally {
        setBusyPagoId(null);
      }
    },
    [load]
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-3 py-20 text-sm text-slate-500">
        <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-[#4FAEB2]" />
        Cargando seguimiento de comisiones…
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4 shrink-0"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          {error}
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm transition-colors hover:border-[#4FAEB2]/60 hover:text-[#3F8E91]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Reintentar
        </button>
      </div>
    );
  }

  const estado = data?.estado ?? "";
  const meta = data?.meta;
  const kpis = data?.kpis;
  const rows = data?.por_vendedor ?? [];

  if (estado === "sin_politica" || estado === "politica_inactiva") {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="inline-block h-2 w-2 shrink-0 rounded-full bg-[#4FAEB2] shadow-[0_0_0_3px_rgba(79,174,178,0.18)]"
            />
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#4FAEB2]">
              Comercial
            </p>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Comisiones</h1>
          <p className="mt-1 text-sm text-slate-500">{data?.mensaje}</p>
        </div>
        <Link
          href="/configuracion/comisiones"
          className="inline-flex items-center gap-2 rounded-xl border border-[#4FAEB2]/30 bg-[#4FAEB2]/8 px-4 py-3 text-sm font-semibold text-[#3F8E91] transition-colors hover:bg-[#4FAEB2]/15"
        >
          Ir a Configuración → Comisiones
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-3.5 w-3.5"
            aria-hidden="true"
          >
            <line x1="5" y1="12" x2="19" y2="12" />
            <polyline points="12 5 19 12 12 19" />
          </svg>
        </Link>
      </div>
    );
  }

  const baseLabel = BASE_LABEL[meta?.base_calculo ?? ""] ?? meta?.base_calculo ?? "—";
  const isSellerView =
    meta?.is_vendedor_view === true ||
    meta?.viewer_scope === "vendedor" ||
    meta?.alcance === "solo_vendedor_autenticado";
  const sellerRow = rows[0] ?? null;
  const selectedMonthValue = selectedMonth || meta?.periodo_mes || currentMonthInputValue();
  const onMonthChange = (mes: string) => {
    setSelectedMonth(mes);
    if (mes) void load({ mes });
  };

  const aCobrar = data?.a_cobrar_por_vendedor ?? [];

  const onCobrar = (f: ACobrarFactura) => {
    setCobrarRef({
      id: f.factura_id,
      numero_factura: f.numero_factura ?? "",
      saldo: f.saldo_pendiente,
      moneda: f.moneda,
      cliente_id: f.cliente_id ?? "",
      cliente_label: f.cliente_label,
    });
  };
  const cobrarModal = (
    <RegistrarPagoModal
      open={cobrarRef != null}
      factura={cobrarRef}
      onClose={() => setCobrarRef(null)}
      onExito={() =>
        load(selectedMonthValue ? { mes: selectedMonthValue, silent: true } : { silent: true })
      }
    />
  );

  if (isSellerView) {
    return (
      <>
        {renderVendedorView({
          meta,
          sellerRow,
          aCobrar,
          onCobrar,
          selectedSellerMonth: selectedMonthValue,
          onMonthChange,
          recurrencia,
          market,
        })}
        {cobrarModal}
      </>
    );
  }

  const periodoYm = meta?.periodo_mes ?? "";
  const overrideCtx: OverrideCtx = {
    canOverride: !isSellerView,
    busyPagoId,
    onOpen: (ln) =>
      setOverrideModal({ ln, decision: ln.comisiona !== false ? "excluir" : "incluir", periodoYm }),
    onClear: (pagoId) => void clearOverride(pagoId, periodoYm),
  };

  return (
    <>
      {renderAdminView({
        meta,
        kpis,
        rows,
        aCobrar,
        onCobrar,
        baseLabel,
        selectedMonth: selectedMonthValue,
        onMonthChange,
        onReload: () => void load({ mes: periodoYm }),
        overrideCtx,
        onShowExcluidas: () => setExcludedDrawerOpen(true),
        recurrencia,
        market,
      })}
      {cobrarModal}
      {overrideModal ? (
        <OverrideModal
          key={overrideModal.ln.pago_id ?? "modal"}
          target={overrideModal}
          busy={busyPagoId != null}
          onCancel={() => setOverrideModal(null)}
          onConfirm={(motivo) => void confirmOverride(motivo)}
        />
      ) : null}
      {excludedDrawerOpen ? (
        <LineasExcluidasDrawer
          rows={rows}
          meta={meta}
          overrideCtx={overrideCtx}
          onClose={() => setExcludedDrawerOpen(false)}
        />
      ) : null}
    </>
  );
}
