"use client";

/**
 * /ventas/pedidos — bandeja de pedidos de venta (web del Market + cargados en el sistema).
 * Lista con chips por estado, buscador y refresco automático; el detalle se abre en un panel.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ChevronRight, FileText, Globe, Loader2, Monitor, Plus, RefreshCw, Search, ShoppingBag, Store, Truck } from "lucide-react";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { clienteConfig } from "@/erp2/cliente.config";
import { ESTADOS_PEDIDO, estadoPedido, fechaCorta, fechaHora, gs } from "@/erp2/modules/pedidos/comun";
import { DetallePedido } from "@/erp2/modules/pedidos/DetallePedido";
import { FotoProducto } from "@/erp2/modules/pedidos/FotoProducto";

const TEAL = clienteConfig.color;

type Fila = {
  id: string; numero: number; origen: "web" | "erp"; codigo_web: string | null; estado: string; cliente_nombre: string;
  cliente_telefono: string | null; modalidad: "retiro" | "delivery"; zona_nombre: string | null; fecha_entrega: string | null;
  total: number; items: number; fotos: string[] | null; primer_producto: string | null; created_at: string; entrega_estado: string | null; repartidor_nombre: string | null;
  fastrax_estado: "pendiente" | "enviado" | "error" | null; fastrax_pedido_id: number | null; fastrax_sit: number | null; fastrax_error: string | null; fastrax_caido?: boolean; falta_pedir_fastrax: boolean;
};

/** Estados del pedido en Fastrax (campo `sit` de su API). */
const SIT_FASTRAX: Record<number, string> = { 1: "Emitido", 2: "Borrado", 3: "Pagado", 4: "Separando", 5: "Separado", 6: "Expedido", 7: "Entregado", 8: "En garantía", 9: "Devuelto" };

/** Cómo está el envío a Fastrax de esa fila (null si el pedido no lleva productos de Fastrax). */
function fastraxFila(p: Fila): { texto: string; detalle?: string; cls: string; ayuda: string } | null {
  const n = p.fastrax_pedido_id ? `Nº ${p.fastrax_pedido_id}` : undefined;
  if (p.fastrax_estado === "enviado" && p.fastrax_sit === 2) return { texto: "Borrado en Fastrax", detalle: n, cls: "bg-slate-100 text-slate-600 ring-slate-200", ayuda: "El pedido se borró en Fastrax" };
  if (p.fastrax_estado === "enviado") return { texto: `Enviado${p.fastrax_sit && SIT_FASTRAX[p.fastrax_sit] ? ` · ${SIT_FASTRAX[p.fastrax_sit]}` : ""}`, detalle: n, cls: "bg-emerald-50 text-emerald-700 ring-emerald-200", ayuda: "Fastrax recibió el pedido" };
  if (p.fastrax_estado === "error") return { texto: "No se envió", detalle: "Abrí el pedido y reintentá", cls: "bg-rose-50 text-rose-700 ring-rose-200", ayuda: p.fastrax_error ?? "Abrí el pedido y reintentá el envío" };
  if (p.fastrax_estado === "pendiente") return { texto: "Enviando…", cls: "bg-sky-50 text-sky-700 ring-sky-200", ayuda: "Se manda dentro del minuto" };
  if (p.fastrax_caido) return { texto: "Sin pedir", detalle: "Fastrax no responde", cls: "bg-slate-100 text-slate-600 ring-slate-200", ayuda: "La API de Fastrax no está respondiendo: por ahora se puede cobrar sin pedirlo por el sistema" };
  if (p.falta_pedir_fastrax) return { texto: "Falta pedir", detalle: "No se puede cobrar", cls: "bg-amber-50 text-amber-800 ring-amber-200", ayuda: "Tiene productos de Fastrax y todavía no se pidieron: no se puede cobrar" };
  return null;
}
type Resp = { pedidos: Fila[]; conteo: Record<string, number> };

