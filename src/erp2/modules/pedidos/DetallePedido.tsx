"use client";

/** Panel de detalle de un pedido: ítems, totales, cliente, entrega, historial y acciones. */
import { useCallback, useEffect, useState } from "react";
import { FotoProducto } from "@/erp2/modules/pedidos/FotoProducto";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Pencil, AlertTriangle, CalendarDays, CheckCircle2, CreditCard, Globe, Loader2, MapPin, MessageCircle, PackagePlus, Phone, Receipt, RefreshCw, Store, Truck, Bike } from "lucide-react";
import { Drawer } from "@/erp2/components/Drawer";
import { ALTO_MAX_MODAL, CapaModal } from "@/erp2/components/CapaModal";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { clienteConfig } from "@/erp2/cliente.config";
import { ACCION_ESTADO, ESTADOS_ENTREGA, estadoPedido, fechaCorta, fechaHora, gs, mapsUrl, telIntl, type EstadoEntrega } from "./comun";

const TEAL = clienteConfig.color;

type Item = { id: string; producto_nombre: string; sku: string | null; cantidad: number; precio_unitario: number; subtotal: number; apto_delivery_rapido: boolean; stock_actual: number; foto?: string | null };
type Evento = { id: string; estado: string; detalle: string | null; usuario_nombre: string | null; created_at: string };
type Pedido = {
  id: string; numero: number; origen: "web" | "erp"; codigo_web: string | null; estado: string; cliente_nombre: string;
  cliente_telefono: string | null; cliente_email: string | null; cliente_documento: string | null; modalidad: "retiro" | "delivery";
  direccion: string | null; ciudad: string | null; zona_nombre: string | null; referencia: string | null; fecha_entrega: string | null;
  costo_envio: number; subtotal: number; total: number; metodo_pago: string | null; cobrar_al_entregar: boolean;
  observaciones: string | null; motivo_cancelacion: string | null; usuario_nombre: string | null; created_at: string;
  items: Item[]; eventos: Evento[];
  entrega: { estado: EstadoEntrega; fecha: string | null; repartidor_nombre: string | null; intentos: number; motivo_no_entrega: string | null; cobrado_monto: number | null; cobrado_metodo: string | null } | null;
  orden_compra: { id: string; numero: string; estado: string } | null;
  fastrax: { estado: "pendiente" | "enviado" | "error"; codigo: string; fastrax_pedido_id: number | null; sit_fastrax: number | null; ultimo_error: string | null; solicitado_nombre: string | null; solicitado_at: string; enviado_at: string | null } | null;
  productos_fastrax: number;
  presupuesto: { id: string; numero: number } | null;
  vendedor_nombre: string | null;
  comision: { vendedor_nombre: string; monto: number; base: number } | null;
  transiciones: string[];
  puede_pedir_proveedor: boolean;
  puede_cobrar: boolean;
  fastrax_caido?: boolean;
  puede_editar: boolean;
  falta_pedir_fastrax: boolean;
  venta_id: string | null;
};

/** Estados del pedido en Fastrax (campo `sit` de su API). */
const SIT_FASTRAX: Record<number, string> = { 1: "Emitido", 2: "Borrado", 3: "Pagado", 4: "Separando", 5: "Separado", 6: "Expedido", 7: "Entregado", 8: "En garantía (RMA)", 9: "Devuelto" };

