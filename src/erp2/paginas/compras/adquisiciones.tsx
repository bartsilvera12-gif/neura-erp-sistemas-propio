"use client";

/**
 * Adquisiciones (2-en-1 estilo Ferretería/Zentra) — vive en /compras y /compras/ordenes.
 *   · Pestaña "Compras": órdenes por confirmar (worklist) + facturas de proveedor registradas.
 *   · Pestaña "Órdenes de compra": lista de OC (Ver / Recibir / Eliminar). "Recibir" abre la
 *     compra desde la orden (/compras/nueva?oc=ID): recepción + factura + stock en un paso.
 * Usa el stack erp2 (/api/v2/ordenes-compra, /api/v2/compras-gastos) = el mismo backend que Zentra.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ClipboardList, PackageCheck, Plus, Search } from "lucide-react";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { Select } from "@/erp2/components/Select";
import { TZ_PY } from "@/erp2/lib/fecha/paraguay";
import { ESTADO_OC, type OrdenCompra } from "@/erp2/modules/compras/ordenes";
import { DetalleOrden } from "./ordenes";

type Tab = "compras" | "ordenes";

const gs = (v: number | string) => `Gs. ${Math.round(Number(v) || 0).toLocaleString("es-PY")}`;
const usd = (v: number | string) => `US$ ${(Number(v) || 0).toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Total en la moneda de la OC (US$ si es USD, si no Gs). */
const montoOC = (o: { total: number | string; moneda?: string }) => (o.moneda === "USD" ? usd(o.total) : gs(o.total));
const num = (v: number | string | null | undefined) => Number(v || 0).toLocaleString("es-PY", { maximumFractionDigits: 3 });
const fechaCorta = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("es-PY", { timeZone: TZ_PY, day: "2-digit", month: "2-digit", year: "numeric" }) : "—";

const TH = "whitespace-nowrap px-3 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-[var(--brand)]";
const THEAD = "border-b-2 border-[var(--brand)]/15 bg-[var(--brand)]/5";
const CARD = "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm";
const BTN_TEAL = "inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white transition hover:brightness-95";
const estadoInfo = (e: string) => ESTADO_OC[e as OrdenCompra["estado"]] ?? { texto: e || "—", clase: "bg-slate-100 text-slate-500" };
const Pill = ({ e }: { e: string }) => {
  const info = estadoInfo(e);
  return <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${info.clase}`}>{info.texto}</span>;
};

/* ════════════════ Shell (pestañas) ════════════════ */
export default function AdquisicionesShell({ tabInicial = "compras" }: { tabInicial?: Tab }) {
  const [tab, setTab] = useState<Tab>(tabInicial);
  const [viendo, setViendo] = useState<{ id: string; editar: boolean } | null>(null);
  const [recarga, setRecarga] = useState(0);

  // ?ver=<id> (desde una compra) abre esa orden en lectura.
  useEffect(() => {
    const ver = new URLSearchParams(window.location.search).get("ver");
    if (ver && /^[0-9a-f-]{36}$/i.test(ver)) {
      setTab("ordenes"); setViendo({ id: ver, editar: false });
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  const irATab = (t: Tab) => setTab(t);
  const refrescar = useCallback(() => setRecarga((k) => k + 1), []);

  const TABS: { k: Tab; label: string }[] = [
    { k: "compras", label: "Compras" },
    { k: "ordenes", label: "Órdenes de compra" },
  ];

  return (
    <div className="space-y-5 pb-10">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--brand)]">Adquisiciones</p>
        <div className="mt-2 flex gap-1 border-b border-slate-200">
          {TABS.map(({ k, label }) => (
            <button key={k} onClick={() => irATab(k)}
              className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
                tab === k ? "border-[var(--brand)] text-[var(--brand)]" : "border-transparent text-slate-500 hover:text-slate-700"
              }`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === "compras"
        ? <ComprasTab onVer={(id) => setViendo({ id, editar: true })} recarga={recarga} />
        : <OrdenesTab onVer={(id) => setViendo({ id, editar: false })} recarga={recarga} />}

      {viendo ? <DetalleOrden id={viendo.id} editarInicial={viendo.editar} onClose={() => setViendo(null)} onCambio={refrescar} /> : null}
    </div>
  );
}