export default function Pedidos() {
  const [estado, setEstado] = useState<string>("");
  const [origen, setOrigen] = useState<string>("");
  const [texto, setTexto] = useState("");
  const [buscar, setBuscar] = useState("");
  const [data, setData] = useState<Resp | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  // ?pedido=<id> (desde Caja → "Pedidos por cobrar"): abre ese pedido al entrar.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("pedido");
    if (id) setAbierto(id);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setBuscar(texto.trim()), 300);
    return () => clearTimeout(t);
  }, [texto]);

  const cargar = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    try {
      const s = new URLSearchParams();
      if (estado) s.set("estado", estado);
      if (origen) s.set("origen", origen);
      if (buscar) s.set("q", buscar);
      setData(await apiFetch<Resp>(`/api/pedidos?${s}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar los pedidos");
    } finally {
      setCargando(false);
    }
  }, [estado, origen, buscar]);

  useEffect(() => { void cargar(); }, [cargar]);
  // Los pedidos de la web entran solos: se refresca cada 30 s.
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") void cargar(true); }, 30_000);
    return () => clearInterval(t);
  }, [cargar]);

  const conteo = data?.conteo ?? {};
  const totalTodos = Object.values(conteo).reduce((s, n) => s + n, 0);
  const activos = (conteo.nuevo ?? 0) + (conteo.confirmado ?? 0) + (conteo.pedido_proveedor ?? 0) + (conteo.listo ?? 0);

  return (
    <div className="space-y-5 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: TEAL }}>Ventas</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Pedidos</h1>
          <p className="mt-1 text-[13px] text-slate-500 sm:text-sm">
            Los de la web y los cargados acá. {activos > 0 ? <strong className="text-slate-700">{activos} en curso.</strong> : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/ventas/presupuestos" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300">
            <FileText className="h-4 w-4" /> Presupuestos
          </Link>
          <Link href="/ventas/deliverys" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300">
            <Truck className="h-4 w-4" /> Deliverys
          </Link>
          <Link href="/ventas/pedidos/nuevo" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm" style={{ backgroundColor: TEAL }}>
            <Plus className="h-4 w-4" /> Nuevo pedido
          </Link>
        </div>
      </header>

      <div className="flex flex-wrap gap-2">
        <Chip activo={estado === ""} onClick={() => setEstado("")} label="Todos" n={totalTodos} />
        {ESTADOS_PEDIDO.map((e) => (
          <Chip key={e.key} activo={estado === e.key} onClick={() => setEstado(e.key)} label={e.label} n={conteo[e.key] ?? 0} />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar por cliente, teléfono, número o código web"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-slate-400" />
        </div>
        {/* De dónde vino el pedido: tres botones a la vista (sin desplegable). */}
        <div role="group" aria-label="Origen del pedido" className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
          {([["", "Todos", null], ["web", "Web", Globe], ["erp", "Sistema", Monitor]] as const).map(([valor, texto, Icono]) => (
            <button key={valor} type="button" aria-pressed={origen === valor} onClick={() => setOrigen(valor)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${origen === valor ? "text-white shadow-sm" : "text-slate-600 hover:bg-slate-100"}`}
              style={origen === valor ? { backgroundColor: TEAL } : undefined}>
              {Icono ? <Icono className="h-3.5 w-3.5" /> : null} {texto}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => void cargar()} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:border-slate-300" title="Actualizar">
          <RefreshCw className={`h-4 w-4 ${cargando ? "animate-spin" : ""}`} />
        </button>
      </div>

      {error ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}

      {cargando && !data ? (
        <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
      ) : !data || data.pedidos.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: `${TEAL}14`, color: TEAL }}><ShoppingBag className="h-7 w-7" /></span>
          <h2 className="mt-4 text-base font-semibold text-slate-900">No hay pedidos {estado ? `en "${estadoPedido(estado).label}"` : "todavía"}</h2>
          <p className="mt-1 max-w-xs text-sm text-slate-500">Los pedidos de la web aparecen acá solos. También podés cargar uno a mano.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1060px] text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Pedido</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Productos</th>
                  <th className="px-4 py-3">Entrega</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Envío a Fastrax</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="w-8 px-2 py-3" aria-hidden />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.pedidos.map((p) => {
                  const e = estadoPedido(p.estado, p.modalidad);
                  const fx = fastraxFila(p);
                  return (
                    <tr key={p.id} onClick={() => setAbierto(p.id)} className="group cursor-pointer align-middle hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <div className="flex items-center gap-2">
                          <span className="text-base font-semibold text-slate-900">#{p.numero}</span>
                          {p.origen === "web" ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 ring-1 ring-violet-200" title="Entró por la tienda web"><Globe className="h-3 w-3" /> Web</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200" title="Cargado en el sistema"><Monitor className="h-3 w-3" /> Sistema</span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-400">{fechaHora(p.created_at)}</p>
                        {p.codigo_web ? <p className="text-xs text-slate-400">{p.codigo_web}</p> : null}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">{p.cliente_nombre}</p>
                        <p className="text-xs text-slate-400">{p.cliente_telefono ?? "Sin teléfono"}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        {p.items > 0 ? (
                          <div className="flex items-center gap-3">
                            <FotoProducto src={p.fotos?.[0] ?? null} alt="" size={44} />
                            <div className="min-w-0 max-w-[280px]">
                              <p className="truncate text-slate-700" title={p.primer_producto ?? ""}>{p.primer_producto ?? "Producto"}</p>
                              <p className="text-xs text-slate-400">{p.items === 1 ? "1 producto" : `y ${p.items - 1} más · ${p.items} productos`}</p>
                            </div>
                          </div>
                        ) : <span className="text-xs text-slate-400">Sin productos</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <p className="inline-flex items-center gap-1.5 text-slate-700">
                          {p.modalidad === "delivery" ? <Truck className="h-3.5 w-3.5 text-slate-400" /> : <Store className="h-3.5 w-3.5 text-slate-400" />}
                          {p.modalidad === "delivery" ? p.zona_nombre ?? "Delivery" : "Retira en el local"}
                        </p>
                        <p className="text-xs text-slate-400">{p.fecha_entrega ? fechaCorta(p.fecha_entrega) : "Sin fecha"}{p.repartidor_nombre ? ` · ${p.repartidor_nombre}` : ""}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${e.cls}`}>{e.label}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        {fx ? (
                          <>
                            <span title={fx.ayuda} className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${fx.cls}`}>{fx.texto}</span>
                            {fx.detalle ? <p className="mt-0.5 text-xs text-slate-400">{fx.detalle}</p> : null}
                          </>
                        ) : <span className="text-xs text-slate-300" title="Este pedido no lleva productos de Fastrax">No lleva</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold tabular-nums text-slate-900">{gs(p.total)}</td>
                      <td className="px-2 py-3.5 text-slate-300 group-hover:text-slate-500"><ChevronRight className="h-4 w-4" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {abierto ? <DetallePedido id={abierto} onClose={() => setAbierto(null)} onCambio={() => void cargar(true)} /> : null}
    </div>
  );
}

function Chip({ activo, onClick, label, n }: { activo: boolean; onClick: () => void; label: string; n: number }) {
  return (
    <button type="button" onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold transition ${activo ? "border-transparent text-white shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}
      style={activo ? { backgroundColor: TEAL } : undefined}>
      {label}
      <span className={`rounded-md px-1.5 text-[11px] ${activo ? "bg-white/25" : "bg-slate-100 text-slate-500"}`}>{n}</span>
    </button>
  );
}
