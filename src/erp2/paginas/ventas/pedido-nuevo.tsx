"use client";

/**
 * /ventas/pedidos/nuevo — carga manual de un pedido (teléfono, mostrador, WhatsApp).
 * La fecha de entrega se sugiere con la regla de delivery y se puede cambiar.
 */
import Link from "next/link";
import { FotoProducto } from "@/erp2/modules/pedidos/FotoProducto";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Loader2, Minus, Plus, Search, Trash2, UserRound, X, Bike } from "lucide-react";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { Especificaciones } from "@/erp2/components/Especificaciones";
import { clienteConfig } from "@/erp2/cliente.config";
import { fechaEntregaSugerida, type ConfigDelivery } from "@/lib/delivery/fecha-entrega";
import { gs, METODOS_PAGO } from "@/erp2/modules/pedidos/comun";
import { CamposCiudadBarrio } from "@/erp2/modules/geo/CamposCiudadBarrio";

const TEAL = clienteConfig.color;
const INPUT = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-400";
const LABEL = "mb-1 block text-xs font-medium text-slate-500";

type Producto = { id: string; nombre: string; sku: string | null; precio_venta: number; stock_actual: number; apto_delivery_rapido: boolean; foto?: string | null; especificaciones?: string | null };
type Cliente = { id: string; nombre: string; telefono: string | null; email: string | null; documento: string | null; ruc: string | null; direccion: string | null; ciudad: string | null };
type Zona = { id: string; nombre: string; costo: number };
type Linea = Producto & { cantidad: number; precio: string };

function useBusqueda<T>(url: string, q: string) {
  const [res, setRes] = useState<T[]>([]);
  const [cargando, setCargando] = useState(false);
  const t = q.trim();
  useEffect(() => {
    if (t.length < 2) return;
    let vivo = true;
    const h = setTimeout(() => {
      setCargando(true);
      apiFetch<T[]>(`${url}?q=${encodeURIComponent(t)}`)
        .then((r) => { if (vivo) setRes(r); })
        .catch(() => { if (vivo) setRes([]); })
        .finally(() => { if (vivo) setCargando(false); });
    }, 250);
    return () => { vivo = false; clearTimeout(h); };
  }, [url, t]);
  return t.length < 2 ? { res: [] as T[], cargando: false } : { res, cargando };
}

