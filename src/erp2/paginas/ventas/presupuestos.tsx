"use client";

/**
 * /ventas/presupuestos — presupuestos de venta. Lista con chips por estado y buscador;
 * la ficha se abre en un panel con lo que sigue: enviar, pasar a pedido o cobrar en caja.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Activity, ChevronRight, ClipboardList, FileText, Loader2, Plus, RefreshCw, Search } from "lucide-react";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { clienteConfig } from "@/erp2/cliente.config";
import { fechaHora } from "@/erp2/modules/pedidos/comun";
import { FotoProducto } from "@/erp2/modules/pedidos/FotoProducto";
import { DetallePresupuesto } from "@/erp2/modules/presupuestos/DetallePresupuesto";
import { ESTADOS_PRESU, estadoPresu, fechaCorta, gs, textoValidez, type EstadoPresu } from "@/erp2/modules/presupuestos/venta";

const TEAL = clienteConfig.color;

type Fila = {
  id: string; numero: number; estado: EstadoPresu; cliente_nombre: string; cliente_telefono: string | null; valido_hasta: string;
  dias_para_vencer: number; total: number; vendedor_nombre: string | null; usuario_nombre: string | null; created_at: string;
  items: number; primer_producto: string | null; foto: string | null; pedido_numero: number | null; venta_numero: string | null;
};
type Resp = { presupuestos: Fila[]; conteo: Record<string, number> };

export default function Presupuestos() {
  const [estado, setEstado] = useState<string>("");
  const [texto, setTexto] = useState("");
  const [buscar, setBuscar] = useState("");
  const [data, setData] = useState<Resp | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  // ?presupuesto=<id> (recién guardado, o desde un pedido): abre esa ficha al entrar.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("presupuesto");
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
      if (buscar) s.set("q", buscar);
      setData(await apiFetch<Resp>(`/api/presupuestos-venta?${s}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar los presupuestos");
    } finally {
      setCargando(false);
    }
  }, [estado, buscar]);
  useEffect(() => { void cargar(); }, [cargar]);

  const conteo = data?.conteo ?? {};
  const totalTodos = Object.values(conteo).reduce((s, n) => s + n, 0);
  const porCerrar = (conteo.pendiente ?? 0) + (conteo.aceptado ?? 0);

  return (
    <div className="space-y-5 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: TEAL }}>Ventas</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Presupuestos</h1>
          <p className="mt-1 text-[13px] text-slate-500 sm:text-sm">
            Armalo, mandáselo al cliente y, cuando acepte, pasalo a pedido o cobralo en caja. {porCerrar > 0 ? <strong className="text-slate-700">{porCerrar} por cerrar.</strong> : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/ventas/seguimiento" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300">
            <Activity className="h-4 w-4" /> Seguimiento
          </Link>
          <Link href="/ventas/pedidos" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300">
            <ClipboardList className="h-4 w-4" /> Pedidos
          </Link>
          <Link href="/ventas/presupuestos/nuevo" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm" style={{ backgroundColor: TEAL }}>
            <Plus className="h-4 w-4" /> Nuevo presupuesto
          </Link>
        </div>
      </header>

      <div className="flex flex-wrap gap-2">
        <Chip activo={estado === ""} onClick={() => setEstado("")} label="Todos" n={totalTodos} />
        {ESTADOS_PRESU.map((e) => (
          <Chip key={e.key} activo={estado === e.key} onClick={() => setEstado(e.key)} label={e.plural} n={conteo[e.key] ?? 0} />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar por cliente, teléfono, producto, vendedor o número"
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-slate-400" />
        </div>
        <button type="button" onClick={() => void cargar()} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:border-slate-300" title="Actualizar" aria-label="Actualizar">
          <RefreshCw className={`h-4 w-4 ${cargando ? "animate-spin" : ""}`} />
        </button>
      </div>

      {error ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}

      {cargando && !data ? (
        <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
      ) : !data || data.presupuestos.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-sm">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl" style={{ backgroundColor: `${TEAL}14`, color: TEAL }}><FileText className="h-7 w-7" /></span>
          <h2 className="mt-4 text-base font-semibold text-slate-900">
            {buscar ? `No hay presupuestos con “${buscar}”` : estado ? `No hay presupuestos ${estadoPresu(estado).plural.toLowerCase()}` : "Todavía no hay presupuestos"}
          </h2>
          <p className="mt-1 max-w-sm text-sm text-slate-500">Un presupuesto le muestra al cliente los productos y el precio antes de comprar. Es opcional: también podés cargar el pedido directo.</p>
          {!buscar && !estado ? (
            <Link href="/ventas/presupuestos/nuevo" className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm" style={{ backgroundColor: TEAL }}>
              <Plus className="h-4 w-4" /> Armar el primer presupuesto
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Presupuesto</th>
                  <th className="px-4 py-3">Cliente</th>
                  <th className="px-4 py-3">Productos</th>
                  <th className="px-4 py-3">Validez</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="w-8 px-2 py-3" aria-hidden />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.presupuestos.map((p) => {
                  const e = estadoPresu(p.estado);
                  const abiertoAun = p.estado === "pendiente" || p.estado === "aceptado";
                  return (
                    <tr key={p.id} onClick={() => setAbierto(p.id)} className="group cursor-pointer align-middle hover:bg-slate-50">
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span className="text-base font-semibold text-slate-900">#{p.numero}</span>
                        <p className="mt-0.5 text-xs text-slate-400">{fechaHora(p.created_at)}</p>
                        <p className="text-xs text-slate-400">{p.vendedor_nombre ?? p.usuario_nombre ?? ""}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">{p.cliente_nombre}</p>
                        <p className="text-xs text-slate-400">{p.cliente_telefono ?? "Sin teléfono"}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <FotoProducto src={p.foto} alt="" size={44} />
                          <div className="min-w-0 max-w-[260px]">
                            <p className="truncate text-slate-700" title={p.primer_producto ?? ""}>{p.primer_producto ?? "Producto"}</p>
                            <p className="text-xs text-slate-400">{p.items === 1 ? "1 producto" : `y ${p.items - 1} más · ${p.items} productos`}</p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <p className="text-slate-700">{fechaCorta(p.valido_hasta)}</p>
                        {abiertoAun || p.estado === "vencido" ? (
                          <p className={`text-xs ${p.dias_para_vencer <= 2 ? "font-semibold text-amber-700" : "text-slate-400"}`}>{textoValidez(p.dias_para_vencer)}</p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${e.cls}`}>{e.label}</span>
                        {p.venta_numero ? <p className="mt-1 text-xs text-slate-500">Venta {p.venta_numero}</p> : p.pedido_numero ? <p className="mt-1 text-xs text-slate-500">Pedido #{p.pedido_numero}</p> : null}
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

      {abierto ? <DetallePresupuesto id={abierto} onClose={() => setAbierto(null)} onCambio={() => void cargar(true)} onAbrir={setAbierto} /> : null}
    </div>
  );
}

function Chip({ activo, onClick, label, n }: { activo: boolean; onClick: () => void; label: string; n: number }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={activo}
      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm font-semibold transition ${activo ? "border-transparent text-white shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}
      style={activo ? { backgroundColor: TEAL } : undefined}>
      {label}
      <span className={`rounded-md px-1.5 text-[11px] ${activo ? "bg-white/25" : "bg-slate-100 text-slate-500"}`}>{n}</span>
    </button>
  );
}
