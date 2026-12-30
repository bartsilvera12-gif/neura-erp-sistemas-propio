"use client";

/**
 * /compras/por-pagar — bandeja de pago (Fase 3, Guillermo).
 *
 * Lista las órdenes ya aprobadas (firmes) según su estado de pago. Al abrir una,
 * Guillermo puede "Confirmar pago" (método y referencia opcionales): la orden pasa
 * a pago confirmado y queda lista para recibir. Versión simple: marca el pago (el
 * registro contable llega en una fase posterior).
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, CheckCircle2, HelpCircle, Loader2, PackageCheck, Wallet, X } from "lucide-react";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { clienteConfig } from "@/erp2/cliente.config";
import { Select } from "@/erp2/components/Select";
import { Drawer } from "@/erp2/components/Drawer";
import { DatosTransferencia } from "@/erp2/modules/compras/DatosTransferencia";
import { equivGs, MiniaturaProducto, montoMoneda } from "@/erp2/modules/compras/partes";

const TEAL = clienteConfig.color;

type Fila = {
  id: string;
  numero_oc: string;
  fecha: string;
  proveedor_nombre: string | null;
  estado: string;
  pago_estado: string;
  total: number;
  moneda?: string | null;
  tipo_cambio?: number | null;
  cantidad_items: number;
  usuario_nombre: string | null;
  pedido_ref?: string | null;
  venta_numero?: string | null;
  items_fastrax?: number;
};
type ItemDetalle = { id: string; producto_nombre: string; producto_sku?: string | null; imagen_url?: string | null; cantidad: number; costo_unitario: number; es_fastrax?: boolean };
type VentaOrigen = {
  pedido_id: string | null; pedido_numero: number | null; venta_numero: string | null; venta_total: number | null; venta_fecha: string | null;
  documento_venta: string | null; cliente: string | null; cliente_documento: string | null; cliente_telefono: string | null; vendedor: string | null; modalidad: string | null;
  fastrax: { estado: string; pedido_id: number | null; sit: number | null; codigo: string | null } | null;
};
const SIT_FASTRAX: Record<number, string> = { 1: "Emitido", 2: "Borrado", 3: "Pagado", 4: "Separando", 5: "Separado", 6: "Expedido", 7: "Entregado", 8: "En garantía", 9: "Devuelto" };
const gsTxt = (n: number) => `Gs. ${Math.round(n).toLocaleString("es-PY")}`;
type Detalle = Fila & {
  venta_origen?: VentaOrigen | null;
  observacion: string | null;
  pago_metodo: string | null;
  pago_referencia: string | null;
  pago_confirmado_at: string | null;
  items: ItemDetalle[];
};

const PAGO: Record<string, { label: string; cls: string }> = {
  pendiente: { label: "Por pagar", cls: "bg-amber-50 text-amber-700" },
  confirmado: { label: "Pagada", cls: "bg-emerald-50 text-emerald-700" },
};
const FILTROS: [string, string][] = [
  ["pendiente", "Por pagar"],
  ["confirmado", "Pagadas"],
  ["", "Todas"],
];
const METODOS: [string, string][] = [
  ["", "Sin especificar"],
  ["Transferencia", "Transferencia"],
  ["Efectivo", "Efectivo"],
  ["Cheque", "Cheque"],
  ["Tarjeta", "Tarjeta"],
  ["Otro", "Otro"],
];

export default function PorPagarPage() {
  const [rows, setRows] = useState<Fila[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pago, setPago] = useState("pendiente");
  const [viendo, setViendo] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    const sp = new URLSearchParams();
    sp.set("pago", pago);
    (async () => {
      try {
        const d = await apiFetch<{ rows: Fila[] }>(`/api/v2/compras/por-pagar?${sp}`);
        if (vivo) { setRows(d.rows ?? []); setError(null); }
      } catch (e) {
        if (vivo) setError((e as Error).message);
      } finally {
        if (vivo) setCargando(false);
      }
    })();
    return () => { vivo = false; };
  }, [pago, recarga]);

  const refrescar = useCallback(() => setRecarga((k) => k + 1), []);

  return (
    <div className="space-y-5 pb-10 sm:space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: TEAL }}>Compras</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Órdenes por pagar</h1>
          <p className="mt-1 text-[13px] text-slate-500 sm:text-sm">Órdenes ya aprobadas, esperando el pago al proveedor. Al confirmarlo quedan listas para recibir.</p>
          <Link href="/ayuda/flujo-solicitudes-de-compra" className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-[var(--brand)]">
            <HelpCircle className="h-3.5 w-3.5" /> ¿Cómo funciona?
          </Link>
        </div>
      </header>

      <div className="flex items-center gap-3">
        <Select value={pago} onChange={(v) => setPago(v)} minWidth={160} etiqueta="Mostrar" options={FILTROS} />
      </div>

      {error ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2.5 text-left">Nº</th>
              <th className="px-3 py-2.5 text-left">Fecha</th>
              <th className="px-3 py-2.5 text-left">Proveedor</th>
              <th className="px-3 py-2.5 text-left">Venta</th>
              <th className="px-3 py-2.5 text-right">Ítems</th>
              <th className="px-3 py-2.5 text-right">Total</th>
              <th className="px-3 py-2.5 text-left">Pago</th>
            </tr>
          </thead>
          <tbody>
            {cargando ? (
              <tr><td colSpan={7} className="px-3 py-10 text-center text-slate-400"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-12 text-center">
                <Wallet className="mx-auto h-7 w-7 text-slate-300" />
                <p className="mt-2 text-sm text-slate-500">{pago === "pendiente" ? "No hay órdenes esperando pago." : "No hay órdenes para este filtro."}</p>
              </td></tr>
            ) : rows.map((s) => {
              const p = PAGO[s.pago_estado] ?? { label: s.pago_estado, cls: "bg-slate-100 text-slate-600" };
              return (
                <tr key={s.id} onClick={() => setViendo(s.id)} className="cursor-pointer border-b last:border-0 hover:bg-slate-50/60">
                  <td className="px-3 py-2 font-mono text-xs font-semibold text-slate-800">{s.numero_oc}</td>
                  <td className="px-3 py-2">{(s.fecha ?? "").slice(0, 10)}</td>
                  <td className="px-3 py-2">
                    {s.proveedor_nombre ?? "—"}
                    {s.items_fastrax ? <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">Fastrax: {s.items_fastrax}</span> : null}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    {s.pedido_ref || s.venta_numero ? (<>{s.pedido_ref ?? "Venta de caja"}{s.venta_numero ? <span className="block text-[11px] text-slate-400">Venta {s.venta_numero}</span> : null}</>) : <span className="text-slate-300">—</span>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{s.cantidad_items}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {montoMoneda(s.total, s.moneda)}
                    {equivGs(s.total, s.moneda, s.tipo_cambio) ? <span className="block text-[10px] font-normal text-slate-400">{equivGs(s.total, s.moneda, s.tipo_cambio)}</span> : null}
                  </td>
                  <td className="px-3 py-2"><span className={`rounded px-2 py-0.5 text-xs font-medium ${p.cls}`}>{p.label}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {viendo ? <DetallePago id={viendo} onClose={() => setViendo(null)} onCambio={refrescar} /> : null}
    </div>
  );
}

export function DetallePago({ id, onClose, onCambio }: { id: string; onClose: () => void; onCambio: () => void }) {
  const [o, setO] = useState<Detalle | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metodo, setMetodo] = useState("");
  const [referencia, setReferencia] = useState("");

  const cargar = useCallback(() => {
    apiFetch<Detalle>(`/api/v2/ordenes-compra/${id}`).then(setO).catch((e) => setError((e as Error).message));
  }, [id]);
  useEffect(() => { cargar(); }, [cargar]);

  const pendiente = o?.pago_estado !== "confirmado";
  // Contra entrega: una orden firme se puede recibir aunque el pago siga pendiente.
  // Compra de una venta: el stock ya lo movió la venta, así que no se recibe mercadería.
  const recibible = !(o as { de_venta?: boolean } | null)?.de_venta && (o?.estado === "pendiente" || o?.estado === "recibida_parcial");

  async function confirmar() {
    setBusy(true); setError(null);
    try {
      await apiFetch(`/api/v2/compras/por-pagar/${id}/confirmar`, { method: "POST", body: JSON.stringify({ metodo, referencia }) });
      onCambio();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      titulo={o ? `Orden ${o.numero_oc}` : "Orden de compra"}
      subtitulo={o ? `${o.proveedor_nombre ?? "Sin proveedor"}` : undefined}
      onClose={onClose}
      footer={o && (pendiente || recibible) ? (
        <>
          {recibible ? (
            <Link href={`/compras/nueva?oc=${o.id}`} className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold hover:brightness-95 max-sm:flex-1 ${pendiente ? "border border-slate-200 text-slate-700 hover:bg-slate-50" : "text-white"}`} style={pendiente ? undefined : { backgroundColor: TEAL }}>
              <PackageCheck className="h-4 w-4" /> Recibir mercadería
            </Link>
          ) : null}
          {pendiente ? (
            <button onClick={confirmar} disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white hover:brightness-95 disabled:opacity-40 max-sm:flex-[2] max-sm:px-3" style={{ backgroundColor: TEAL }}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />} Confirmar pago
            </button>
          ) : null}
        </>
      ) : undefined}
    >
      {!o ? (
        error ? <p className="text-sm text-rose-600">{error}</p> : <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50/80 p-4">
            <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${(PAGO[o.pago_estado] ?? PAGO.pendiente).cls}`}>{(PAGO[o.pago_estado] ?? PAGO.pendiente).label}</span>
            <div className="text-right">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Total a pagar (costo)</p>
              <p className="text-xl font-bold tabular-nums tracking-tight text-slate-900">{o.total ? montoMoneda(o.total, o.moneda) : "—"}</p>
              {equivGs(o.total, o.moneda, o.tipo_cambio) ? <p className="text-[11px] font-normal text-slate-400">{equivGs(o.total, o.moneda, o.tipo_cambio)}</p> : null}
            </div>
          </div>

          {o.venta_origen ? (
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Venta</p>
              <dl className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 text-sm">
                {([
                  ["Pedido", o.venta_origen.pedido_numero ? `#${o.venta_origen.pedido_numero}` : null],
                  ["Venta en caja", o.venta_origen.venta_numero ? `${o.venta_origen.venta_numero}${o.venta_origen.documento_venta ? ` · ${o.venta_origen.documento_venta === "factura" ? "Factura" : "Ticket"}` : ""}` : "Todavía no se cobró"],
                  ["Cliente", o.venta_origen.cliente],
                  ["Cédula / RUC", o.venta_origen.cliente_documento],
                  ["Teléfono", o.venta_origen.cliente_telefono],
                  ["Vendedor", o.venta_origen.vendedor ?? "Sin vendedor"],
                  ["Entrega", o.venta_origen.modalidad ? (o.venta_origen.modalidad === "delivery" ? "Delivery" : "Retira en el local") : null],
                ] as [string, string | null][]).filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="flex gap-3 px-3 py-2">
                    <dt className="w-36 shrink-0 text-slate-500">{k}</dt>
                    <dd className="min-w-0 flex-1 font-medium text-slate-800 [overflow-wrap:anywhere]">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          {(o.items ?? []).some((l) => l.es_fastrax) ? (() => {
            const ftx = (o.items ?? []).filter((l) => l.es_fastrax);
            const otros = (o.items ?? []).filter((l) => !l.es_fastrax);
            const suma = (ls: ItemDetalle[]) => ls.reduce((t, l) => t + Number(l.cantidad) * Number(l.costo_unitario), 0);
            const fx = o.venta_origen?.fastrax ?? null;
            return (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/60 px-4 py-3">
                <p className="text-sm font-semibold text-amber-900">A pagar a Fastrax: {gsTxt(suma(ftx))} <span className="font-normal text-amber-800">· {ftx.length} {ftx.length === 1 ? "producto" : "productos"}</span></p>
                <p className="mt-0.5 text-xs text-amber-800">
                  {fx ? (fx.estado === "enviado" ? `Pedido Fastrax Nº ${fx.pedido_id ?? "—"}${fx.sit && SIT_FASTRAX[fx.sit] ? ` · ${SIT_FASTRAX[fx.sit]}` : ""}${fx.codigo ? ` · código ${fx.codigo}` : ""}` : fx.estado === "error" ? "El pedido a Fastrax NO se envió: avisá al vendedor." : "El pedido a Fastrax se está enviando.") : "Sin pedido enviado a Fastrax por el sistema."}
                </p>
                {otros.length ? <p className="mt-1 text-xs text-slate-600">Otros productos (proveedor por definir): {gsTxt(suma(otros))} · {otros.length}</p> : null}
              </div>
            );
          })() : null}

          {(o.items ?? []).some((l) => l.es_fastrax) || /fastrax/i.test(o.proveedor_nombre ?? "") ? (
            <DatosTransferencia proveedor="Fastrax"
              monto={((o.items ?? []).some((l) => l.es_fastrax) ? (o.items ?? []).filter((l) => l.es_fastrax) : (o.items ?? [])).reduce((t, l) => t + Number(l.cantidad) * Number(l.costo_unitario), 0)} />
          ) : null}

          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Productos ({(o.items ?? []).length})</p>
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
              {(o.items ?? []).map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-3 py-2.5">
                  <MiniaturaProducto url={l.imagen_url} nombre={l.producto_nombre} clase="h-10 w-10" />
                  <span className="min-w-0 flex-1 text-sm text-slate-700 [overflow-wrap:anywhere]">
                    {l.producto_nombre}
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                      {l.producto_sku ? <span>Código {l.producto_sku}</span> : null}
                      {l.es_fastrax
                        ? <span className="rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200">Fastrax</span>
                        : <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-500">Proveedor por definir</span>}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-[11px] tabular-nums text-slate-500">{Number(l.cantidad).toLocaleString("es-PY")} × {montoMoneda(l.costo_unitario, o.moneda)}</span>
                </li>
              ))}
            </ul>
          </div>

          {pendiente ? (
            <div className="space-y-3 rounded-2xl border border-slate-200 p-4">
              <p className="text-sm font-semibold text-slate-800">Datos del pago <span className="font-normal text-slate-400">(opcional)</span></p>
              <div>
                <label className="text-[11px] font-medium text-slate-500">Método</label>
                <div className="mt-0.5"><Select value={metodo} onChange={setMetodo} minWidth={200} options={METODOS} /></div>
              </div>
              <div>
                <label className="text-[11px] font-medium text-slate-500">Referencia / comprobante</label>
                <input value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={120} placeholder="Ej: transferencia 00123"
                  className="mt-0.5 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[var(--brand)] focus:ring-4 focus:ring-[var(--brand-100)]" />
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-4 py-3">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-800"><BadgeCheck className="h-4 w-4" /> Pago confirmado</p>
              <p className="mt-0.5 text-xs text-emerald-700">
                {[o.pago_metodo, o.pago_referencia].filter(Boolean).join(" · ") || "Sin datos del pago"}
                {o.pago_confirmado_at ? ` · ${new Date(o.pago_confirmado_at).toLocaleDateString("es-PY")}` : ""}
              </p>
            </div>
          )}

          {o.observacion ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/60 px-4 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">Observación</p>
              <p className="mt-0.5 whitespace-pre-wrap text-sm text-slate-700">{o.observacion}</p>
            </div>
          ) : null}

          {error ? (
            <div className="flex items-start justify-between gap-2 rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700">
              <span className="min-w-0 [overflow-wrap:anywhere]">{error}</span>
              <button onClick={() => setError(null)} aria-label="Cerrar" className="inline-flex shrink-0 items-center justify-center"><X className="h-3.5 w-3.5" /></button>
            </div>
          ) : null}
        </div>
      )}
    </Drawer>
  );
}
