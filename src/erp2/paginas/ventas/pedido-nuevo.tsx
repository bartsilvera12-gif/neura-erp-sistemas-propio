"use client";

/**
 * /ventas/pedidos/nuevo — carga manual de un pedido (teléfono, mostrador, WhatsApp).
 * La fecha de entrega se sugiere con la regla de delivery y se puede cambiar.
 *
 * El mismo formulario arma un presupuesto (/ventas/presupuestos/nuevo, `modo="presupuesto"`):
 * cliente y productos iguales; el paso 3 pasa a ser validez y condiciones.
 * Con ?presupuesto=<id> el pedido nace de un presupuesto (cliente y productos ya cargados).
 */
import Link from "next/link";
import { FotoProducto } from "@/erp2/modules/pedidos/FotoProducto";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Copy, ListChecks, Loader2, Minus, PackageSearch, Plus, Search, Store, Trash2, UserPlus, UserRound, X, Bike } from "lucide-react";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { rucFacturaEstado } from "@/erp2/modules/empresa/tipos";
import { Especificaciones, filasEspecificaciones } from "@/erp2/components/Especificaciones";
import { ALTO_MAX_MODAL, CapaModal } from "@/erp2/components/CapaModal";
import { clienteConfig } from "@/erp2/cliente.config";
import { NuevoCliente } from "@/erp2/modules/clientes/NuevoCliente";
import { fechaEntregaSugerida, type ConfigDelivery } from "@/lib/delivery/fecha-entrega";
import { gs, METODOS_PAGO } from "@/erp2/modules/pedidos/comun";
import { CamposCiudadBarrio } from "@/erp2/modules/geo/CamposCiudadBarrio";
import { Selector } from "@/erp2/components/Selector";

const TEAL = clienteConfig.color;
const INPUT = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15";
const LABEL = "mb-1 block text-xs font-medium text-slate-500";
const CARD = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const CHIP = "inline-flex min-h-9 items-center rounded-full border px-3.5 py-1.5 text-sm font-medium transition";
/** Botón de opción de alto fijo (entrega, fecha, forma de pago): todos alineados. */
const OPCION = "inline-flex min-h-11 items-center justify-center rounded-xl border px-3 py-2 text-sm font-medium transition";
const CHIP_ON = "border-[var(--brand)] bg-[var(--brand)]/10 text-slate-900 ring-1 ring-[var(--brand)]";
const CHIP_OFF = "border-slate-200 bg-white text-slate-600 hover:border-slate-300";
/** Columnas de la lista de productos del pedido: en tabla solo cuando hay ancho de sobra. */
const COLS_LINEA = "2xl:grid-cols-[minmax(0,1fr)_8.5rem_9.5rem_7.5rem_2.25rem]";
const ETIQUETA_LINEA = "mb-1 block text-[11px] font-medium text-slate-400 2xl:hidden";