export default function PedidoNuevo() {
  const router = useRouter();
  const idem = useRef<string>(typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "");
  const [config, setConfig] = useState<ConfigDelivery | null>(null);
  const [zonas, setZonas] = useState<Zona[]>([]);

  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [qCliente, setQCliente] = useState("");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [qProd, setQProd] = useState("");
  const [lineas, setLineas] = useState<Linea[]>([]);
  /** Producto del pedido con las características desplegadas. */
  const [verEspec, setVerEspec] = useState<string | null>(null);
  const [modalidad, setModalidad] = useState<"retiro" | "delivery">("retiro");
  const [zonaId, setZonaId] = useState("");
  const [costoEnvio, setCostoEnvio] = useState("");
  const [direccion, setDireccion] = useState("");
  const [ciudad, setCiudad] = useState("");
  const [barrio, setBarrio] = useState("");
  const [referencia, setReferencia] = useState("");
  const [fecha, setFecha] = useState("");
  const [fechaTocada, setFechaTocada] = useState(false);
  const [metodo, setMetodo] = useState("Efectivo");
  const [cobrar, setCobrar] = useState(false);
  const [obs, setObs] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clientes = useBusqueda<Cliente>("/api/pedidos/clientes", cliente ? "" : qCliente);
  const productos = useBusqueda<Producto>("/api/pedidos/productos", qProd);

  useEffect(() => {
    apiFetch<{ zonas: Zona[]; config: ConfigDelivery }>("/api/pedidos/opciones")
      .then((r) => { setZonas(r.zonas); setConfig(r.config); })
      .catch(() => {});
  }, []);

  // Fecha sugerida (mientras el usuario no la cambie a mano).
  const sugerida = useMemo(
    () => (config ? fechaEntregaSugerida(modalidad, lineas.map((l) => ({ cantidad: l.cantidad, apto_delivery_rapido: l.apto_delivery_rapido, stock_actual: l.stock_actual })), config) : null),
    [config, modalidad, lineas]
  );
  const fechaFinal = fechaTocada ? fecha : sugerida ?? "";

  const subtotal = lineas.reduce((s, l) => s + Math.round(l.cantidad * (Number(l.precio) || 0)), 0);
  const zona = zonas.find((z) => z.id === zonaId);
  const envio = modalidad === "delivery" ? (costoEnvio !== "" ? Number(costoEnvio) || 0 : zona?.costo ?? 0) : 0;

  function elegirCliente(c: Cliente) {
    setCliente(c);
    setQCliente("");
    setNombre(c.nombre);
    setTelefono(c.telefono ?? "");
    if (c.direccion && !direccion) setDireccion(c.direccion);
    if (c.ciudad && !ciudad) setCiudad(c.ciudad);
  }

  function agregar(p: Producto) {
    setLineas((ls) => {
      const ya = ls.find((l) => l.id === p.id);
      if (ya) return ls.map((l) => (l.id === p.id ? { ...l, cantidad: l.cantidad + 1 } : l));
      return [...ls, { ...p, cantidad: 1, precio: String(p.precio_venta) }];
    });
    setQProd("");
  }

  const setLinea = (id: string, cambio: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, ...cambio } : l)));

  async function guardar() {
    setError(null);
    if (!cliente && !nombre.trim()) return setError("Indicá el cliente o su nombre");
    if (lineas.length === 0) return setError("Agregá al menos un producto");
    if (modalidad === "delivery" && !direccion.trim()) return setError("Indicá la dirección de entrega");
    setGuardando(true);
    try {
      const r = await apiFetch<{ id: string; numero: number }>("/api/pedidos", {
        method: "POST",
        body: JSON.stringify({
          idempotency_key: idem.current || undefined,
          cliente_id: cliente?.id ?? null,
          cliente_nombre: nombre.trim() || null,
          cliente_telefono: telefono.trim() || null,
          items: lineas.map((l) => ({ producto_id: l.id, cantidad: l.cantidad, precio_unitario: Number(l.precio) || 0 })),
          modalidad,
          zona_id: modalidad === "delivery" ? zonaId || null : null,
          costo_envio: modalidad === "delivery" ? envio : 0,
          // El pedido no tiene columna de barrio: va al final de la dirección.
          direccion: [direccion.trim(), barrio.trim()].filter(Boolean).join(", "), ciudad, referencia,
          fecha_entrega: fechaFinal || null,
          metodo_pago: metodo,
          cobrar_al_entregar: modalidad === "delivery" && cobrar,
          observaciones: obs,
        }),
      });
      router.push(`/ventas/pedidos?creado=${r.numero}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el pedido");
      setGuardando(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 pb-16">
      <header>
        <Link href="/ventas/pedidos" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Pedidos</Link>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Nuevo pedido</h1>
      </header>

      {/* Cliente */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Cliente</h2>
        {cliente ? (
          <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2">
            <div className="flex items-center gap-2">
              <UserRound className="h-4 w-4 text-slate-400" />
              <div>
                <p className="text-sm font-semibold text-slate-800">{cliente.nombre}</p>
                <p className="text-xs text-slate-500">{[cliente.ruc ?? cliente.documento, cliente.telefono, cliente.email].filter(Boolean).join(" · ") || "Sin datos de contacto"}</p>
              </div>
            </div>
            <button type="button" onClick={() => setCliente(null)} className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-700" title="Quitar"><X className="h-4 w-4" /></button>
          </div>
        ) : (
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={qCliente} onChange={(e) => setQCliente(e.target.value)} placeholder="Buscar cliente existente (nombre, RUC, documento)" className={`${INPUT} pl-9`} />
            {qCliente.trim().length >= 2 ? (
              <div className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                {clientes.cargando ? <p className="px-3 py-2 text-sm text-slate-400">Buscando…</p> : clientes.res.length === 0 ? (
                  <p className="px-3 py-2 text-sm text-slate-400">Sin resultados. Cargá nombre y teléfono abajo.</p>
                ) : clientes.res.map((c) => (
                  <button key={c.id} type="button" onClick={() => elegirCliente(c)} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50">
                    <span className="font-medium text-slate-800">{c.nombre}</span>
                    <span className="ml-2 text-xs text-slate-400">{c.ruc ?? c.documento ?? ""} {c.telefono ?? ""}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className={LABEL}>Nombre {cliente ? "(para este pedido)" : ""}</label>
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} className={INPUT} placeholder="Nombre y apellido" />
          </div>
          <div>
            <label className={LABEL}>Teléfono / WhatsApp</label>
            <input value={telefono} onChange={(e) => setTelefono(e.target.value)} className={INPUT} placeholder="0981 123 456" inputMode="tel" />
          </div>
        </div>
      </section>

      {/* Productos */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Productos</h2>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={qProd} onChange={(e) => setQProd(e.target.value)} placeholder="Buscar producto por nombre, SKU o código" className={`${INPUT} pl-9`} />
          {qProd.trim().length >= 2 ? (
            <div className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-slate-200 bg-white shadow-lg">
              {productos.cargando ? <p className="px-3 py-2 text-sm text-slate-400">Buscando…</p> : productos.res.length === 0 ? (
                <p className="px-3 py-2 text-sm text-slate-400">Sin resultados</p>
              ) : productos.res.map((p) => (
                <button key={p.id} type="button" onClick={() => agregar(p)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50">
                  <FotoProducto src={p.foto} alt={p.nombre} size={56} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-800">{p.nombre}</span>
                    <span className="flex items-center gap-2 text-xs text-slate-400">
                      {p.sku ?? "—"} · <span className={p.stock_actual > 0 ? "text-emerald-700" : "text-rose-600"}>stock {p.stock_actual}</span>
                      {p.apto_delivery_rapido ? <span className="inline-flex items-center gap-0.5 text-amber-700"><Bike className="h-3 w-3" /> moto</span> : null}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums text-slate-700">{gs(p.precio_venta)}</span>
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {lineas.length > 0 ? (
          <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {lineas.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <FotoProducto src={l.foto} alt={l.nombre} size={64} />
                <div className="min-w-[180px] flex-1">
                  <p className="text-sm font-medium text-slate-800">{l.nombre}</p>
                  <p className="flex items-center gap-2 text-xs text-slate-400">
                    {l.sku ?? "—"} · <span className={l.stock_actual >= l.cantidad ? "" : "text-rose-600"}>stock {l.stock_actual}</span>
                    {l.apto_delivery_rapido ? <span className="inline-flex items-center gap-0.5 text-amber-700"><Bike className="h-3 w-3" /> moto</span> : null}
                  </p>
                  {l.especificaciones?.trim() ? (
                    <button type="button" onClick={() => setVerEspec(verEspec === l.id ? null : l.id)} aria-expanded={verEspec === l.id}
                      className="mt-0.5 text-xs font-semibold text-[var(--brand)] hover:underline">
                      {verEspec === l.id ? "Ocultar características" : "Ver características"}
                    </button>
                  ) : null}
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => setLinea(l.id, { cantidad: Math.max(1, l.cantidad - 1) })} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50"><Minus className="h-3.5 w-3.5" /></button>
                  <input value={l.cantidad} inputMode="numeric" onChange={(e) => setLinea(l.id, { cantidad: Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) })} className="w-14 rounded-lg border border-slate-200 px-2 py-1 text-center text-sm" />
                  <button type="button" onClick={() => setLinea(l.id, { cantidad: l.cantidad + 1 })} className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50"><Plus className="h-3.5 w-3.5" /></button>
                </div>
                <div className="w-32">
                  <input value={l.precio} inputMode="numeric" onChange={(e) => setLinea(l.id, { precio: e.target.value.replace(/[^\d]/g, "") })} className="w-full rounded-lg border border-slate-200 px-2 py-1 text-right text-sm tabular-nums" title="Precio unitario" />
                </div>
                <p className="w-28 text-right text-sm font-semibold tabular-nums text-slate-900">{gs(l.cantidad * (Number(l.precio) || 0))}</p>
                <button type="button" onClick={() => setLineas((ls) => ls.filter((x) => x.id !== l.id))} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Quitar"><Trash2 className="h-4 w-4" /></button>
                {verEspec === l.id ? <Especificaciones texto={l.especificaciones} className="w-full basis-full" /> : null}
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {/* Entrega */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Entrega</h2>
        <div className="mb-3 inline-flex rounded-xl border border-slate-200 p-1">
          {(["retiro", "delivery"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setModalidad(m)}
              className={`rounded-lg px-4 py-1.5 text-sm font-semibold ${modalidad === m ? "text-white" : "text-slate-600"}`}
              style={modalidad === m ? { backgroundColor: TEAL } : undefined}>
              {m === "retiro" ? "Retiro" : "Delivery"}
            </button>
          ))}
        </div>
        {modalidad === "delivery" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <CamposCiudadBarrio ciudad={ciudad} barrio={barrio} onCiudad={setCiudad} onBarrio={setBarrio} claseInput={INPUT} claseLabel={LABEL} />
            <div className="sm:col-span-2">
              <label className={LABEL}>Dirección</label>
              <input value={direccion} onChange={(e) => setDireccion(e.target.value)} className={INPUT} placeholder="Calle y número" />
            </div>
            <div>
              <label className={LABEL}>Referencia</label>
              <input value={referencia} onChange={(e) => setReferencia(e.target.value)} className={INPUT} placeholder="Portón verde, frente a…" />
            </div>
            <div>
              <label className={LABEL}>Costo de envío</label>
              <input value={costoEnvio !== "" ? costoEnvio : String(zona?.costo ?? 0)} inputMode="numeric" onChange={(e) => setCostoEnvio(e.target.value.replace(/\D/g, ""))} className={INPUT} />
            </div>
            {zonas.length ? (
              <div>
                <label className={LABEL}>Zona de delivery</label>
                <select value={zonaId} onChange={(e) => { setZonaId(e.target.value); setCostoEnvio(""); }} className={INPUT}>
                  <option value="">Elegí la zona</option>
                  {zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre} — {gs(z.costo)}</option>)}
                </select>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className={LABEL}>Fecha de entrega {modalidad === "delivery" && !fechaTocada && sugerida ? "(sugerida)" : ""}</label>
            <input type="date" value={fechaFinal} onChange={(e) => { setFecha(e.target.value); setFechaTocada(true); }} className={INPUT} />
            {modalidad === "delivery" && config?.regla_activa ? (
              <p className="mt-1 text-xs text-slate-400">Regla activa: todo apto y con stock antes de las {config.hora_corte} → sale hoy.</p>
            ) : null}
          </div>
          <div>
            <label className={LABEL}>Método de pago</label>
            <select value={metodo} onChange={(e) => setMetodo(e.target.value)} className={INPUT}>
              {METODOS_PAGO.map((m) => <option key={m}>{m}</option>)}
            </select>
          </div>
        </div>
        {modalidad === "delivery" ? (
          <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={cobrar} onChange={(e) => setCobrar(e.target.checked)} /> Cobrar al entregar (el repartidor cobra)
          </label>
        ) : null}
        <div className="mt-3">
          <label className={LABEL}>Observaciones</label>
          <textarea value={obs} onChange={(e) => setObs(e.target.value)} rows={2} className={INPUT} />
        </div>
      </section>

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur">
        <div className="text-sm text-slate-600">
          Subtotal {gs(subtotal)}{modalidad === "delivery" ? ` + envío ${gs(envio)}` : ""} ·{" "}
          <strong className="text-base text-slate-900">Total {gs(subtotal + envio)}</strong>
        </div>
        <div className="flex items-center gap-2">
          {error ? <p className="text-sm text-rose-600">{error}</p> : null}
          <button type="button" disabled={guardando} onClick={() => void guardar()}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-5 py-2 text-sm font-semibold text-white shadow-sm disabled:opacity-60" style={{ backgroundColor: TEAL }}>
            {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Guardar pedido
          </button>
        </div>
      </div>
    </div>
  );
}
