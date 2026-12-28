"use client";

/**
 * /ventas/pedidos/nuevo — carga manual de un pedido (teléfono, mostrador, WhatsApp).
 * La fecha de entrega se sugiere con la regla de delivery y se puede cambiar.
 */
import Link from "next/link";
import { FotoProducto } from "@/erp2/modules/pedidos/FotoProducto";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Copy, ListChecks, Loader2, Minus, PackageSearch, Plus, Search, Trash2, UserRound, X, Bike } from "lucide-react";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { Especificaciones, filasEspecificaciones } from "@/erp2/components/Especificaciones";
import { ALTO_MAX_MODAL, CapaModal } from "@/erp2/components/CapaModal";
import { clienteConfig } from "@/erp2/cliente.config";
import { fechaEntregaSugerida, type ConfigDelivery } from "@/lib/delivery/fecha-entrega";
import { gs, METODOS_PAGO } from "@/erp2/modules/pedidos/comun";
import { CamposCiudadBarrio } from "@/erp2/modules/geo/CamposCiudadBarrio";

const TEAL = clienteConfig.color;
const INPUT = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15";
const LABEL = "mb-1 block text-xs font-medium text-slate-500";

type Producto = { id: string; nombre: string; sku: string | null; precio_venta: number; stock_actual: number; apto_delivery_rapido: boolean; foto?: string | null; especificaciones?: string | null; marca?: string | null; categoria?: string | null };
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

const miles = (v: string | number) => { const n = String(v).replace(/\D/g, ""); return n ? Number(n).toLocaleString("es-PY") : ""; };

/** Título de cada bloque, con su número de paso. */
function Paso({ n, titulo, ayuda }: { n: number; titulo: string; ayuda?: string }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: TEAL }}>{n}</span>
      <div>
        <h2 className="text-sm font-semibold text-slate-900">{titulo}</h2>
        {ayuda ? <p className="text-xs text-slate-500">{ayuda}</p> : null}
      </div>
    </div>
  );
}

function Stock({ stock, pedido = 1 }: { stock: number; pedido?: number }) {
  const ok = stock >= pedido && stock > 0;
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${ok ? "bg-emerald-50 text-emerald-700" : stock > 0 ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-600"}`}>
      {stock > 0 ? `Stock ${stock}` : "Sin stock"}
    </span>
  );
}