export function DetallePedido({ id, onClose, onCambio }: { id: string; onClose: () => void; onCambio: () => void }) {
  const router = useRouter();
  const [p, setP] = useState<Pedido | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [cancelando, setCancelando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [editFecha, setEditFecha] = useState<string | null>(null);
  const [confirmarFtx, setConfirmarFtx] = useState(false);
  const [confirmarListo, setConfirmarListo] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setP(await apiFetch<Pedido>(`/api/pedidos/${id}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el pedido");
    }
  }, [id]);
  useEffect(() => { void cargar(); }, [cargar]);
  // Mientras el envío a Fastrax está en cola, se vuelve a mirar cada 5 s (el worker lo manda dentro del minuto).
  const enCola = p?.fastrax?.estado === "pendiente";
  useEffect(() => {
    if (!enCola) return;
    const t = setInterval(() => void cargar(), 5000);
    return () => clearInterval(t);
  }, [enCola, cargar]);

  async function accion(clave: string, fn: () => Promise<unknown>) {
    setOcupado(clave);
    setError(null);
    try {
      await fn();
      await cargar();
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar");
    } finally {
      setOcupado(null);
    }
  }

  const cambiar = (estado: string, extra: Record<string, unknown> = {}) =>
    accion(estado, () => apiFetch(`/api/pedidos/${id}/estado`, { method: "POST", body: JSON.stringify({ estado, ...extra }) }));

  const e = p ? estadoPedido(p.estado, p.modalidad) : null;
  const tel = telIntl(p?.cliente_telefono);

  const footer = p ? (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {cancelando ? (
        <>
          <input autoFocus value={motivo} onChange={(ev) => setMotivo(ev.target.value)} placeholder="Motivo de la cancelación"
            className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-slate-400" />
          {p.fastrax?.estado === "enviado" ? <p className="w-full text-xs font-medium text-rose-700">Ojo: este pedido ya se envió a Fastrax (Nº {p.fastrax.fastrax_pedido_id ?? "—"}). Cancelarlo acá no lo anula en Fastrax.</p> : null}
          <button type="button" onClick={() => setCancelando(false)} className="rounded-xl px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">Volver</button>
          <button type="button" disabled={!motivo.trim() || !!ocupado}
            onClick={() => void cambiar("cancelado", { motivo: motivo.trim() }).then(() => setCancelando(false))}
            className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Cancelar pedido</button>
        </>
      ) : (
        <>
          {p.transiciones.includes("cancelado") ? (
            <button type="button" onClick={() => setCancelando(true)} className="mr-auto rounded-xl px-3 py-2 text-sm font-medium text-rose-600 hover:bg-rose-50">Cancelar</button>
          ) : null}
          {p.puede_editar ? (
            <Link href={`/ventas/pedidos/nuevo?editar=${encodeURIComponent(p.id)}`}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300">
              <Pencil className="h-4 w-4" /> Editar
            </Link>
          ) : null}
          {p.puede_pedir_proveedor ? (
            <button type="button" disabled={!!ocupado}
              onClick={() => setConfirmarFtx(true)}
              className="order-last inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-50" style={{ backgroundColor: TEAL }}>
              {ocupado === "ftx" ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />} Pedir a Fastrax
            </button>
          ) : null}
          {p.transiciones.filter((t) => t !== "cancelado" && t !== "pedido_proveedor").map((t) => t === "listo" && (p.falta_pedir_fastrax || p.modalidad === "retiro") ? null : t === "listo" && p.puede_cobrar ? (
            <button key={t} type="button" disabled={!!ocupado} onClick={() => void cambiar(t)} title={p.modalidad === "retiro" ? "Lo deja en la lista de Caja para que lo cobre el cajero" : "Listo para que salga el repartidor"}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300 disabled:opacity-50">
              {ocupado === t ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {p.modalidad === "retiro" ? "Enviar a caja" : "Marcar listo"}
            </button>
          ) : t === "entregado" && p.modalidad === "retiro" ? null : (
            <button key={t} type="button" disabled={!!ocupado} onClick={() => void cambiar(t)}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-50" style={{ backgroundColor: TEAL }}>
              {ocupado === t ? <Loader2 className="h-4 w-4 animate-spin" /> : t === "listo" && p.modalidad === "retiro" ? <Receipt className="h-4 w-4" /> : null} {t === "listo" && p.modalidad === "retiro" ? "Enviar a caja" : ACCION_ESTADO[t] ?? t}
            </button>
          ))}
          {p.fastrax_caido ? (
            <p className="order-first w-full rounded-lg bg-amber-50 px-3 py-2 text-right text-xs font-medium text-amber-800">
              Fastrax no está respondiendo: por ahora se puede cobrar sin pedirlo por el sistema. Avisá para que se pida a Fastrax por otro medio.
            </p>
          ) : null}
          {p.falta_pedir_fastrax && p.puede_pedir_proveedor ? (
            <p className="order-first w-full text-right text-xs font-medium text-amber-700">Tiene productos de Fastrax: pedilos a Fastrax para poder cobrarlo.</p>
          ) : null}
          {p.puede_cobrar ? (
            <button type="button" disabled={!!ocupado} onClick={() => router.push(`/caja/nueva?pedido_venta=${encodeURIComponent(p.id)}`)}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-50" style={{ backgroundColor: TEAL }}>
              <Receipt className="h-4 w-4" /> Cobrar en caja
            </button>
          ) : null}
          {p.modalidad === "delivery" && p.estado === "listo" ? (
            <p className="w-full text-right text-xs text-slate-500">{p.venta_id ? "Ya está cobrado. " : "Se puede cobrar ahora o cuando se entregue. "}La entrega se marca desde Deliverys o el repartidor.</p>
          ) : null}
        </>
      )}
    </div>
  ) : null;

  return (
    <Drawer titulo={p ? `Pedido #${p.numero}` : "Pedido"} subtitulo={p ? `${p.origen === "web" ? "Web" : "Sistema"} · ${fechaHora(p.created_at)}` : undefined} onClose={onClose} footer={footer}>
      {error ? <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
      {confirmarListo && p ? (
        <CapaModal z="z-[120]" onClose={() => setConfirmarListo(false)}>
          <div className={`flex w-full max-w-md flex-col rounded-2xl bg-white shadow-xl ${ALTO_MAX_MODAL}`}>
            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 py-4">
              <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900"><AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" /> Este pedido todavía no se pidió a Fastrax</h3>
              <p className="text-sm text-slate-600">Tiene productos de Fastrax. Marcalo listo solo si ya los tenés en el local (por ejemplo, porque los compraste por el sitio de Fastrax).</p>
              <p className="text-sm text-slate-500">Si después hace falta, vas a poder pedirlos a Fastrax desde acá mientras el pedido no esté cobrado.</p>
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-3">
              <button type="button" onClick={() => setConfirmarListo(false)} className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Volver</button>
              <button type="button" disabled={!!ocupado} onClick={() => { setConfirmarListo(false); void cambiar("listo"); }}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300 disabled:opacity-50">{p.modalidad === "retiro" ? "Sí, ya los tengo: enviar a caja" : "Sí, ya los tengo: marcar listo"}</button>
              <button type="button" disabled={!!ocupado} onClick={() => { setConfirmarListo(false); setConfirmarFtx(true); }}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ backgroundColor: TEAL }}>
                <PackagePlus className="h-4 w-4" /> Pedir a Fastrax
              </button>
            </div>
          </div>
        </CapaModal>
      ) : null}
      {confirmarFtx && p ? (
        <CapaModal z="z-[120]" onClose={() => setConfirmarFtx(false)}>
          <div className={`flex w-full max-w-lg flex-col rounded-2xl bg-white shadow-xl ${ALTO_MAX_MODAL}`}>
            <div className="shrink-0 border-b border-slate-100 px-5 py-4">
              <h3 className="text-base font-semibold text-slate-900">Pedir a Fastrax el pedido #{p.numero}</h3>
              <p className="mt-0.5 text-sm text-slate-500">Es un pedido real al proveedor. Revisá los productos antes de enviarlo.</p>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {p.items.filter((i) => /^\d+$/.test((i.sku ?? "").trim())).map((i) => (
                  <li key={i.id} className="flex items-center gap-3 px-3 py-2.5">
                    <FotoProducto src={i.foto} alt={i.producto_nombre} size={44} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium leading-snug text-slate-800">{i.producto_nombre}</p>
                      <p className="text-xs text-slate-400">Código {i.sku} · {i.stock_actual > 0 ? `Fastrax Asunción tiene ${i.stock_actual}` : "sin stock en Fastrax Asunción"}</p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-sm font-semibold tabular-nums text-slate-800">× {i.cantidad}</span>
                  </li>
                ))}
              </ul>
              {p.items.some((i) => /^\d+$/.test((i.sku ?? "").trim()) && i.stock_actual < i.cantidad) ? (
                <p className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Hay productos con menos stock en Fastrax Asunción que lo pedido (el de la otra sucursal no lo vemos): Fastrax puede rechazar el pedido.</p>
              ) : null}
              {p.items.some((i) => !/^\d+$/.test((i.sku ?? "").trim())) ? (
                <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-600">Los demás productos del pedido son de stock propio y no se piden a Fastrax.</p>
              ) : null}
              <p className="text-sm text-slate-600">Al confirmar: se crea la orden de compra a Fastrax, el pedido pasa a “Pedido al proveedor” y en menos de un minuto vas a ver acá el número de pedido de Fastrax.</p>
            </div>
            <div className="flex shrink-0 justify-end gap-2 border-t border-slate-100 px-5 py-3">
              <button type="button" onClick={() => setConfirmarFtx(false)} className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Volver</button>
              <button type="button" disabled={!!ocupado}
                onClick={() => { setConfirmarFtx(false); void accion("ftx", () => apiFetch(`/api/pedidos/${id}/pedir-proveedor`, { method: "POST" })); }}
                className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ backgroundColor: TEAL }}>
                <PackagePlus className="h-4 w-4" /> Sí, enviar a Fastrax
              </button>
            </div>
          </div>
        </CapaModal>
      ) : null}
      {!p ? (
        <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
      ) : (
        <div className="space-y-5">
          {/* Estado, de un vistazo (el total va al final, debajo de los productos) */}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${e!.cls}`}>{e!.label}</span>
              {p.origen === "web" ? <span className="inline-flex items-center gap-1 text-xs text-violet-700"><Globe className="h-3.5 w-3.5" /> {p.codigo_web}</span> : null}
              {p.presupuesto ? <Link href={`/ventas/presupuestos?presupuesto=${p.presupuesto.id}`} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-200">Del presupuesto #{p.presupuesto.numero}</Link> : null}
              {p.venta_id && p.estado !== "facturado" && p.estado !== "cancelado" ? <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">Ya cobrado · falta entregar</span> : null}
              {p.orden_compra ? <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">Orden de compra {p.orden_compra.numero} ({p.orden_compra.estado})</span> : null}
            </div>
            <p className="mt-2 text-sm text-slate-600">
              Vendedor: <span className="font-medium text-slate-800">{p.vendedor_nombre ?? "sin vendedor"}</span>
              {p.comision ? <span className="font-medium text-emerald-700"> · comisión ganada {gs(p.comision.monto)}</span>
                : !p.vendedor_nombre ? <span className="text-slate-400"> · si lo cobra un vendedor, la comisión es suya</span>
                : !p.venta_id && p.estado !== "cancelado" ? <span className="text-slate-400"> · gana la comisión cuando se cobre en caja</span> : null}
            </p>
          </div>
          {p.motivo_cancelacion ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">Motivo: {p.motivo_cancelacion}</p> : null}

          {/* Pedido a Fastrax: en cola, enviado (con su número y estado) o con error */}
          {p.fastrax ? (
            <section className={`rounded-2xl border px-4 py-3 ${p.fastrax.estado === "error" ? "border-rose-200 bg-rose-50" : p.fastrax.estado === "enviado" ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/70"}`}>
              <div className="flex flex-wrap items-start gap-3">
                {p.fastrax.estado === "pendiente" ? <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-amber-600" />
                  : p.fastrax.estado === "enviado" ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                  : <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />}
                <div className="min-w-0 flex-1 text-sm">
                  {p.fastrax.estado === "pendiente" ? (
                    <>
                      <p className="font-semibold text-amber-900">Enviando el pedido a Fastrax…</p>
                      <p className="text-amber-800">Tarda menos de un minuto. Esta pantalla se actualiza sola.</p>
                    </>
                  ) : p.fastrax.estado === "enviado" ? (
                    <>
                      <p className="font-semibold text-emerald-900">Pedido Fastrax Nº {p.fastrax.fastrax_pedido_id ?? "—"}</p>
                      <p className="text-emerald-800">
                        Estado en Fastrax: <span className="font-semibold">{p.fastrax.sit_fastrax ? (SIT_FASTRAX[p.fastrax.sit_fastrax] ?? p.fastrax.sit_fastrax) : "Emitido"}</span>
                        {p.fastrax.enviado_at ? ` · enviado el ${fechaHora(p.fastrax.enviado_at)}` : ""}{p.fastrax.solicitado_nombre ? ` por ${p.fastrax.solicitado_nombre}` : ""}
                      </p>
                      {p.estado === "cancelado" && p.fastrax.sit_fastrax !== 2 ? (
                        <p className="mt-1 font-medium text-rose-700">Este pedido está cancelado acá, pero sigue hecho en Fastrax: pedile a Fastrax que lo anule.</p>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <p className="font-semibold text-rose-800">No se pudo enviar a Fastrax</p>
                      <p className="text-rose-700">{p.fastrax.ultimo_error ?? "Error sin detalle"}</p>
                    </>
                  )}
                  <p className="mt-0.5 text-xs text-slate-500">Código del pedido en Fastrax: {p.fastrax.codigo}</p>
                </div>
                {p.fastrax.estado === "error" && p.estado !== "cancelado" ? (
                  <button type="button" disabled={!!ocupado}
                    onClick={() => void accion("ftx-re", () => apiFetch(`/api/pedidos/${id}/reintentar-fastrax`, { method: "POST" }))}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-sm font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50">
                    {ocupado === "ftx-re" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Reintentar envío
                  </button>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* Cliente */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Cliente</h3>
            <div className="rounded-2xl border border-slate-200 p-4">
              <p className="font-semibold text-slate-900">{p.cliente_nombre}</p>
              {p.cliente_documento || p.cliente_email ? (
                <p className="mt-0.5 text-sm text-slate-500">{[p.cliente_documento ? `Documento ${p.cliente_documento}` : "", p.cliente_email ?? ""].filter(Boolean).join(" · ")}</p>
              ) : null}
              {p.cliente_telefono ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <a href={`tel:+${tel}`} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"><Phone className="h-4 w-4 text-slate-400" /> {p.cliente_telefono}</a>
                  <a href={`https://wa.me/${tel}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-100"><MessageCircle className="h-4 w-4" /> Escribir por WhatsApp</a>
                </div>
              ) : <p className="mt-1 text-sm text-slate-400">Sin teléfono cargado</p>}
            </div>
          </section>

          {/* Entrega y pago */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Entrega y pago</h3>
            <dl className="divide-y divide-slate-100 rounded-2xl border border-slate-200 text-sm">
              <div className="flex items-start gap-3 px-4 py-3">
                {p.modalidad === "retiro" ? <Store className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" /> : <Truck className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />}
                <dt className="w-24 shrink-0 text-slate-500">Modalidad</dt>
                <dd className="min-w-0 flex-1 text-slate-800">
                  {p.modalidad === "retiro" ? "Retira en el local" : (
                    <div className="space-y-1">
                      <p className="font-medium">Delivery · {p.zona_nombre ?? "sin zona"}</p>
                      <a href={mapsUrl(p.direccion, p.ciudad)} target="_blank" rel="noreferrer" className="inline-flex items-start gap-1 hover:underline">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" /> {p.direccion}{p.ciudad ? `, ${p.ciudad}` : ""}
                      </a>
                      {p.referencia ? <p className="text-slate-500">Referencia: {p.referencia}</p> : null}
                      {p.entrega ? (
                        <p className="flex flex-wrap items-center gap-2 pt-1">
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ${ESTADOS_ENTREGA[p.entrega.estado].cls}`}>{ESTADOS_ENTREGA[p.entrega.estado].label}</span>
                          {p.entrega.repartidor_nombre ? <span className="text-slate-600">{p.entrega.repartidor_nombre}</span> : null}
                          {p.entrega.intentos > 0 ? <span className="text-xs text-rose-600">{p.entrega.intentos} intento(s) fallido(s){p.entrega.motivo_no_entrega ? `: ${p.entrega.motivo_no_entrega}` : ""}</span> : null}
                          {p.entrega.cobrado_monto !== null ? <span className="text-xs text-emerald-700">Cobrado {gs(p.entrega.cobrado_monto)} ({p.entrega.cobrado_metodo})</span> : null}
                        </p>
                      ) : null}
                    </div>
                  )}
                </dd>
              </div>
              <div className="flex items-center gap-3 px-4 py-3">
                <CalendarDays className="h-4 w-4 shrink-0 text-slate-400" />
                <dt className="w-24 shrink-0 text-slate-500">Fecha</dt>
                <dd className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  {editFecha !== null ? (
                    <>
                      <input type="date" value={editFecha} onChange={(ev) => setEditFecha(ev.target.value)} className="rounded-lg border border-slate-200 px-2 py-1 text-sm" />
                      <button type="button" disabled={!!ocupado} className="rounded-lg px-2 py-1 text-sm font-semibold" style={{ color: TEAL }}
                        onClick={() => void accion("fecha", () => apiFetch(`/api/pedidos/${id}`, { method: "PATCH", body: JSON.stringify({ fecha_entrega: editFecha || null }) })).then(() => setEditFecha(null))}>
                        Guardar
                      </button>
                      <button type="button" className="text-sm text-slate-500" onClick={() => setEditFecha(null)}>Cancelar</button>
                    </>
                  ) : (
                    <>
                      <span className={p.fecha_entrega ? "font-medium text-slate-800" : "text-slate-400"}>{p.fecha_entrega ? fechaCorta(p.fecha_entrega) : "Sin fecha definida"}</span>
                      {!["entregado", "facturado", "cancelado"].includes(p.estado) ? (
                        <button type="button" className="rounded-lg border border-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-600 hover:bg-slate-50" onClick={() => setEditFecha(p.fecha_entrega ?? "")}>{p.fecha_entrega ? "Cambiar fecha" : "Definir fecha"}</button>
                      ) : null}
                    </>
                  )}
                </dd>
              </div>
              <div className="flex items-center gap-3 px-4 py-3">
                <CreditCard className="h-4 w-4 shrink-0 text-slate-400" />
                <dt className="w-24 shrink-0 text-slate-500">Pago</dt>
                <dd className="min-w-0 flex-1 text-slate-800">{p.metodo_pago ?? "Sin definir"}{p.cobrar_al_entregar ? " · se cobra al entregar" : ""}</dd>
              </div>
            </dl>
          </section>

          {p.observaciones ? (
            <section>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Observaciones</h3>
              <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{p.observaciones}</p>
            </section>
          ) : null}

          {/* Productos */}
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Productos ({p.items.length})</h3>
            <div className="overflow-hidden rounded-2xl border border-slate-200">
              <ul className="divide-y divide-slate-100">
                {p.items.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 px-4 py-3">
                    <FotoProducto src={i.foto} alt={i.producto_nombre} size={64} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium leading-snug text-slate-800">{i.producto_nombre}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                        <span>Código {i.sku ?? "—"}</span>
                        <span className={`rounded-full px-2 py-0.5 font-semibold ${i.stock_actual >= i.cantidad ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-600"}`}>
                          {i.stock_actual > 0 ? `Stock ${i.stock_actual}` : "Sin stock"}
                        </span>
                        {i.apto_delivery_rapido ? <span className="inline-flex items-center gap-0.5 text-amber-700"><Bike className="h-3 w-3" /> moto</span> : null}
                      </p>
                    </div>
                    <div className="shrink-0 whitespace-nowrap text-right">
                      <p className="text-sm font-semibold tabular-nums text-slate-900">{gs(i.subtotal)}</p>
                      <p className="text-xs tabular-nums text-slate-500">{i.cantidad} × {gs(i.precio_unitario)}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="space-y-1.5 border-t border-slate-200 bg-slate-50 px-4 py-3 text-sm">
                <Linea l="Subtotal" v={gs(p.subtotal)} />
                {p.modalidad === "delivery" ? <Linea l="Envío" v={gs(p.costo_envio)} /> : null}
                <div className="flex items-baseline justify-between border-t border-slate-200 pt-2">
                  <span className="text-base font-semibold text-slate-900">Total</span>
                  <span className="text-2xl font-bold tabular-nums text-slate-900">{gs(p.total)}</span>
                </div>
              </div>
            </div>
          </section>

          {/* Historial plegado: se abre al tocarlo, para que no ocupe lugar cuando es largo. */}
          <details className="group rounded-2xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Historial</span>
                <span className="ml-2 rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600">{p.eventos.length}</span>
                {p.eventos.length ? <span className="mt-0.5 block truncate text-xs text-slate-400">Último: {estadoPedido(p.eventos[p.eventos.length - 1].estado, p.modalidad).label} · {fechaHora(p.eventos[p.eventos.length - 1].created_at)}</span> : null}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-slate-600">
                <span className="group-open:hidden">Ver</span><span className="hidden group-open:inline">Ocultar</span>
                <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
              </span>
            </summary>
            <ol className="relative mx-4 mb-4 ml-5 space-y-3 border-l-2 border-slate-100 pl-5">
              {p.eventos.map((ev) => (
                <li key={ev.id} className="relative text-sm">
                  <span className="absolute -left-[27px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white" style={{ backgroundColor: TEAL }} />
                  <p><span className="font-medium text-slate-800">{estadoPedido(ev.estado, p.modalidad).label}</span>{ev.detalle ? <span className="text-slate-600"> — {ev.detalle}</span> : null}</p>
                  <p className="text-xs text-slate-400">{fechaHora(ev.created_at)}{ev.usuario_nombre ? ` · ${ev.usuario_nombre}` : ""}</p>
                </li>
              ))}
            </ol>
          </details>
        </div>
      )}
    </Drawer>
  );
}

function Linea({ l, v, fuerte }: { l: string; v: string; fuerte?: boolean }) {
  return (
    <div className={`flex justify-between ${fuerte ? "text-base font-semibold text-slate-900" : "text-slate-600"}`}>
      <span>{l}</span><span className="tabular-nums">{v}</span>
    </div>
  );
}