/** Día del calendario local, corrido `mas` días, en formato AAAA-MM-DD. */
function diaLocal(mas: number) {
  const d = new Date();
  d.setDate(d.getDate() + mas);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type Producto = { id: string; nombre: string; sku: string | null; precio_venta: number; stock_actual: number; apto_delivery_rapido: boolean; foto?: string | null; especificaciones?: string | null; marca?: string | null; categoria?: string | null };
type Cliente = { id: string; nombre: string; telefono: string | null; email: string | null; documento: string | null; ruc: string | null; direccion: string | null; ciudad: string | null };
type Zona = { id: string; nombre: string; costo: number };
type Linea = Producto & { cantidad: number; precio: string };
/** Pedido que se edita (?editar= en Nuevo pedido). */
type PedidoCarga = {
  id: string; numero: number; puede_editar: boolean; cliente_id: string | null; cliente_nombre: string; cliente_telefono: string | null;
  cliente_email: string | null; cliente_documento: string | null; vendedor_usuario_id: string | null; modalidad: "retiro" | "delivery";
  direccion: string | null; ciudad: string | null; zona_id: string | null; referencia: string | null; fecha_entrega: string | null; costo_envio: number;
  metodo_pago: string | null; cobrar_al_entregar: boolean; observaciones: string | null;
  items: { producto_id: string | null; producto_nombre: string; sku: string | null; cantidad: number; precio_unitario: number; precio_venta: number; stock_actual: number; apto_delivery_rapido: boolean; foto: string | null }[];
};
/** Presupuesto que se edita (?editar=) o del que nace el pedido (?presupuesto=). */
type PresuCarga = {
  id: string; numero: number; estado_guardado: string; cliente_id: string | null; cliente_nombre: string; cliente_telefono: string | null;
  cliente_email: string | null; cliente_documento: string | null; vendedor_usuario_id: string | null; valido_hasta: string; condiciones: string | null; notas_internas: string | null;
  items: { producto_id: string | null; producto_nombre: string; sku: string | null; cantidad: number; precio_unitario: number; precio_venta: number; stock_actual: number; apto_delivery_rapido: boolean; especificaciones: string | null; foto: string | null }[];
};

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
function ModalCaracteristicas({ producto, onClose, onAgregar, destino }: { producto: Producto; onClose: () => void; onAgregar?: () => void; destino: string }) {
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
              <Plus className="h-4 w-4" /> Agregar al {destino}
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
  return <FormularioVenta modo="pedido" />;
}

/** Al tocar cualquier parte del campo de fecha se abre el calendario (no solo el iconito). */
function abrirCalendario(e: React.MouseEvent<HTMLInputElement>) {
  try { e.currentTarget.showPicker?.(); } catch { /* el navegador no lo permite: queda el campo normal */ }
}

export function FormularioVenta({ modo }: { modo: "pedido" | "presupuesto" }) {
  const esPresu = modo === "presupuesto";
  const destino = esPresu ? "presupuesto" : "pedido";
  const router = useRouter();
  const idem = useRef<string>(typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : "");
  const [config, setConfig] = useState<ConfigDelivery | null>(null);
  const [zonas, setZonas] = useState<Zona[]>([]);
  /** Vendedor (comisión): quien carga, si es de ventas. Solo un administrador puede elegir otro o ninguno. */
  const [vendedores, setVendedores] = useState<{ id: string; nombre: string }[]>([]);
  const [eligeVendedor, setEligeVendedor] = useState(false);
  const [vendedorId, setVendedorId] = useState<string | null>(null);
  const vendedorTocado = useRef(false);
  const vendedorNombre = vendedores.find((v) => v.id === vendedorId)?.nombre ?? null;

  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [qCliente, setQCliente] = useState("");
  const [creandoCliente, setCreandoCliente] = useState(false);
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  /** Cédula o RUC: viaja con la venta hasta la caja, para facturar. */
  const [documento, setDocumento] = useState("");
  const [qProd, setQProd] = useState("");
  const [lineas, setLineas] = useState<Linea[]>([]);
  /** Producto con la ficha abierta en el modal (del buscador o ya cargado en el pedido). */
  const [ficha, setFicha] = useState<{ producto: Producto; delBuscador: boolean } | null>(null);
  /** Resultado del buscador marcado con las flechas del teclado. */
  const [sel, setSel] = useState(0);
  const buscador = useRef<HTMLInputElement>(null);
  const telRef = useRef<HTMLInputElement>(null);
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
  // Solo del presupuesto: hasta cuándo vale, condiciones para el cliente y notas del equipo.
  const [validoHasta, setValidoHasta] = useState(() => diaLocal(15));
  const [condiciones, setCondiciones] = useState("");
  const [notas, setNotas] = useState("");
  const [presu, setPresu] = useState<{ id: string; numero: number; editar: boolean } | null>(null);
  const [avisoPresu, setAvisoPresu] = useState<string | null>(null);
  const [editando, setEditando] = useState<{ id: string; numero: number } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const idPedido = esPresu ? null : q.get("editar");
    if (idPedido) {
      apiFetch<PedidoCarga>(`/api/pedidos/${encodeURIComponent(idPedido)}`)
        .then((p) => {
          if (!p.puede_editar) { setAvisoPresu(`El pedido #${p.numero} ya no se puede editar (está pedido a Fastrax, en caja, cobrado o cerrado).`); return; }
          setEditando({ id: p.id, numero: p.numero });
          vendedorTocado.current = true;
          setVendedorId(p.vendedor_usuario_id);
          setNombre(p.cliente_nombre);
          setTelefono(p.cliente_telefono ?? "");
        setDocumento(p.cliente_documento ?? "");
          setDocumento(p.cliente_documento ?? "");
          if (p.cliente_id) setCliente({ id: p.cliente_id, nombre: p.cliente_nombre, telefono: p.cliente_telefono, email: p.cliente_email, documento: p.cliente_documento, ruc: null, direccion: null, ciudad: null });
          setLineas(p.items.filter((i) => i.producto_id).map((i) => ({
            id: i.producto_id as string, nombre: i.producto_nombre, sku: i.sku, precio_venta: i.precio_venta, stock_actual: i.stock_actual,
            apto_delivery_rapido: i.apto_delivery_rapido, foto: i.foto, cantidad: i.cantidad, precio: String(i.precio_unitario),
          })));
          setModalidad(p.modalidad);
          setZonaId(p.zona_id ?? "");
          if (p.modalidad === "delivery") setCostoEnvio(String(p.costo_envio ?? ""));
          setDireccion(p.direccion ?? "");
          setCiudad(p.ciudad ?? "");
          setReferencia(p.referencia ?? "");
          if (p.fecha_entrega) { setFecha(p.fecha_entrega); setFechaTocada(true); }
          setMetodo(p.metodo_pago ?? "Efectivo");
          setCobrar(!!p.cobrar_al_entregar);
          setObs(p.observaciones ?? "");
        })
        .catch((e) => setAvisoPresu(`No se pudo cargar el pedido: ${e instanceof Error ? e.message : "error"}`));
      return;
    }
    const id = esPresu ? q.get("editar") : q.get("presupuesto");
    if (!id) return;
    apiFetch<PresuCarga>(`/api/presupuestos-venta/${encodeURIComponent(id)}`)
      .then((p) => {
        if (p.estado_guardado === "convertido") {
          setAvisoPresu(`El presupuesto #${p.numero} ya pasó a un pedido o a una venta: no se cargó.`);
          return;
        }
        setPresu({ id: p.id, numero: p.numero, editar: esPresu });
        vendedorTocado.current = true;
        setVendedorId(p.vendedor_usuario_id);
        setNombre(p.cliente_nombre);
        setTelefono(p.cliente_telefono ?? "");
        setDocumento(p.cliente_documento ?? "");
        if (p.cliente_id) setCliente({ id: p.cliente_id, nombre: p.cliente_nombre, telefono: p.cliente_telefono, email: p.cliente_email, documento: p.cliente_documento, ruc: null, direccion: null, ciudad: null });
        setLineas(p.items.filter((i) => i.producto_id).map((i) => ({
          id: i.producto_id as string, nombre: i.producto_nombre, sku: i.sku, precio_venta: i.precio_venta, stock_actual: i.stock_actual,
          apto_delivery_rapido: i.apto_delivery_rapido, foto: i.foto, especificaciones: i.especificaciones, cantidad: i.cantidad, precio: String(i.precio_unitario),
        })));
        if (esPresu) {
          setValidoHasta(p.valido_hasta);
          setCondiciones(p.condiciones ?? "");
          setNotas(p.notas_internas ?? "");
        }
        const faltan = p.items.filter((i) => !i.producto_id).map((i) => i.producto_nombre);
        if (faltan.length) setAvisoPresu(`No se cargaron porque ya no están en el inventario: ${faltan.join(", ")}.`);
      })
      .catch((e) => setAvisoPresu(`No se pudo cargar el presupuesto: ${e instanceof Error ? e.message : "error"}`));
  }, [esPresu]);

  // RUC con el dígito verificador mal: se avisa acá, antes de llegar a la caja.
  const estadoDoc = rucFacturaEstado({ documento: documento.trim() });
  const avisoDoc = estadoDoc.estado === "invalido" ? (estadoDoc.dv !== null ? `Ese RUC debería terminar en -${estadoDoc.dv}.` : "Ese RUC no es válido.") : null;

  const clientes = useBusqueda<Cliente>("/api/pedidos/clientes", cliente ? "" : qCliente);
  const productos = useBusqueda<Producto>("/api/pedidos/productos", qProd);

  useEffect(() => {
    apiFetch<{ zonas: Zona[]; config: ConfigDelivery; vendedores?: { id: string; nombre: string }[]; yo?: string; elige_vendedor?: boolean }>("/api/pedidos/opciones")
      .then((r) => {
        setZonas(r.zonas);
        setConfig(r.config);
        setVendedores(r.vendedores ?? []);
        setEligeVendedor(!!r.elige_vendedor);
        if (!vendedorTocado.current && r.vendedores?.some((v) => v.id === r.yo)) setVendedorId(r.yo ?? null);
      })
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
    setDocumento(c.ruc ?? c.documento ?? "");
    if (c.direccion && !direccion) setDireccion(c.direccion);
    if (c.ciudad && !ciudad) setCiudad(c.ciudad);
  }

  /** Al quitar el cliente se vacían también sus datos (nombre, teléfono y la dirección que vino de su ficha). */
  function quitarCliente() {
    if (cliente?.direccion && direccion === cliente.direccion) setDireccion("");
    if (cliente?.ciudad && ciudad === cliente.ciudad) setCiudad("");
    setCliente(null);
    setNombre("");
    setTelefono("");
    setDocumento("");
  }

  /** Cliente nuevo: se crea en una ventana (queda cargado en Clientes) y se elige solo. */
  function usarComoNuevo() {
    setCreandoCliente(true);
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
      {guardando ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {esPresu ? (presu?.editar ? "Guardar cambios" : "Guardar presupuesto") : editando ? "Guardar cambios" : "Guardar pedido"}
    </button>
  );

  const setLinea = (id: string, cambio: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, ...cambio } : l)));

  async function guardar() {
    setError(null);
    if (!cliente && !nombre.trim()) return setError("Elegí un cliente o creá uno nuevo con el botón “Crear cliente nuevo”");
    if (lineas.length === 0) return setError("Agregá al menos un producto");
    if (modalidad === "delivery" && !direccion.trim()) return setError("Indicá la dirección de entrega");
    if (esPresu && !validoHasta) return setError("Indicá hasta cuándo vale el presupuesto");
    setGuardando(true);
    try {
      if (esPresu) {
        const guardado = await apiFetch<{ id: string; numero: number }>(presu?.editar ? `/api/presupuestos-venta/${presu.id}` : "/api/presupuestos-venta", {
          method: presu?.editar ? "PUT" : "POST",
          body: JSON.stringify({
            idempotency_key: idem.current || undefined,
            cliente_id: cliente?.id ?? null,
            cliente_nombre: nombre.trim() || null,
            cliente_telefono: telefono.trim() || null,
            cliente_documento: documento.trim() || null,
            items: lineas.map((l) => ({ producto_id: l.id, cantidad: l.cantidad, precio_unitario: Number(l.precio) || 0 })),
            valido_hasta: validoHasta,
            vendedor_id: eligeVendedor ? vendedorId : undefined,
            condiciones,
            notas_internas: notas,
          }),
        });
        // Abre la ficha recién guardada: ahí están Descargar PDF, WhatsApp, Pasar a pedido y Cobrar.
        router.push(`/ventas/presupuestos?presupuesto=${guardado.id}`);
        return;
      }
      const r = await apiFetch<{ id: string; numero: number }>(editando ? `/api/pedidos/${editando.id}` : "/api/pedidos", {
        method: editando ? "PUT" : "POST",
        body: JSON.stringify({
          idempotency_key: idem.current || undefined,
          presupuesto_id: presu && !presu.editar ? presu.id : undefined,
          vendedor_id: eligeVendedor ? vendedorId : undefined,
          cliente_id: cliente?.id ?? null,
          cliente_nombre: nombre.trim() || null,
          cliente_telefono: telefono.trim() || null,
            cliente_documento: documento.trim() || null,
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
      // Abre la ficha del pedido recién guardado: ahí están Confirmar, Pedir a Fastrax y Cobrar.
      router.push(`/ventas/pedidos?pedido=${r.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : `No se pudo guardar el ${destino}`);
      setGuardando(false);
    }
  }

  // Ctrl + Enter guarda el pedido desde cualquier campo.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !guardando) { e.preventDefault(); void guardar(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  return (
    <div className="mx-auto max-w-7xl pb-28 xl:pb-10">
      <header className="mb-5">
        <Link href={esPresu ? "/ventas/presupuestos" : "/ventas/pedidos"} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft className="h-4 w-4" /> {esPresu ? "Presupuestos" : "Pedidos"}</Link>
        <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{esPresu ? (presu?.editar ? `Editar presupuesto #${presu.numero}` : "Nuevo presupuesto") : editando ? `Editar pedido #${editando.numero}` : "Nuevo pedido"}</h1>
        <p className="text-sm text-slate-500">{esPresu ? "Elegí el cliente, definí hasta cuándo vale y sumá los productos. Después lo mandás en PDF o por WhatsApp." : "Elegí el cliente, definí la entrega y sumá los productos."}</p>
      </header>
      {presu && !presu.editar ? (
        <p className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          Pedido del presupuesto <b>#{presu.numero}</b>: el cliente y los productos ya están cargados con sus precios. Completá la entrega y guardá; el presupuesto queda como pasado a pedido.
        </p>
      ) : null}
      {avisoPresu ? <p role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">{avisoPresu}</p> : null}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-5">

      {/* Cliente */}
      <section className={CARD}>
        <Paso n={1} titulo="Cliente y vendedor" ayuda="Buscá uno que ya esté cargado. Si es nuevo, crealo con el botón “Crear cliente nuevo”." />
        {!cliente && nombre.trim() ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-400 text-sm font-bold text-white">
              {nombre.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900">{nombre}</p>
              <p className="truncate text-xs text-slate-500">{[documento, telefono].filter(Boolean).join(" · ") || "Sin datos de contacto"} · todavía sin ficha en Clientes</p>
            </div>
            <button type="button" onClick={quitarCliente}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-slate-300 hover:text-slate-900">
              <X className="h-3.5 w-3.5" /> Cambiar cliente
            </button>
          </div>
        ) : cliente ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white" style={{ backgroundColor: TEAL }}>
              {cliente.nombre.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900">{cliente.nombre}</p>
              <p className="truncate text-xs text-slate-500">{[cliente.ruc ?? cliente.documento, cliente.telefono, cliente.email].filter(Boolean).join(" · ") || "Sin datos de contacto"}</p>
            </div>
            <button type="button" onClick={quitarCliente}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 hover:border-slate-300 hover:text-slate-900">
              <X className="h-3.5 w-3.5" /> Cambiar cliente
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input autoFocus value={qCliente} onChange={(e) => setQCliente(e.target.value)} placeholder="Buscar cliente por nombre, RUC, cédula o teléfono" autoComplete="off"
              className={`${INPUT} py-3 pl-11 text-base`} />
            {qCliente.trim().length >= 2 ? (
              <div className="absolute z-30 mt-1.5 max-h-72 w-full overflow-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                {clientes.cargando && clientes.res.length === 0 ? <p className="px-3 py-2.5 text-sm text-slate-400">Buscando…</p> : null}
                {clientes.res.map((c) => (
                  <button key={c.id} type="button" onClick={() => elegirCliente(c)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-slate-100">
                    <UserRound className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-800">{c.nombre}</span>
                      <span className="block truncate text-xs text-slate-400">{[c.ruc ?? c.documento, c.telefono].filter(Boolean).join(" · ") || "Sin datos de contacto"}</span>
                    </span>
                  </button>
                ))}
                {!clientes.cargando && clientes.res.length === 0 ? <p className="px-3 py-2 text-sm text-slate-500">No hay ningún cliente cargado con ese dato.</p> : null}
                <button type="button" onClick={usarComoNuevo}
                  className="mt-1 flex w-full items-center gap-3 rounded-xl border-t border-slate-100 px-3 py-2.5 text-left text-sm font-semibold text-[var(--brand)] hover:bg-slate-50">
                  <UserPlus className="h-4 w-4 shrink-0" /> Crear “{qCliente.trim()}” como cliente nuevo
                </button>
              </div>
            ) : null}
          </div>
          <button type="button" onClick={usarComoNuevo}
            className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-sm hover:brightness-95" style={{ backgroundColor: TEAL }}>
            <UserPlus className="h-4 w-4" /> Crear cliente nuevo
          </button>
          </div>
        )}
        <div className={`mt-3 grid gap-3 sm:grid-cols-2 ${cliente || nombre.trim() ? "lg:grid-cols-3" : ""}`}>
          {cliente || nombre.trim() ? (
            <>
              <div>
                <label className={LABEL}>Teléfono / WhatsApp para este {destino}</label>
                <input ref={telRef} value={telefono} onChange={(e) => setTelefono(e.target.value)} className={INPUT} placeholder="0981 123 456" inputMode="tel" />
              </div>
              <div>
                <label className={LABEL} htmlFor="documento-venta">Cédula o RUC</label>
                <input id="documento-venta" value={documento} onChange={(e) => setDocumento(e.target.value)} className={INPUT} placeholder="4123456 o 80012345-6" />
                {avisoDoc ? <p className="mt-1 text-xs text-amber-700">{avisoDoc}</p> : <p className="mt-1 text-xs text-slate-400">Con RUC se le factura en caja.</p>}
              </div>
            </>
          ) : null}
          {/* Vendedor (comisión): un vendedor queda fijo con su usuario; solo un administrador elige. */}
          <div>
            <label className={LABEL} htmlFor="vendedor-venta">Vendedor{eligeVendedor ? "" : " (tu usuario)"}</label>
            {eligeVendedor ? (
              <Selector id="vendedor-venta" etiqueta="Vendedor" valor={vendedorId ?? ""}
                onChange={(v) => { vendedorTocado.current = true; setVendedorId(v || null); }}
                opciones={[{ valor: "", texto: "Sin vendedor", detalle: "La venta no comisiona" }, ...vendedores.map((v) => ({ valor: v.id, texto: v.nombre }))]} />
            ) : (
              <input id="vendedor-venta" value={vendedorNombre ?? "Sin vendedor"} readOnly disabled title="El vendedor es tu usuario y no se puede cambiar"
                className={`${INPUT} cursor-not-allowed bg-slate-50 font-medium text-slate-700`} />
            )}
          </div>
        </div>
      </section>

      {creandoCliente ? (
        <NuevoCliente
          exigirTelefono
          inicial={{ nombre: qCliente.trim() || undefined }}
          onClose={() => setCreandoCliente(false)}
          onCreado={(c) => {
            setCreandoCliente(false);
            elegirCliente({ id: c.id, nombre: c.razon_social || c.nombre, telefono: c.telefono ?? null, email: c.email ?? null, documento: c.documento ?? null, ruc: c.ruc ?? null, direccion: c.direccion ?? null, ciudad: c.ciudad ?? null });
          }}
        />
      ) : null}

      {esPresu ? (
      <section className={CARD}>
        <Paso n={2} titulo="Validez y condiciones" ayuda="Hasta cuándo se respeta el precio y qué tiene que saber el cliente." />
        <label className={LABEL}>Válido hasta</label>
        <div className="flex flex-wrap items-center gap-2">
          {[7, 15, 30].map((d) => (
            <button key={d} type="button" onClick={() => setValidoHasta(diaLocal(d))} aria-pressed={validoHasta === diaLocal(d)}
              className={`${CHIP} ${validoHasta === diaLocal(d) ? CHIP_ON : CHIP_OFF}`}>{d} días</button>
          ))}
          <input type="date" onClick={abrirCalendario} value={validoHasta} min={diaLocal(0)} onChange={(e) => setValidoHasta(e.target.value)} aria-label="Otra fecha" className={`${INPUT} min-w-[9.5rem] flex-1 py-2`} />
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <label className={LABEL}>Condiciones para el cliente (opcional)</label>
          <textarea value={condiciones} onChange={(e) => setCondiciones(e.target.value)} rows={3} className={INPUT} placeholder="Forma de pago, plazo de entrega, garantía…" />
          <p className="mt-1 text-xs text-slate-400">Sale en el PDF y en el mensaje de WhatsApp.</p>
        </div>
        <div>
          <label className={LABEL}>Notas internas (opcional)</label>
          <textarea value={notas} onChange={(e) => setNotas(e.target.value)} rows={3} className={INPUT} placeholder="Solo las ve el equipo, no el cliente" />
        </div>
        </div>
      </section>
      ) : (
      <section className={CARD}>
        <Paso n={2} titulo="Entrega y pago" />
        <div className="grid gap-4 md:grid-cols-2">
        <div>
          <p className={LABEL}>¿Cómo se entrega?</p>
          <div className="grid grid-cols-2 gap-2">
          {([["retiro", "Retira en el local", Store], ["delivery", "Delivery", Bike]] as const).map(([m, texto, Icono]) => (
            <button key={m} type="button" onClick={() => setModalidad(m)} aria-pressed={modalidad === m}
              className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition ${modalidad === m ? "border-transparent text-white shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}
              style={modalidad === m ? { backgroundColor: TEAL } : undefined}>
              <Icono className="h-4 w-4 shrink-0" /> {texto}
            </button>
          ))}
          </div>
        </div>
        <div>
          <label className={LABEL}>Fecha de entrega{modalidad === "delivery" && !fechaTocada && sugerida ? " (sugerida)" : ""}</label>
          <div className="flex items-stretch gap-2">
            {([["Hoy", diaLocal(0)], ["Mañana", diaLocal(1)]] as const).map(([texto, dia]) => (
              <button key={texto} type="button" onClick={() => { setFecha(dia); setFechaTocada(true); }} aria-pressed={fechaFinal === dia}
                className={`${OPCION} shrink-0 px-4 ${fechaFinal === dia ? CHIP_ON : CHIP_OFF}`}>{texto}</button>
            ))}
            <input type="date" onClick={abrirCalendario} value={fechaFinal} onChange={(e) => { setFecha(e.target.value); setFechaTocada(true); }} aria-label="Otra fecha" className={`${INPUT} min-h-11 min-w-0 flex-1 py-2`} />
          </div>
          {modalidad === "delivery" && config?.regla_activa ? (
            <p className="mt-1.5 text-xs text-slate-400">Si todo va en moto y hay stock antes de las {config.hora_corte}, sale hoy.</p>
          ) : null}
        </div>
        </div>

        {modalidad === "delivery" ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <CamposCiudadBarrio ciudad={ciudad} barrio={barrio} onCiudad={setCiudad} onBarrio={setBarrio} claseInput={INPUT} claseLabel={LABEL} />
            <div>
              <label className={LABEL}>Dirección</label>
              <input value={direccion} onChange={(e) => setDireccion(e.target.value)} className={INPUT} placeholder="Calle y número" />
            </div>
            <div>
              <label className={LABEL}>Referencia</label>
              <input value={referencia} onChange={(e) => setReferencia(e.target.value)} className={INPUT} placeholder="Portón verde, frente a…" />
            </div>
            {zonas.length ? (
              <div>
                <label className={LABEL}>Zona de delivery</label>
                <Selector etiqueta="Zona de delivery" vacio="Elegí la zona" valor={zonaId} onChange={(v) => { setZonaId(v); setCostoEnvio(""); }}
                  opciones={zonas.map((z) => ({ valor: z.id, texto: z.nombre, detalle: `Envío ${gs(z.costo)}` }))} />
              </div>
            ) : null}
            <div>
              <label className={LABEL}>Costo de envío</label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">Gs.</span>
                <input value={miles(costoEnvio !== "" ? costoEnvio : String(zona?.costo ?? 0)) || "0"} inputMode="numeric" onFocus={(e) => e.target.select()} onChange={(e) => setCostoEnvio(e.target.value.replace(/\D/g, ""))} className={`${INPUT} pl-10 text-right tabular-nums`} />
              </div>
            </div>
          </div>
        ) : null}

        <div className="mt-4">
          <p className={LABEL}>Forma de pago</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {METODOS_PAGO.map((m) => (
              <button key={m} type="button" onClick={() => setMetodo(m)} aria-pressed={metodo === m}
                className={`${OPCION} ${metodo === m ? CHIP_ON : CHIP_OFF}`}>{m}</button>
            ))}
          </div>
        </div>

        {modalidad === "delivery" ? (
          <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-700 hover:bg-slate-50">
            <input type="checkbox" checked={cobrar} onChange={(e) => setCobrar(e.target.checked)} className="mt-0.5 h-4 w-4" />
            <span><span className="font-medium">Cobrar al entregar</span><span className="block text-xs text-slate-400">El repartidor cobra cuando lleva el pedido.</span></span>
          </label>
        ) : null}

        <div className="mt-4">
          <label className={LABEL}>Observaciones (opcional)</label>
          <textarea value={obs} onChange={(e) => setObs(e.target.value)} rows={2} className={INPUT} placeholder="Algo que deba saber quien prepara o entrega" />
        </div>
      </section>
      )}

      {/* Productos */}
      <section className={CARD}>
        <Paso n={3} titulo="Productos" ayuda="Escribí lo que busca el cliente: nombre, marca, categoría o código. Con las flechas y Enter se agrega." />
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
          <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
            <div className={`hidden bg-slate-50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 2xl:grid ${COLS_LINEA}`}>
              <span>Producto</span><span className="text-center">Cantidad</span><span className="text-right">Precio unitario</span><span className="text-right">Subtotal</span><span />
            </div>
            {lineas.map((l) => (
              <div key={l.id} className={`grid grid-cols-2 items-end gap-x-4 gap-y-3 border-t border-slate-100 px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] 2xl:items-center ${COLS_LINEA}`}>
                <div className="col-span-full flex min-w-0 items-center gap-3 2xl:col-span-1">
                  <FotoProducto src={l.foto} alt={l.nombre} size={56} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium leading-snug text-slate-800">{l.nombre}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span>{l.sku ?? "—"}</span>
                      <Stock stock={l.stock_actual} pedido={l.cantidad} />
                      {l.apto_delivery_rapido ? <span className="inline-flex items-center gap-0.5 text-amber-700"><Bike className="h-3 w-3" /> moto</span> : null}
                      {l.especificaciones?.trim() ? (
                        <button type="button" onClick={() => setFicha({ producto: l, delBuscador: false })}
                          className="inline-flex items-center gap-1 font-semibold text-[var(--brand)] hover:underline">
                          <ListChecks className="h-3.5 w-3.5" /> Ver características
                        </button>
                      ) : null}
                    </p>
                  </div>
                </div>
                <div className="2xl:flex 2xl:justify-center">
                  <span className={ETIQUETA_LINEA}>Cantidad</span>
                  <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white">
                    <button type="button" onClick={() => setLinea(l.id, { cantidad: Math.max(1, l.cantidad - 1) })} aria-label="Restar una unidad" className="rounded-l-xl p-2.5 text-slate-500 hover:bg-slate-100"><Minus className="h-4 w-4" /></button>
                    <input value={l.cantidad} inputMode="numeric" aria-label="Cantidad" onFocus={(e) => e.target.select()} onChange={(e) => setLinea(l.id, { cantidad: Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1) })}
                      className="w-12 border-x border-slate-200 py-2 text-center text-sm font-semibold tabular-nums outline-none focus:bg-slate-50" />
                    <button type="button" onClick={() => setLinea(l.id, { cantidad: l.cantidad + 1 })} aria-label="Sumar una unidad" className="rounded-r-xl p-2.5 text-slate-500 hover:bg-slate-100"><Plus className="h-4 w-4" /></button>
                  </div>
                </div>
                <div>
                  <span className={ETIQUETA_LINEA}>Precio unitario</span>
                  <div className="relative w-full sm:max-w-[11rem] 2xl:max-w-none">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">Gs.</span>
                    <input value={miles(l.precio)} inputMode="numeric" aria-label="Precio unitario" onFocus={(e) => e.target.select()} onChange={(e) => setLinea(l.id, { precio: e.target.value.replace(/[^\d]/g, "") })}
                      className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-2.5 text-right text-sm tabular-nums outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand)]/15" />
                  </div>
                </div>
                <div className="sm:text-right">
                  <span className={ETIQUETA_LINEA}>Subtotal</span>
                  <p className="py-2 text-sm font-semibold tabular-nums text-slate-900 2xl:py-0">{gs(l.cantidad * (Number(l.precio) || 0))}</p>
                </div>
                <button type="button" onClick={() => setLineas((ls) => ls.filter((x) => x.id !== l.id))}
                  className="inline-flex items-center justify-center gap-1.5 justify-self-end rounded-lg p-2 text-xs font-semibold text-slate-400 hover:bg-rose-50 hover:text-rose-600" title={`Quitar del ${destino}`} aria-label={`Quitar del ${destino}`}>
                  <Trash2 className="h-4 w-4" /> <span className="sm:hidden">Quitar</span>
                </button>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-2.5 text-sm">
              <span className="text-slate-500">{lineas.length} {lineas.length === 1 ? "producto" : "productos"} · {unidades} {unidades === 1 ? "unidad" : "unidades"}</span>
              <span className="font-semibold tabular-nums text-slate-900">{gs(subtotal)}</span>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => buscador.current?.focus()}
            className="mt-4 flex w-full flex-col items-center rounded-xl border border-dashed border-slate-200 px-4 py-7 text-center hover:border-slate-300 hover:bg-slate-50">
            <PackageSearch className="h-8 w-8 text-slate-300" />
            <span className="mt-2 text-sm font-medium text-slate-600">Todavía no hay productos en el {destino}</span>
            <span className="text-xs text-slate-400">Buscalos arriba y tocá el que quieras agregar.</span>
          </button>
        )}
      </section>

      </div>

      {/* Columna derecha: solo el resumen y el botón de guardar, siempre a la vista */}
      <aside className="xl:sticky xl:top-4">
      {/* Resumen (escritorio) */}
      <section className={`${CARD} hidden xl:block`}>
        <h2 className="text-sm font-semibold text-slate-900">Resumen</h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Cliente</dt><dd className="truncate text-right font-medium text-slate-800">{cliente?.nombre ?? (nombre.trim() || "Sin elegir")}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Productos</dt><dd className="font-medium text-slate-800">{lineas.length === 0 ? "Ninguno" : `${lineas.length} (${unidades} u.)`}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Subtotal</dt><dd className="tabular-nums text-slate-800">{gs(subtotal)}</dd></div>
          {modalidad === "delivery" ? <div className="flex justify-between gap-3"><dt className="text-slate-500">Envío</dt><dd className="tabular-nums text-slate-800">{gs(envio)}</dd></div> : null}
          {!esPresu ? <div className="flex justify-between gap-3"><dt className="text-slate-500">Entrega</dt><dd className="text-right font-medium text-slate-800">{modalidad === "delivery" ? "Delivery" : "Retira en el local"}{fechaFinal ? ` · ${fechaFinal.slice(8, 10)}/${fechaFinal.slice(5, 7)}` : ""}</dd></div> : null}
          {!esPresu ? <div className="flex justify-between gap-3"><dt className="text-slate-500">Pago</dt><dd className="font-medium text-slate-800">{metodo}</dd></div> : null}
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Vendedor</dt><dd className="truncate text-right font-medium text-slate-800">{vendedorNombre ?? "Sin vendedor"}</dd></div>
          {esPresu && validoHasta ? <div className="flex justify-between gap-3"><dt className="text-slate-500">Válido hasta</dt><dd className="font-medium text-slate-800">{validoHasta.slice(8, 10)}/{validoHasta.slice(5, 7)}/{validoHasta.slice(0, 4)}</dd></div> : null}
        </dl>
        <div className="mt-3 flex items-baseline justify-between border-t border-slate-100 pt-3">
          <span className="text-sm font-semibold text-slate-900">Total</span>
          <span className="text-2xl font-bold tabular-nums text-slate-900">{gs(subtotal + envio)}</span>
        </div>
        {error ? <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
        {botonGuardar("mt-4 w-full")}
        <p className="mt-2 text-center text-xs text-slate-400">También podés guardar con Ctrl + Enter.</p>
      </section>
      </aside>
      </div>

      {/* Barra fija (celular y tablet) */}
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur xl:hidden">
        {error ? <p role="alert" className="mb-2 text-sm text-rose-600">{error}</p> : null}
        <div className="flex items-center justify-between gap-3">
          <div className="text-sm text-slate-600">
            <span className="block text-xs text-slate-400">{lineas.length} {lineas.length === 1 ? "producto" : "productos"}{modalidad === "delivery" ? ` + envío ${gs(envio)}` : ""}</span>
            <strong className="text-base text-slate-900">Total {gs(subtotal + envio)}</strong>
          </div>
          {botonGuardar("")}
        </div>
      </div>

      {ficha ? (
        <ModalCaracteristicas producto={ficha.producto} destino={destino} onClose={() => setFicha(null)}
          onAgregar={ficha.delBuscador ? () => { agregar(ficha.producto); setFicha(null); } : undefined} />
      ) : null}
    </div>
  );
}