/** Texto plano de la ficha, para pegar en WhatsApp o en un presupuesto. */
function textoFicha(p: Producto) {
  const filas = filasEspecificaciones(p.especificaciones).map((f) => (f.nombre ? `${f.nombre}: ${f.valores.join(" / ")}` : f.valores.join(" / ")));
  return [p.nombre, p.sku ? `Código: ${p.sku}` : "", "", ...filas].join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function copiarTexto(texto: string) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    // Sin permiso de portapapeles (http, iframe): el método viejo.
    const ta = document.createElement("textarea");
    ta.value = texto;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

/** Ficha técnica del producto en un modal: se puede seleccionar con el mouse o copiar entera. */
function ModalCaracteristicas({ producto, onClose, onAgregar }: { producto: Producto; onClose: () => void; onAgregar?: () => void }) {
  const [copiado, setCopiado] = useState(false);
  /** El navegador no dejó copiar (permiso del portapapeles): se avisa cómo hacerlo a mano. */
  const [fallo, setFallo] = useState(false);
  async function copiar() {
    if (await copiarTexto(textoFicha(producto))) {
      setFallo(false);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2200);
    } else setFallo(true);
  }
  return (
    <CapaModal onClose={onClose}>
      <div className={`flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${ALTO_MAX_MODAL}`}>
        <div className="flex shrink-0 items-start gap-3 border-b border-slate-100 px-5 py-4">
          <FotoProducto src={producto.foto} alt={producto.nombre} size={64} />
          <div className="min-w-0 flex-1 select-text">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Características</p>
            <h3 className="text-base font-semibold leading-snug text-slate-900">{producto.nombre}</h3>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>Código {producto.sku ?? "—"}</span>
              <Stock stock={producto.stock_actual} />
              <span className="font-semibold text-slate-800">{gs(producto.precio_venta)}</span>
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <Especificaciones texto={producto.especificaciones} className="select-text !text-sm" />
          {fallo ? (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">El navegador no permitió copiar automáticamente. Seleccioná el texto con el mouse y copialo con Ctrl + C.</p>
          ) : (
            <p className="mt-3 text-xs text-slate-400">Podés seleccionar el texto con el mouse, o copiar toda la ficha con el botón de abajo.</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
          <button type="button" onClick={() => void copiar()}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-semibold ${copiado ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"}`}>
            {copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} {copiado ? "Copiado" : "Copiar características"}
          </button>
          {onAgregar ? (
            <button type="button" onClick={onAgregar} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white" style={{ backgroundColor: TEAL }}>
              <Plus className="h-4 w-4" /> Agregar al pedido
            </button>
          ) : (
            <button type="button" onClick={onClose} className="inline-flex min-h-10 items-center rounded-xl px-4 py-2 text-sm font-semibold text-white" style={{ backgroundColor: TEAL }}>Cerrar</button>
          )}
        </div>
      </div>
    </CapaModal>
  );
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
  /** Producto con la ficha abierta en el modal (del buscador o ya cargado en el pedido). */
  const [ficha, setFicha] = useState<{ producto: Producto; delBuscador: boolean } | null>(null);
  /** Resultado del buscador marcado con las flechas del teclado. */
  const [sel, setSel] = useState(0);
  const buscador = useRef<HTMLInputElement>(null);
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
    setSel(0);
    buscador.current?.focus();
  }

  function teclaBuscador(e: React.KeyboardEvent<HTMLInputElement>) {
    const n = productos.res.length;
    if (e.key === "Escape") { setQProd(""); return; }
    if (n === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(n - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); agregar(productos.res[Math.min(sel, n - 1)]); }
  }

  const unidades = lineas.reduce((s, l) => s + l.cantidad, 0);
  const botonGuardar = (extra: string) => (
    <button type="button" disabled={guardando} onClick={() => void guardar()}
      className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-sm disabled:opacity-60 ${extra}`} style={{ backgroundColor: TEAL }}>
      {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Guardar pedido
    </button>
  );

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
    <div className="mx-auto max-w-6xl pb-24 xl:pb-10">
      <header className="mb-5">
        <Link href="/ventas/pedidos" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> Pedidos</Link>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Nuevo pedido</h1>
        <p className="text-sm text-slate-500">Elegí el cliente, sumá los productos y definí la entrega.</p>
      </header>

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-5">

      {/* Cliente */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <Paso n={1} titulo="Cliente" ayuda="Buscá uno existente o cargá nombre y teléfono." />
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
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <Paso n={2} titulo="Productos" ayuda="Escribí lo que busca el cliente: nombre, marca, categoría o código. Con las flechas y Enter se agrega." />
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
          <input ref={buscador} value={qProd} onChange={(e) => { setQProd(e.target.value); setSel(0); }} onKeyDown={teclaBuscador}
            placeholder="Ej.: notebook dell i5, tele 55, impresora epson…" autoComplete="off"
            className={`${INPUT} py-3 pl-11 pr-10 text-base`} />
          {qProd ? (
            <button type="button" onClick={() => { setQProd(""); buscador.current?.focus(); }} aria-label="Borrar búsqueda"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-4 w-4" /></button>
          ) : null}
          {qProd.trim().length >= 2 ? (
            <div className="absolute z-20 mt-1.5 max-h-[26rem] w-full overflow-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
              {productos.cargando && productos.res.length === 0 ? <p className="px-3 py-3 text-sm text-slate-400">Buscando…</p> : productos.res.length === 0 ? (
                <p className="px-3 py-3 text-sm text-slate-500">No encontramos nada con “{qProd.trim()}”. Probá con otra palabra, la marca o el código.</p>
              ) : productos.res.map((p, i) => (
                <div key={p.id} onMouseEnter={() => setSel(i)}
                  className={`flex items-center gap-2 rounded-xl px-2 py-2 ${i === Math.min(sel, productos.res.length - 1) ? "bg-slate-100" : ""}`}>
                  <button type="button" onClick={() => agregar(p)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <FotoProducto src={p.foto} alt={p.nombre} size={56} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium leading-snug text-slate-800">{p.nombre}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                        <span className="text-sm font-semibold tabular-nums text-slate-900">{gs(p.precio_venta)}</span>
                        <Stock stock={p.stock_actual} />
                        <span>{p.sku ?? "—"}</span>
                        {p.categoria ? <span>· {p.categoria}</span> : null}
                        {p.apto_delivery_rapido ? <span className="inline-flex items-center gap-0.5 text-amber-700"><Bike className="h-3 w-3" /> moto</span> : null}
                      </span>
                    </span>
                  </button>
                  {p.especificaciones?.trim() ? (
                    <button type="button" onClick={() => setFicha({ producto: p, delBuscador: true })} title="Ver características"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-600 hover:border-slate-300 hover:text-slate-900">
                      <ListChecks className="h-3.5 w-3.5" /> <span className="hidden md:inline">Características</span>
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {lineas.length > 0 ? (
          <div className="mt-4 space-y-2">
            {lineas.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-slate-200 p-3">
                <FotoProducto src={l.foto} alt={l.nombre} size={64} />
                <div className="min-w-[200px] flex-1">
                  <p className="text-sm font-medium leading-snug text-slate-800">{l.nombre}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span>{l.sku ?? "—"}</span>
                    <Stock stock={l.stock_actual} pedido={l.cantidad} />
                    {l.apto_delivery_rapido ? <span className="inline-flex items-center gap-0.5 text-amber-700"><Bike className="h-3 w-3" /> moto</span> : null}
                  </p>
                  {l.especificaciones?.trim() ? (
                    <button type="button" onClick={() => setFicha({ producto: l, delBuscador: false })}
                      className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand)] hover:underline">
                      <ListChecks className="h-3.5 w-3.5" /> Ver características
                    </button>
                  ) : null}
                </div>
                <div>
                  <p className="mb-1 text-[11px] font-medium text-slate-400">Cantidad</p>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => setLinea(l.id, { cantidad: Math.max(1, l.cantidad - 1) })} aria-label="Restar" className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><Minus className="h-3.5 w-3.5" /></button>
                    <input value={l.cantidad} inputMode="numeric" onFocus={(e) => e.target.select()} onChange={(e) => setLinea(l.id, { cantidad: Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) })} className="w-14 rounded-lg border border-slate-200 px-2 py-1.5 text-center text-sm outline-none focus:border-[var(--brand)]" />
                    <button type="button" onClick={() => setLinea(l.id, { cantidad: l.cantidad + 1 })} aria-label="Sumar" className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50"><Plus className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
                <div className="w-36">
                  <p className="mb-1 text-[11px] font-medium text-slate-400">Precio unitario</p>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">Gs.</span>
                    <input value={miles(l.precio)} inputMode="numeric" onFocus={(e) => e.target.select()} onChange={(e) => setLinea(l.id, { precio: e.target.value.replace(/[^\d]/g, "") })}
                      className="w-full rounded-lg border border-slate-200 py-1.5 pl-9 pr-2 text-right text-sm tabular-nums outline-none focus:border-[var(--brand)]" />
                  </div>
                </div>
                <div className="w-32 text-right">
                  <p className="mb-1 text-[11px] font-medium text-slate-400">Subtotal</p>
                  <p className="py-1.5 text-sm font-semibold tabular-nums text-slate-900">{gs(l.cantidad * (Number(l.precio) || 0))}</p>
                </div>
                <button type="button" onClick={() => setLineas((ls) => ls.filter((x) => x.id !== l.id))} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" title="Quitar del pedido" aria-label="Quitar del pedido"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4 flex flex-col items-center rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
            <PackageSearch className="h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-600">Todavía no hay productos en el pedido</p>
            <p className="text-xs text-slate-400">Buscalos arriba y tocá el que quieras agregar.</p>
          </div>
        )}
      </section>

      {/* Entrega */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <Paso n={3} titulo="Entrega y pago" />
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

      </div>

      {/* Resumen (escritorio): siempre a la vista mientras se carga el pedido */}
      <aside className="hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:sticky xl:top-4 xl:block">
        <h2 className="text-sm font-semibold text-slate-900">Resumen</h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Cliente</dt><dd className="truncate text-right font-medium text-slate-800">{cliente?.nombre ?? (nombre.trim() || "Sin elegir")}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Productos</dt><dd className="font-medium text-slate-800">{lineas.length === 0 ? "Ninguno" : `${lineas.length} (${unidades} u.)`}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Entrega</dt><dd className="font-medium text-slate-800">{modalidad === "retiro" ? "Retiro" : "Delivery"}{fechaFinal ? ` · ${fechaFinal.split("-").reverse().join("/")}` : ""}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Pago</dt><dd className="font-medium text-slate-800">{metodo}</dd></div>
        </dl>
        <dl className="mt-4 space-y-1.5 border-t border-slate-100 pt-4 text-sm">
          <div className="flex justify-between"><dt className="text-slate-500">Subtotal</dt><dd className="tabular-nums text-slate-800">{gs(subtotal)}</dd></div>
          {modalidad === "delivery" ? <div className="flex justify-between"><dt className="text-slate-500">Envío</dt><dd className="tabular-nums text-slate-800">{gs(envio)}</dd></div> : null}
          <div className="flex items-baseline justify-between pt-1"><dt className="font-semibold text-slate-900">Total</dt><dd className="text-xl font-bold tabular-nums text-slate-900">{gs(subtotal + envio)}</dd></div>
        </dl>
        {error ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
        {botonGuardar("mt-4 w-full")}
      </aside>
      </div>

      {/* Barra fija (celular y tablet) */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur xl:hidden">
        {error ? <p className="mb-2 text-sm text-rose-600">{error}</p> : null}
        <div className="flex items-center justify-between gap-3">
          <div className="text-sm text-slate-600">
            <span className="block text-xs text-slate-400">{lineas.length} {lineas.length === 1 ? "producto" : "productos"}{modalidad === "delivery" ? ` + envío ${gs(envio)}` : ""}</span>
            <strong className="text-base text-slate-900">Total {gs(subtotal + envio)}</strong>
          </div>
          {botonGuardar("")}
        </div>
      </div>

      {ficha ? (
        <ModalCaracteristicas producto={ficha.producto} onClose={() => setFicha(null)}
          onAgregar={ficha.delBuscador ? () => { agregar(ficha.producto); setFicha(null); } : undefined} />
      ) : null}
    </div>
  );
}
