"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { apiFetch } from "@/lib/api/fetch-with-supabase-session";
import FormularioCreditoModal from "./FormularioCreditoModal";
import BuscadorProducto from "./BuscadorProducto";
import type { CreditoDatos } from "@/lib/pedidos/credito-datos";
import ProductPickerModal, { type AgregarVentaPayload } from "@/components/inventario/ProductPickerModal";

type Estado =
  | "borrador"
  | "confirmado"
  | "analizando_credito"
  | "credito_rechazado"
  | "facturado"
  | "anulado";
type CondicionVenta = "contado" | "credito";

interface Item {
  id?: string;
  producto_id: string | null;
  descripcion: string;
  cantidad: string;
  precio_unitario: string;
  descuento: string;
  orden: number;
}

interface Pedido {
  id: string;
  numero: string;
  cliente_id: string;
  vendedor_usuario_id: string | null;
  fecha: string;
  fecha_estimada: string | null;
  estado: Estado;
  condicion_venta: CondicionVenta;
  plazo_dias: number | null;
  cantidad_cuotas: number | null;
  credito_datos: CreditoDatos | null;
  entidad_financiera_id: string | null;
  entidad_financiera_nombre: string | null;
  moneda: string;
  tipo_cambio: number | string;
  descuento: number | string;
  observaciones: string | null;
  motivo_anulacion: string | null;
  motivo_rechazo_credito: string | null;
  factura_id: string | null;
  items?: {
    id: string;
    producto_id: string | null;
    descripcion: string;
    cantidad: number | string;
    precio_unitario: number | string;
    descuento: number | string;
    orden: number;
  }[];
}

interface ClienteOpt {
  id: string;
  label: string;
}
interface UsuarioOpt {
  id: string;
  label: string;
}
interface EntidadFinOpt {
  id: string;
  nombre: string;
  tipo?: string | null;
}

const INPUT =
  "w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/40";

const hoy = () => new Date().toISOString().slice(0, 10);
const nuevoItem = (orden: number): Item => ({
  producto_id: null,
  descripcion: "",
  cantidad: "1",
  precio_unitario: "0",
  descuento: "0",
  orden,
});
const num = (v: string | number) => Number(v) || 0;

function calcularSubtotalLinea(it: Pick<Item, "cantidad" | "precio_unitario" | "descuento">): number {
  return Math.max(0, num(it.cantidad) * num(it.precio_unitario) - Math.max(0, num(it.descuento)));
}

const ESTADOS_LABEL: Record<Estado, string> = {
  borrador: "Borrador",
  confirmado: "Confirmado",
  analizando_credito: "Analizando crédito",
  credito_rechazado: "Crédito rechazado",
  facturado: "Facturado",
  anulado: "Anulado",
};

const ESTADOS_BADGE: Record<Estado, string> = {
  borrador: "bg-slate-100 text-slate-700 ring-slate-200",
  confirmado: "bg-blue-50 text-blue-700 ring-blue-200",
  analizando_credito: "bg-amber-50 text-amber-800 ring-amber-200",
  credito_rechazado: "bg-rose-50 text-rose-700 ring-rose-200",
  facturado: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  anulado: "bg-red-50 text-red-700 ring-red-200",
};

function SeccionTitulo({ titulo, hint }: { titulo: string; hint?: string }) {
  return (
    <div className="mb-3 flex items-center gap-2 border-b border-slate-100 pb-2">
      <span className="h-5 w-1 rounded-full bg-[#4FAEB2]" aria-hidden />
      <h2 className="text-sm font-semibold text-slate-800">{titulo}</h2>
      {hint ? <span className="text-xs text-slate-400">· {hint}</span> : null}
    </div>
  );
}