/* ════════════════ Pestaña Órdenes de compra ════════════════ */
function OrdenesTab({ onVer, recarga }: { onVer: (id: string) => void; recarga: number }) {
  const [rows, setRows] = useState<OrdenCompra[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [borrador, setBorrador] = useState("");
  const [q, setQ] = useState("");
  const [estado, setEstado] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setQ(borrador.trim()), 350);
    return () => clearTimeout(t);
  }, [borrador]);

  useEffect(() => {
    let cancel = false;
    setCargando(true);
    const sp = new URLSearchParams({ pagina: "1", por_pagina: "100" });
    if (q) sp.set("q", q);
    if (estado) sp.set("estado", estado);
    apiFetch<{ rows: OrdenCompra[]; total: number }>(`/api/ordenes-compra?${sp}`)
      .then((r) => { if (!cancel) { setRows(r.rows); setTotal(r.total); } })
      .catch(() => { if (!cancel) { setRows([]); setTotal(0); } })
      .finally(() => { if (!cancel) setCargando(false); });
    return () => { cancel = true; };
  }, [q, estado, recarga]);

  return (
    <div className={CARD}>
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-slate-900">Órdenes de compra</h2>
          <p className="text-xs text-slate-500">Órdenes de compra a proveedores (sin factura, sin impacto en stock).</p>
        </div>
        <Link href="/compras/ordenes/nueva" className={BTN_TEAL} style={{ backgroundColor: "var(--brand)" }}>
          <Plus className="h-4 w-4" /> Nueva orden de compra
        </Link>
      </div>

      <div className="flex flex-col gap-2 border-b border-slate-100 p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={borrador} onChange={(e) => setBorrador(e.target.value)} placeholder="Buscar por N° OC o proveedor…"
            className="h-11 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none transition hover:border-slate-300 focus:border-[var(--brand)] focus:ring-4 focus:ring-[var(--brand-100)]" />
        </div>
        <Select value={estado} onChange={setEstado} minWidth={180} options={[
          ["", "Todos los estados"], ["pendiente", "Pendientes"], ["recibida_parcial", "Recibidas parcial"],
          ["recibida_total", "Recibidas total"], ["cancelada", "Canceladas"],
        ]} />
        <span className="whitespace-nowrap px-1 text-xs text-slate-400">{rows.length} de {total} órdenes</span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-left text-sm">
          <thead className={THEAD}>
            <tr>
              <th className={`${TH} pl-5`}>N° OC</th>
              <th className={TH}>Fechas</th>
              <th className={TH}>Proveedor</th>
              <th className={`${TH} text-center`}>Ítems</th>
              <th className={`${TH} text-right`}>Total</th>
              <th className={TH}>Estado</th>
              <th className={`${TH} pr-5 text-right`} />
            </tr>
          </thead>
          <tbody>
            {cargando && rows.length === 0 ? (
              <tr><td colSpan={7} className="px-5 py-12 text-center text-sm text-slate-400">Cargando…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7} className="px-5 py-16 text-center">
                <ClipboardList className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-3 text-sm font-medium text-slate-700">No hay órdenes</p>
              </td></tr>
            ) : rows.map((o) => {
              const abierta = o.estado === "pendiente" || o.estado === "recibida_parcial";
              const sinRecibir = (o.recibidas ?? 0) === 0 && o.estado === "pendiente";
              return (
                <tr key={o.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60">
                  <td className="whitespace-nowrap py-3 pl-5 font-mono text-xs font-semibold text-slate-800">{o.numero_oc}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">
                    <div>Registro: {fechaCorta(o.fecha)}</div>
                    <div className="text-slate-400">Factura: {o.compras?.[0]?.fecha ? fechaCorta(o.compras[0].fecha) : "—"}</div>
                  </td>
                  <td className="px-3 py-3 font-semibold text-slate-800">{o.proveedor_nombre}</td>
                  <td className="px-3 py-3 text-center tabular-nums text-slate-600">{o.cantidad_items ?? o.items?.length ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums text-slate-900">{Number(o.total) ? montoOC(o) : "—"}</td>
                  <td className="px-3 py-3"><Pill e={o.estado} /></td>
                  <td className="whitespace-nowrap py-3 pr-5 text-right text-xs font-semibold">
                    <button onClick={() => onVer(o.id)} className="text-[var(--brand)] hover:underline">Ver</button>
                    {abierta ? (
                      <Link href={`/compras/nueva?oc=${o.id}`} className="ml-3 text-slate-700 hover:underline">Recibir</Link>
                    ) : null}
                    {sinRecibir ? (
                      <button onClick={() => onVer(o.id)} className="ml-3 text-rose-600 hover:underline">Eliminar</button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ════════════════ Pestaña Compras (worklist + facturas) ════════════════ */
type CompraFila = {
  id: string; numero: string | null; proveedor_nombre: string | null; fecha: string;
  comprobante: string | null; tipo_comprobante: string | null; oc_numero: string | null;
  total: number; estado: string; tipo_pago: "contado" | "credito" | null; productos: number;
};

function ComprasTab({ onVer, recarga }: { onVer: (id: string) => void; recarga: number }) {
  const [ocs, setOcs] = useState<OrdenCompra[]>([]);
  const [compras, setCompras] = useState<CompraFila[]>([]);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let cancel = false;
    setCargando(true);
    Promise.all([
      apiFetch<{ rows: OrdenCompra[] }>(`/api/ordenes-compra?estado=abiertas&por_pagina=100`).then((r) => r.rows).catch(() => []),
      apiFetch<{ rows: CompraFila[] }>(`/api/compras-gastos?por_pagina=25`).then((r) => r.rows).catch(() => []),
    ]).then(([o, c]) => { if (!cancel) { setOcs(o); setCompras(c); } })
      .finally(() => { if (!cancel) setCargando(false); });
    return () => { cancel = true; };
  }, [recarga]);

  const porConfirmar = useMemo(() => ocs.filter((o) => o.estado === "pendiente" || o.estado === "recibida_parcial"), [ocs]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold tracking-tight text-slate-900">Compras</h2>
        <p className="text-xs text-slate-500">Facturas de proveedor registradas (impactan stock).</p>
      </div>

      {/* Worklist: OC por confirmar */}
      <section className={CARD}>
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
          <span className="grid h-7 min-w-7 place-items-center rounded-full bg-[var(--brand)] px-2 text-xs font-bold text-white">{porConfirmar.length}</span>
          <div>
            <h3 className="text-sm font-semibold text-slate-800">Órdenes de compra por confirmar</h3>
            <p className="text-xs text-slate-500">Pedidos al proveedor pendientes de recibir. Revisá cada uno y confirmá lo que llegó.</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className={THEAD}>
              <tr>
                <th className={`${TH} pl-5`}>N° OC</th>
                <th className={TH}>Fecha</th>
                <th className={TH}>Proveedor</th>
                <th className={`${TH} text-center`}>Ítems</th>
                <th className={`${TH} text-right`}>Total</th>
                <th className={TH}>Estado</th>
                <th className={`${TH} pr-5 text-right`} />
              </tr>
            </thead>
            <tbody>
              {cargando && porConfirmar.length === 0 ? (
                <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-400">Cargando…</td></tr>
              ) : porConfirmar.length === 0 ? (
                <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-400">No hay órdenes pendientes de recibir.</td></tr>
              ) : porConfirmar.map((o) => (
                <tr key={o.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60">
                  <td className="whitespace-nowrap py-3 pl-5 font-mono text-xs font-semibold text-slate-800">{o.numero_oc}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">{fechaCorta(o.fecha)}</td>
                  <td className="px-3 py-3 font-semibold text-slate-800">{o.proveedor_nombre}</td>
                  <td className="px-3 py-3 text-center tabular-nums text-slate-600">{o.cantidad_items ?? o.items?.length ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums text-slate-900">{Number(o.total) ? montoOC(o) : "—"}</td>
                  <td className="px-3 py-3"><Pill e={o.estado} /></td>
                  <td className="whitespace-nowrap py-3 pr-5 text-right text-xs font-semibold">
                    <button onClick={() => onVer(o.id)} className="text-[var(--brand)] hover:underline">Revisar</button>
                    <Link href={`/compras/nueva?oc=${o.id}`}
                      className="ml-3 inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-white" style={{ backgroundColor: "var(--brand)" }}>
                      <PackageCheck className="h-3.5 w-3.5" /> Confirmar recepción
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Facturas registradas */}
      <section className={CARD}>
        <div className="border-b border-slate-100 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-800">Facturas de proveedor registradas</h3>
          <p className="text-xs text-slate-500">Compras que impactan stock (últimas 25).</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-left text-sm">
            <thead className={THEAD}>
              <tr>
                <th className={`${TH} pl-5`}>Control</th>
                <th className={TH}>Proveedor</th>
                <th className={`${TH} text-center`}>Ítems</th>
                <th className={`${TH} text-right`}>Total</th>
                <th className={TH}>Pago</th>
                <th className={TH}>OC</th>
                <th className={TH}>Fecha</th>
                <th className={`${TH} pr-5`}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {cargando && compras.length === 0 ? (
                <tr><td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-400">Cargando…</td></tr>
              ) : compras.length === 0 ? (
                <tr><td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-400">Todavía no hay compras registradas.</td></tr>
              ) : compras.map((c) => (
                <tr key={c.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60">
                  <td className="whitespace-nowrap py-3 pl-5 font-mono text-xs font-semibold text-slate-800">{c.numero ?? "—"}</td>
                  <td className="px-3 py-3 font-semibold text-slate-800">{c.proveedor_nombre ?? "—"}</td>
                  <td className="px-3 py-3 text-center tabular-nums text-slate-600">{c.productos ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums text-slate-900">{gs(c.total)}</td>
                  <td className="px-3 py-3 text-xs text-slate-600">{c.tipo_pago === "credito" ? "Crédito" : "Contado"}</td>
                  <td className="px-3 py-3 font-mono text-xs text-slate-500">{c.oc_numero ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">{fechaCorta(c.fecha)}</td>
                  <td className="py-3 pr-5">
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${c.estado === "anulado" ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-700"}`}>
                      {c.estado === "anulado" ? "Anulada" : "Registrada"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