export default function PedidoEditor({ pedidoId }: { pedidoId: string | null }) {
  const router = useRouter();
  const isNew = pedidoId == null;

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const [pedido, setPedido] = useState<Pedido | null>(null);

  const [clienteId, setClienteId] = useState<string>("");
  const [vendedorId, setVendedorId] = useState<string>("");
  const [fecha, setFecha] = useState<string>(hoy());
  const [fechaEstimada, setFechaEstimada] = useState<string>("");
  const [moneda, setMoneda] = useState<"PYG" | "USD">("PYG");
  const [condicion, setCondicion] = useState<CondicionVenta>("contado");
  const [tasaAnualPct, setTasaAnualPct] = useState<string>("0");
  const [plazoDias, setPlazoDias] = useState<string>("60");
  const [cantidadCuotas, setCantidadCuotas] = useState<string>("2");
  const [entidadFinId, setEntidadFinId] = useState<string>("");
  const [entidades, setEntidades] = useState<EntidadFinOpt[]>([]);
  const [descuentoCab, setDescuentoCab] = useState<string>("0");
  const [observaciones, setObservaciones] = useState<string>("");
  const [items, setItems] = useState<Item[]>([nuevoItem(0)]);
  const [pickerOpen, setPickerOpen] = useState(false);

  const [clientes, setClientes] = useState<ClienteOpt[]>([]);
  const [usuarios, setUsuarios] = useState<UsuarioOpt[]>([]);

  // Modal de alta rápida de cliente.
  const [showNuevoCli, setShowNuevoCli] = useState(false);
  const [showFormCredito, setShowFormCredito] = useState(false);
  const [creditoDatos, setCreditoDatos] = useState<CreditoDatos | null>(null);
  const [tiposServicio, setTiposServicio] = useState<{ slug: string; nombre: string }[]>([]);
  const [nuevoCli, setNuevoCli] = useState({
    nombre: "",
    ruc: "",
    telefono: "",
    email: "",
    tipo_servicio: "",
    tipo_cliente: "empresa" as "empresa" | "persona",
  });
  const [guardandoCli, setGuardandoCli] = useState(false);
  const [errorCli, setErrorCli] = useState<string | null>(null);

  const readOnly = !isNew && pedido ? pedido.estado !== "borrador" : false;

  const cargarEntidades = useCallback(async () => {
    try {
      const r = await apiFetch("/api/entidades-financieras?solo_activos=1", { cache: "no-store" });
      const j = (await r.json()) as {
        success?: boolean;
        data?: { entidades?: EntidadFinOpt[] };
      };
      if (j.success && j.data?.entidades) setEntidades(j.data.entidades);
    } catch (e) {
      console.error("[pedido-editor] entidades:", e);
    }
  }, []);

  const crearEntidadRapida = async () => {
    const nombre = prompt("Nombre de la entidad / banco / financiera:");
    if (!nombre || !nombre.trim()) return;
    try {
      const res = await apiFetch("/api/entidades-financieras", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: nombre.trim() }),
      });
      const json = (await res.json()) as {
        success?: boolean;
        data?: { entidad?: EntidadFinOpt };
        error?: string;
      };
      if (!res.ok || !json.success || !json.data?.entidad) {
        setError(json.error ?? "No se pudo crear la entidad.");
        return;
      }
      await cargarEntidades();
      setEntidadFinId(json.data.entidad.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al crear entidad.");
    }
  };

  const cargarClientes = useCallback(async () => {
    try {
      const r = await apiFetch("/api/clientes", { cache: "no-store" });
      const j = (await r.json()) as { success?: boolean; data?: unknown[] };
      if (j.success && Array.isArray(j.data)) {
        setClientes(
          j.data.map((c) => {
            const o = c as Record<string, unknown>;
            const label =
              (typeof o.empresa === "string" && o.empresa) ||
              (typeof o.razon_social === "string" && o.razon_social) ||
              (typeof o.nombre_contacto === "string" && o.nombre_contacto) ||
              (typeof o.nombre === "string" && o.nombre) ||
              "Sin nombre";
            return { id: String(o.id), label: String(label) };
          })
        );
      }
    } catch (e) {
      console.error("[pedido-editor] cargar clientes:", e);
    }
  }, []);

  const abrirNuevoCli = async () => {
    setErrorCli(null);
    setShowNuevoCli(true);
    if (tiposServicio.length === 0) {
      try {
        const r = await apiFetch("/api/cliente-tipos-servicio?solo_activos=1", { cache: "no-store" });
        const j = (await r.json()) as { success?: boolean; data?: unknown[] };
        if (j.success && Array.isArray(j.data)) {
          const tipos = j.data
            .map((t) => {
              const o = t as Record<string, unknown>;
              return { slug: String(o.slug ?? ""), nombre: String(o.nombre ?? o.slug ?? "") };
            })
            .filter((t) => t.slug);
          setTiposServicio(tipos);
          if (tipos.length > 0 && !nuevoCli.tipo_servicio) {
            setNuevoCli((s) => ({ ...s, tipo_servicio: tipos[0].slug }));
          }
        }
      } catch (e) {
        console.error("[pedido-editor] tipos servicio:", e);
      }
    }
  };

  const crearCliente = async () => {
    setErrorCli(null);
    const nombre = nuevoCli.nombre.trim();
    if (!nombre) {
      setErrorCli("Nombre obligatorio.");
      return;
    }
    if (!nuevoCli.tipo_servicio) {
      setErrorCli("Elegí el tipo de servicio.");
      return;
    }
    setGuardandoCli(true);
    try {
      const payload: Record<string, unknown> = {
        tipo_cliente: nuevoCli.tipo_cliente,
        tipo_servicio_cliente: nuevoCli.tipo_servicio,
        nombre_contacto: nombre,
      };
      if (nuevoCli.tipo_cliente === "empresa") payload.empresa = nombre;
      if (nuevoCli.ruc.trim()) payload.ruc = nuevoCli.ruc.trim();
      if (nuevoCli.telefono.trim()) payload.telefono = nuevoCli.telefono.trim();
      if (nuevoCli.email.trim()) payload.email = nuevoCli.email.trim();

      const res = await apiFetch("/api/clientes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        success?: boolean;
        data?: { id?: string };
        error?: string;
      };
      if (!res.ok || !json.success) {
        setErrorCli(json.error ?? "No se pudo crear el cliente.");
        return;
      }
      const nuevoId = typeof json.data?.id === "string" ? json.data.id : "";
      await cargarClientes();
      if (nuevoId) setClienteId(nuevoId);
      setShowNuevoCli(false);
      setNuevoCli({
        nombre: "",
        ruc: "",
        telefono: "",
        email: "",
        tipo_servicio: nuevoCli.tipo_servicio,
        tipo_cliente: "empresa",
      });
    } catch (e) {
      setErrorCli(e instanceof Error ? e.message : "Error al crear cliente.");
    } finally {
      setGuardandoCli(false);
    }
  };

  useEffect(() => {
    void cargarClientes();
    void cargarEntidades();
    void (async () => {
      try {
        const r2 = await apiFetch("/api/usuarios/empresa-activos", { cache: "no-store" });
        const j2 = (await r2.json()) as { success?: boolean; data?: unknown; usuarios?: unknown[] };
        {
          const arr: unknown[] = Array.isArray(j2.usuarios)
            ? (j2.usuarios as unknown[])
            : Array.isArray(j2.data)
            ? (j2.data as unknown[])
            : Array.isArray((j2.data as { usuarios?: unknown[] } | null)?.usuarios)
            ? ((j2.data as { usuarios: unknown[] }).usuarios)
            : [];
          setUsuarios(
            arr.map((u) => {
              const o = u as Record<string, unknown>;
              const label =
                (typeof o.nombre === "string" && o.nombre) ||
                (typeof o.email === "string" && o.email) ||
                String(o.id);
              return { id: String(o.id), label: String(label) };
            })
          );
        }
      } catch (e) {
        console.error("[pedido-editor] carga catálogos:", e);
      }
    })();
  }, [cargarClientes, cargarEntidades]);

  useEffect(() => {
    if (isNew || !pedidoId) return;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch(`/api/pedidos/${pedidoId}`, { cache: "no-store" });
        const json = (await res.json()) as { success?: boolean; data?: { pedido?: Pedido }; error?: string };
        if (!res.ok || !json.success || !json.data?.pedido) {
          setError(json.error ?? "Pedido no encontrado.");
          return;
        }
        const p = json.data.pedido;
        setPedido(p);
        setCreditoDatos(p.credito_datos ?? null);
        setClienteId(p.cliente_id);
        setVendedorId(p.vendedor_usuario_id ?? "");
        setFecha(p.fecha);
        setFechaEstimada(p.fecha_estimada ?? "");
        setMoneda(p.moneda === "USD" ? "USD" : "PYG");
        setCondicion(p.condicion_venta);
        const cuotasVal = p.cantidad_cuotas != null ? p.cantidad_cuotas : (p.plazo_dias != null ? Math.max(2, Math.round(p.plazo_dias / 30)) : 2);
        setCantidadCuotas(String(cuotasVal));
        setPlazoDias(String(cuotasVal * 30));
        setEntidadFinId(p.entidad_financiera_id ?? "");
        setDescuentoCab(String(p.descuento ?? "0"));
        setObservaciones(p.observaciones ?? "");
        setItems(
          ((p.items ?? []).map((it, i) => ({
            id: it.id,
            producto_id: it.producto_id,
            descripcion: it.descripcion,
            cantidad: String(it.cantidad),
            precio_unitario: String(it.precio_unitario),
            descuento: String(it.descuento),
            orden: it.orden ?? i,
          })) as Item[]) || [nuevoItem(0)]
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error al cargar pedido.");
      } finally {
        setLoading(false);
      }
    })();
  }, [isNew, pedidoId]);

  const totales = useMemo(() => {
    const subs = items.map(calcularSubtotalLinea);
    const subtotal = subs.reduce((a, b) => a + b, 0);
    const total = Math.max(0, subtotal - Math.max(0, num(descuentoCab)));
    return { subtotal, total };
  }, [items, descuentoCab]);

  const upd = (idx: number, patch: Partial<Item>) =>
    setItems((xs) => xs.map((x, i) => (i === idx ? { ...x, ...patch } : x)));

  const addLinea = () => setItems((xs) => [...xs, nuevoItem(xs.length)]);
  const delLinea = (idx: number) => setItems((xs) => xs.filter((_, i) => i !== idx));

  function handleAgregarDesdePicker(payload: AgregarVentaPayload): boolean {
    const { producto: p, cantidad, precio_input } = payload;
    setItems((prev) => {
      // Si la ultima linea esta vacia (sin producto y sin descripcion), la reemplazamos
      const base = prev.length > 0 && !prev[prev.length - 1].producto_id && !prev[prev.length - 1].descripcion.trim()
        ? prev.slice(0, -1)
        : prev;
      return [
        ...base,
        {
          producto_id: p.id,
          descripcion: p.nombre,
          cantidad: String(cantidad),
          precio_unitario: String(precio_input),
          descuento: "0",
          orden: base.length,
        },
      ];
    });
    return true;
  }

  const buildPayload = () => ({
    cliente_id: clienteId,
    vendedor_usuario_id: vendedorId || null,
    fecha,
    fecha_estimada: fechaEstimada || null,
    moneda,
    condicion_venta: condicion,
    cantidad_cuotas: condicion === "credito" ? Number(cantidadCuotas) || null : null,
    plazo_dias: condicion === "credito" ? (Number(cantidadCuotas) || 0) * 30 || null : null,
    entidad_financiera_id: condicion === "credito" ? (entidadFinId || null) : null,
    descuento: Math.max(0, num(descuentoCab)),
    observaciones: observaciones.trim() || null,
    items: items.map((it, i) => ({
      producto_id: it.producto_id,
      descripcion: it.descripcion.trim(),
      cantidad: num(it.cantidad),
      precio_unitario: num(it.precio_unitario),
      descuento: num(it.descuento),
      orden: i,
    })),
  });

  const guardar = useCallback(async () => {
    setSaving(true);
    setError(null);
    setOkMsg(null);
    try {
      const body = buildPayload();
      if (!body.cliente_id) throw new Error("Seleccioná un cliente.");
      if (body.items.length === 0) throw new Error("Agregá al menos un ítem.");
      for (const [i, it] of body.items.entries()) {
        if (!it.descripcion) throw new Error(`Línea ${i + 1}: falta la descripción.`);
        if (!(it.cantidad > 0)) throw new Error(`Línea ${i + 1}: cantidad > 0.`);
      }
      const res = await apiFetch(isNew ? "/api/pedidos" : `/api/pedidos/${pedidoId}`, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { success?: boolean; data?: { pedido?: Pedido }; error?: string };
      if (!res.ok || !json.success) throw new Error(json.error ?? "No se pudo guardar.");
      if (isNew && json.data?.pedido?.id) {
        router.replace(`/pedidos/${json.data.pedido.id}`);
      } else {
        setOkMsg("Guardado.");
        if (json.data?.pedido) setPedido(json.data.pedido);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al guardar.");
    } finally {
      setSaving(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clienteId, vendedorId, fecha, fechaEstimada, moneda, condicion, cantidadCuotas, entidadFinId, descuentoCab, observaciones, items, isNew, pedidoId, router]);

  const accion = useCallback(
    async (
      path:
        | "confirmar"
        | "cancelar"
        | "facturar"
        | "credito/aceptar"
        | "credito/rechazar",
      payload?: Record<string, unknown>
    ) => {
      if (!pedidoId) return;
      setSaving(true);
      setError(null);
      setOkMsg(null);
      try {
        const res = await apiFetch(`/api/pedidos/${pedidoId}/${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload ?? {}),
        });
        const json = (await res.json()) as {
          success?: boolean;
          data?: { pedido?: Pedido; numero_factura?: string };
          error?: string;
        };
        if (!res.ok || !json.success) throw new Error(json.error ?? "Error.");
        if (json.data?.pedido) setPedido(json.data.pedido);
        if (path === "facturar" && json.data?.numero_factura) {
          setOkMsg(`Factura ${json.data.numero_factura} creada en borrador.`);
        } else if (path === "confirmar" && json.data?.pedido?.estado === "analizando_credito") {
          setOkMsg("Pedido enviado a análisis de crédito.");
        } else if (path === "credito/aceptar") {
          setOkMsg("Crédito aprobado. El pedido quedó listo para facturar.");
        } else if (path === "credito/rechazar") {
          setOkMsg("Crédito rechazado.");
        } else {
          setOkMsg("Listo.");
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error.");
      } finally {
        setSaving(false);
      }
    },
    [pedidoId]
  );

  if (!isNew && loading) {
    return <div className="p-6 text-slate-500">Cargando…</div>;
  }

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto pb-28">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <Link href="/pedidos" className="text-sm text-slate-500 hover:underline inline-flex items-center gap-1">
            <span aria-hidden>←</span> Pedidos
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold text-slate-800">
              {isNew ? "Nuevo pedido" : `Pedido ${pedido?.numero ?? ""}`}
            </h1>
            {pedido ? (
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${ESTADOS_BADGE[pedido.estado]}`}>
                <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" aria-hidden />
                {ESTADOS_LABEL[pedido.estado]}
              </span>
            ) : null}
          </div>
          {pedido ? (
            <div className="mt-1 text-xs text-slate-500">
              {pedido.condicion_venta === "credito" && pedido.entidad_financiera_nombre ? (
                <>Crédito vía <span className="font-medium text-slate-700">{pedido.entidad_financiera_nombre}</span>{pedido.cantidad_cuotas ? ` · ${pedido.cantidad_cuotas} cuotas` : pedido.plazo_dias ? ` · ${pedido.plazo_dias} días` : ""}</>
              ) : pedido.condicion_venta === "contado" ? (
                <>Venta al contado</>
              ) : null}
              {pedido.factura_id ? <> · <span className="text-emerald-700">Factura vinculada</span></> : null}
              {pedido.estado === "credito_rechazado" && pedido.motivo_rechazo_credito ? (
                <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-xs text-rose-700 ring-1 ring-rose-100">
                  Motivo: {pedido.motivo_rechazo_credito}
                </div>
              ) : null}
              {pedido.estado === "anulado" && pedido.motivo_anulacion ? (
                <div className="mt-1 inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 text-xs text-red-700 ring-1 ring-red-100">
                  Motivo: {pedido.motivo_anulacion}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="flex gap-2">
          {pedido && pedido.estado === "borrador" ? (
            <>
              <button
                onClick={() => void accion("confirmar")}
                disabled={saving}
                className="rounded-lg bg-blue-600 text-white px-3 py-2 text-sm hover:bg-blue-700 disabled:opacity-50"
              >
                {pedido.condicion_venta === "credito" ? "Enviar a análisis" : "Confirmar"}
              </button>
              <button
                onClick={() => {
                  const motivo = prompt("Motivo de anulación (opcional):") ?? "";
                  void accion("cancelar", { motivo });
                }}
                disabled={saving}
                className="rounded-lg bg-red-600 text-white px-3 py-2 text-sm hover:bg-red-700 disabled:opacity-50"
              >
                Anular
              </button>
            </>
          ) : null}
          {pedido && pedido.estado === "analizando_credito" ? (
            <>
              <button
                onClick={() => void accion("credito/aceptar")}
                disabled={saving}
                className="rounded-lg bg-emerald-600 text-white px-3 py-2 text-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                Aceptar crédito
              </button>
              <button
                onClick={() => {
                  const motivo = prompt("Motivo del rechazo (opcional):") ?? "";
                  void accion("credito/rechazar", { motivo });
                }}
                disabled={saving}
                className="rounded-lg bg-rose-600 text-white px-3 py-2 text-sm hover:bg-rose-700 disabled:opacity-50"
              >
                Rechazar crédito
              </button>
              <button
                onClick={() => {
                  const motivo = prompt("Motivo de anulación (opcional):") ?? "";
                  void accion("cancelar", { motivo });
                }}
                disabled={saving}
                className="rounded-lg bg-red-600 text-white px-3 py-2 text-sm hover:bg-red-700 disabled:opacity-50"
              >
                Anular
              </button>
            </>
          ) : null}
          {pedido && pedido.estado === "confirmado" ? (
            <>
              <button
                onClick={() => void accion("facturar")}
                disabled={saving}
                className="rounded-lg bg-emerald-600 text-white px-3 py-2 text-sm hover:bg-emerald-700 disabled:opacity-50"
              >
                Facturar
              </button>
              <button
                onClick={() => {
                  const motivo = prompt("Motivo de anulación (opcional):") ?? "";
                  void accion("cancelar", { motivo });
                }}
                disabled={saving}
                className="rounded-lg bg-red-600 text-white px-3 py-2 text-sm hover:bg-red-700 disabled:opacity-50"
              >
                Anular
              </button>
            </>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 text-red-700 p-3 text-sm mb-3">
          {error}
        </div>
      ) : null}
      {okMsg ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 p-3 text-sm mb-3">
          {okMsg}
        </div>
      ) : null}

      <div className="rounded-xl border border-slate-200 bg-white p-4 mb-4 shadow-sm">
        <SeccionTitulo titulo="Datos del pedido" hint="cliente, fechas y condición" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <label className="text-sm">
            <div className="flex items-center justify-between mb-1">
              <span className="text-slate-600">Cliente *</span>
              {!readOnly ? (
                <button
                  type="button"
                  onClick={() => void abrirNuevoCli()}
                  className="text-xs text-[#4FAEB2] hover:underline"
                >
                  + Nuevo
                </button>
              ) : null}
            </div>
            <select
              className={INPUT}
              value={clienteId}
              onChange={(e) => setClienteId(e.target.value)}
              disabled={readOnly}
            >
              <option value="">— Seleccioná —</option>
              {clientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <div className="text-slate-600 mb-1">Vendedor</div>
            <select
              className={INPUT}
              value={vendedorId}
              onChange={(e) => setVendedorId(e.target.value)}
              disabled={readOnly}
            >
              <option value="">—</option>
              {usuarios.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <div className="text-slate-600 mb-1">Fecha</div>
            <input
              type="date"
              className={INPUT}
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
              disabled={readOnly}
            />
          </label>
          <label className="text-sm">
            <div className="text-slate-600 mb-1">Moneda</div>
            <select
              className={INPUT}
              value={moneda}
              onChange={(e) => setMoneda(e.target.value as "PYG" | "USD")}
              disabled={readOnly}
            >
              <option value="PYG">Guaraníes (PYG)</option>
              <option value="USD">Dólares (USD)</option>
            </select>
          </label>
          <label className="text-sm">
            <div className="text-slate-600 mb-1">Condición de venta *</div>
            <select
              className={INPUT}
              value={condicion}
              onChange={(e) => setCondicion(e.target.value as CondicionVenta)}
              disabled={readOnly}
            >
              <option value="contado">Contado</option>
              <option value="credito">Crédito</option>
            </select>
          </label>
          {condicion === "credito" ? (
            <>
              <label className="text-sm">
                <div className="text-slate-600 mb-1">Cuotas *</div>
                <select
                  className={INPUT}
                  value={cantidadCuotas}
                  onChange={(e) => setCantidadCuotas(e.target.value)}
                  disabled={readOnly}
                >
                  {[2, 6, 10, 12, 15, 18].map((n) => (
                    <option key={n} value={String(n)}>
                      {n} cuotas
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-slate-600">Solicitar crédito a *</span>
                  {!readOnly ? (
                    <button
                      type="button"
                      onClick={() => void crearEntidadRapida()}
                      className="text-xs text-[#4FAEB2] hover:underline"
                    >
                      + Nueva
                    </button>
                  ) : null}
                </div>
                <select
                  className={INPUT}
                  value={entidadFinId}
                  onChange={(e) => setEntidadFinId(e.target.value)}
                  disabled={readOnly}
                >
                  <option value="">— Elegí entidad —</option>
                  {entidades.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.nombre}
                      {e.tipo ? ` (${e.tipo})` : ""}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : null}
        </div>
        {condicion === "credito" ? (
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-amber-200 bg-amber-50/70 text-amber-800 text-xs px-3 py-2">
            <div className="flex items-start gap-2">
              <span className="mt-0.5 inline-flex h-4 w-4 flex-none items-center justify-center rounded-full bg-amber-200 text-amber-800 text-[10px] font-bold">i</span>
              <span>Al confirmar se envía como solicitud a la entidad elegida y queda en <b>analizando crédito</b>.</span>
            </div>
            {!isNew && pedidoId ? (
              <button
                type="button"
                onClick={() => setShowFormCredito(true)}
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-50 shrink-0"
              >
                {pedido?.estado === "facturado" || pedido?.estado === "anulado" || pedido?.estado === "confirmado"
                  ? "Ver formulario"
                  : creditoDatos?.completado_at
                    ? "Ver / editar formulario"
                    : "Completar formulario"}
                {creditoDatos?.iva_pdfs?.length ? (
                  <span className="ml-1 inline-flex items-center justify-center rounded-full bg-amber-200 px-1.5 text-[10px] font-bold">{creditoDatos.iva_pdfs.length}/6</span>
                ) : null}
              </button>
            ) : (
              <span className="text-[11px] text-amber-700/80 italic">Guardá el pedido primero para completar el formulario.</span>
            )}
          </div>
        ) : null}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 mb-4 shadow-sm">
        <div className="flex items-center justify-between mb-3 border-b border-slate-100 pb-2">
          <div className="flex items-center gap-2">
            <span className="h-5 w-1 rounded-full bg-[#4FAEB2]" aria-hidden />
            <h2 className="text-sm font-semibold text-slate-800">Ítems</h2>
            <span className="text-xs text-slate-400">· {items.length} línea{items.length === 1 ? "" : "s"}</span>
          </div>
          {!readOnly ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                className="inline-flex items-center gap-1 rounded-md border border-[#4FAEB2] bg-[#4FAEB2] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#3f9699]"
              >
                + Buscar producto
              </button>
              <button
                type="button"
                onClick={addLinea}
                className="inline-flex items-center gap-1 rounded-md border border-[#4FAEB2]/40 bg-[#4FAEB2]/10 px-2.5 py-1 text-xs font-medium text-[#3f9699] hover:bg-[#4FAEB2]/20"
              >
                + Línea libre
              </button>
            </div>
          ) : null}
        </div>
        <div className="overflow-x-auto rounded-lg border border-slate-100">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="text-left py-2 px-3 font-medium">Descripción</th>
                <th className="text-right py-2 px-3 w-24 font-medium">Cant.</th>
                <th className="text-right py-2 px-3 w-32 font-medium">Precio</th>
                <th className="text-right py-2 px-3 w-28 font-medium">Dto.</th>
                <th className="text-right py-2 px-3 w-32 font-medium">Subtotal</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((it, i) => (
                <tr key={i} className="hover:bg-slate-50/60 transition-colors">
                  <td className="py-1 px-2">
                    <BuscadorProducto
                      value={it.descripcion}
                      productoId={it.producto_id}
                      disabled={readOnly}
                      onPickProducto={(p) =>
                        upd(i, {
                          producto_id: p.id,
                          descripcion: p.nombre,
                          precio_unitario: String(p.precio_venta ?? 0),
                        })
                      }
                      onChangeTextoLibre={(v) =>
                        upd(i, { descripcion: v, producto_id: null })
                      }
                    />
                  </td>
                  <td className="py-1 px-2">
                    <input
                      type="number"
                      min={0}
                      step="0.001"
                      className={`${INPUT} text-right`}
                      value={it.cantidad}
                      onChange={(e) => upd(i, { cantidad: e.target.value })}
                      disabled={readOnly}
                    />
                  </td>
                  <td className="py-1 px-2">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className={`${INPUT} text-right`}
                      value={it.precio_unitario}
                      onChange={(e) => upd(i, { precio_unitario: e.target.value })}
                      disabled={readOnly}
                    />
                  </td>
                  <td className="py-1 px-2">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      className={`${INPUT} text-right`}
                      value={it.descuento}
                      onChange={(e) => upd(i, { descuento: e.target.value })}
                      disabled={readOnly}
                    />
                  </td>
                  <td className="py-1 px-2 text-right tabular-nums">
                    {Math.round(calcularSubtotalLinea(it)).toLocaleString("es-PY")}
                  </td>
                  <td className="py-1 px-2 text-right">
                    {!readOnly && items.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => delLinea(i)}
                        className="text-red-500 hover:text-red-700"
                        aria-label="Eliminar línea"
                      >
                        ×
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200">
                <td colSpan={3} />
                <td className="py-2 px-2 text-right text-slate-500">Subtotal</td>
                <td className="py-2 px-2 text-right font-medium tabular-nums">
                  {Math.round(totales.subtotal).toLocaleString("es-PY")}
                </td>
                <td />
              </tr>
              <tr>
                <td colSpan={3} />
                <td className="py-1 px-2 text-right text-slate-500">Descuento global</td>
                <td className="py-1 px-2">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    className={`${INPUT} text-right`}
                    value={descuentoCab}
                    onChange={(e) => setDescuentoCab(e.target.value)}
                    disabled={readOnly}
                  />
                </td>
                <td />
              </tr>
              <tr className="border-t border-slate-200">
                <td colSpan={3} />
                <td className="py-2 px-2 text-right text-slate-500">Total</td>
                <td className="py-2 px-2 text-right font-semibold text-lg tabular-nums">
                  {Math.round(totales.total).toLocaleString("es-PY")}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {condicion === "credito" ? (() => {
        const cuotas = Math.max(1, Number(cantidadCuotas) || 1);
        const total = Math.max(0, Math.round(totales.total));
        const tasaMensual = (Math.max(0, Number(tasaAnualPct) || 0) / 100) / 12;
        const cuotaMensual =
          tasaMensual > 0
            ? (total * tasaMensual) / (1 - Math.pow(1 + tasaMensual, -cuotas))
            : total / cuotas;
        const totalConInteres = cuotaMensual * cuotas;
        const interes = totalConInteres - total;
        const fmt = (n: number) => Math.round(n).toLocaleString("es-PY");
        return (
          <div className="rounded-xl border border-slate-200 bg-white p-4 mb-4 shadow-sm">
            <SeccionTitulo titulo="Simulación de cuotas" hint={`${cuotas} cuotas`} />
            <div className="flex flex-wrap items-end gap-4">
              <div className="flex flex-col">
                <label className="text-xs text-slate-500 mb-1">Tasa anual (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  className={INPUT + " w-28"}
                  value={tasaAnualPct}
                  onChange={(e) => setTasaAnualPct(e.target.value)}
                  disabled={readOnly}
                />
              </div>
              <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Cuota mensual</div>
                  <div className="text-base font-semibold tabular-nums text-slate-800">{fmt(cuotaMensual)}</div>
                </div>
                <div className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Interés total</div>
                  <div className="text-base font-semibold tabular-nums text-slate-800">{fmt(interes)}</div>
                </div>
                <div className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Total con interés</div>
                  <div className="text-base font-semibold tabular-nums text-slate-800">{fmt(totalConInteres)}</div>
                </div>
                <div className="rounded-md border border-slate-100 bg-slate-50 px-3 py-2">
                  <div className="text-[10px] uppercase tracking-wide text-slate-500">Capital</div>
                  <div className="text-base font-semibold tabular-nums text-slate-800">{fmt(total)}</div>
                </div>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-slate-500 italic">
              Sistema francés (cuotas iguales). Ajustá la tasa anual cuando tengas la de la entidad financiera.
            </p>
          </div>
        );
      })() : null}

      <div className="rounded-xl border border-slate-200 bg-white p-4 mb-4 shadow-sm">
        <SeccionTitulo titulo="Observaciones" hint="opcional" />
        <textarea
          className={INPUT}
          rows={3}
          value={observaciones}
          onChange={(e) => setObservaciones(e.target.value)}
          disabled={readOnly}
          placeholder="Notas internas, instrucciones de entrega, condiciones especiales…"
        />
      </div>

      {!readOnly ? (
        <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur shadow-[0_-4px_12px_-6px_rgba(0,0,0,0.08)]">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex items-baseline gap-2">
              <span className="text-xs uppercase tracking-wide text-slate-500">Total</span>
              <span className="text-xl font-semibold text-slate-800 tabular-nums">
                {Math.round(totales.total).toLocaleString("es-PY")}
              </span>
              <span className="text-xs text-slate-400">{moneda === "PYG" ? "Gs." : "USD"}</span>
            </div>
            <div className="flex gap-2">
              <Link
                href="/pedidos"
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm hover:bg-slate-50"
              >
                Volver
              </Link>
              <button
                onClick={() => void guardar()}
                disabled={saving}
                className="rounded-lg bg-[#4FAEB2] text-white px-5 py-2 text-sm font-medium hover:bg-[#3f9699] disabled:opacity-50 shadow-sm"
              >
                {saving ? "Guardando…" : isNew ? "Crear pedido" : "Guardar cambios"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {showFormCredito && pedidoId ? (
        <FormularioCreditoModal
          pedidoId={pedidoId}
          clienteId={clienteId || null}
          initial={creditoDatos}
          readOnly={
            pedido?.estado === "facturado" ||
            pedido?.estado === "anulado" ||
            pedido?.estado === "confirmado"
          }
          onClose={() => setShowFormCredito(false)}
          onSaved={(d) => setCreditoDatos(d)}
        />
      ) : null}

      {showNuevoCli ? (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4"
          onClick={() => setShowNuevoCli(false)}
        >
          <div
            className="bg-white rounded-xl shadow-xl w-full max-w-md p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-lg font-semibold text-slate-800">Nuevo cliente</h2>
              <button
                type="button"
                onClick={() => setShowNuevoCli(false)}
                className="text-slate-400 hover:text-slate-600"
                aria-label="Cerrar"
              >
                ×
              </button>
            </div>
            {errorCli ? (
              <div className="rounded-lg border border-red-200 bg-red-50 text-red-700 p-2 text-sm mb-2">
                {errorCli}
              </div>
            ) : null}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="text-sm sm:col-span-2">
                <div className="text-slate-600 mb-1">Nombre / Razón social *</div>
                <input
                  className={INPUT}
                  value={nuevoCli.nombre}
                  onChange={(e) => setNuevoCli((s) => ({ ...s, nombre: e.target.value }))}
                  autoFocus
                />
              </label>
              <label className="text-sm">
                <div className="text-slate-600 mb-1">Tipo</div>
                <select
                  className={INPUT}
                  value={nuevoCli.tipo_cliente}
                  onChange={(e) =>
                    setNuevoCli((s) => ({ ...s, tipo_cliente: e.target.value as "empresa" | "persona" }))
                  }
                >
                  <option value="empresa">Empresa</option>
                  <option value="persona">Persona</option>
                </select>
              </label>
              <label className="text-sm">
                <div className="text-slate-600 mb-1">RUC / Cédula</div>
                <input
                  className={INPUT}
                  value={nuevoCli.ruc}
                  onChange={(e) => setNuevoCli((s) => ({ ...s, ruc: e.target.value }))}
                />
              </label>
              <label className="text-sm">
                <div className="text-slate-600 mb-1">Teléfono</div>
                <input
                  className={INPUT}
                  value={nuevoCli.telefono}
                  onChange={(e) => setNuevoCli((s) => ({ ...s, telefono: e.target.value }))}
                />
              </label>
              <label className="text-sm">
                <div className="text-slate-600 mb-1">Email</div>
                <input
                  type="email"
                  className={INPUT}
                  value={nuevoCli.email}
                  onChange={(e) => setNuevoCli((s) => ({ ...s, email: e.target.value }))}
                />
              </label>
              <label className="text-sm sm:col-span-2">
                <div className="text-slate-600 mb-1">Tipo de servicio *</div>
                <select
                  className={INPUT}
                  value={nuevoCli.tipo_servicio}
                  onChange={(e) =>
                    setNuevoCli((s) => ({ ...s, tipo_servicio: e.target.value }))
                  }
                >
                  <option value="">— Elegí —</option>
                  {tiposServicio.map((t) => (
                    <option key={t.slug} value={t.slug}>
                      {t.nombre}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={() => setShowNuevoCli(false)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void crearCliente()}
                disabled={guardandoCli}
                className="rounded-lg bg-[#4FAEB2] text-white px-3 py-2 text-sm font-medium hover:bg-[#3f9699] disabled:opacity-50"
              >
                {guardandoCli ? "Guardando…" : "Crear cliente"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ProductPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onAgregar={handleAgregarDesdePicker}
        excludeIds={items.map((i) => i.producto_id).filter((x): x is string => !!x)}
        moneda={moneda === "PYG" ? "GS" : "USD"}
        tipoCambio={1}
        ivaDefault="10%"
      />
    </div>
  );
}
