"use client";

/**
 * /ventas/seguimiento — el recorrido de cada venta en una pantalla: presupuestos por cerrar,
 * pedidos en curso, lo que hay que cobrar en caja y lo vendido en el mes (con su comisión).
 * Cada tarjeta abre su ficha. Solo muestra: las acciones están en cada ficha.
 */
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ClipboardList, FileText, Loader2, PackageCheck, Receipt, RefreshCw, Store, Truck } from "lucide-react";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { clienteConfig } from "@/erp2/cliente.config";
import { estadoPedido, fechaCorta, fechaHora, gs } from "@/erp2/modules/pedidos/comun";
import { estadoPresu, textoValidez } from "@/erp2/modules/presupuestos/venta";

const TEAL = clienteConfig.color;

type Presu = { id: string; numero: number; estado: string; cliente_nombre: string; total: number; vendedor_nombre: string | null; dias_para_vencer: number; enviado_at: string | null };
type Pedido = {
  id: string; numero: number; estado: string; modalidad: "retiro" | "delivery"; origen: string; cliente_nombre: string; total: number; vendedor_nombre: string | null;
  fecha_entrega: string | null; fastrax_estado: string | null; fastrax_pedido_id: number | null; tiene_fastrax: boolean;
};
type Vendido = {
  venta_id: string; numero_control: string; total: number; created_at: string; vendedor_nombre: string; comision: number; cliente_nombre: string;
  pedido_id: string | null; pedido_numero: number | null; presupuesto_id: string | null; presupuesto_numero: number | null;
};
type Resp = { mes: string; ve_todo: boolean; vendedores: { id: string; nombre: string }[]; presupuestos: Presu[]; en_curso: Pedido[]; por_cobrar: Pedido[]; vendidos: Vendido[] };

const suma = (xs: { total: number }[]) => xs.reduce((s, x) => s + (Number(x.total) || 0), 0);
const TARJETA = "block rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:border-slate-300 hover:shadow";

export default function Seguimiento() {
  const [vendedor, setVendedor] = useState("");
  const [mes, setMes] = useState("");
  const [data, setData] = useState<Resp | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const s = new URLSearchParams();
      if (vendedor) s.set("vendedor", vendedor);
      if (mes) s.set("mes", mes);
      setData(await apiFetch<Resp>(`/api/pedidos/seguimiento?${s}`));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el seguimiento");
    } finally {
      setCargando(false);
    }
  }, [vendedor, mes]);
  useEffect(() => { void cargar(); }, [cargar]);

  const comisionMes = (data?.vendidos ?? []).reduce((s, x) => s + (Number(x.comision) || 0), 0);

  return (
    <div className="space-y-5 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: TEAL }}>Ventas</p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">Seguimiento de ventas</h1>
          <p className="mt-1 text-[13px] text-slate-500 sm:text-sm">
            {data && !data.ve_todo ? "Tus ventas, paso a paso: " : "Cada venta, paso a paso: "}del presupuesto al cobro en caja. Tocá una tarjeta para abrirla.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/ventas/presupuestos" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300"><FileText className="h-4 w-4" /> Presupuestos</Link>
          <Link href="/ventas/pedidos" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-300"><ClipboardList className="h-4 w-4" /> Pedidos</Link>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {data?.ve_todo ? (
          <select value={vendedor} onChange={(e) => setVendedor(e.target.value)} aria-label="Vendedor" className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
            <option value="">Todos los vendedores</option>
            {data.vendedores.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
          </select>
        ) : null}
        <label className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600">
          Vendido en
          <input type="month" value={mes || data?.mes || ""} onChange={(e) => setMes(e.target.value)} className="bg-transparent text-sm font-medium text-slate-800 outline-none" />
        </label>
        <button type="button" onClick={() => void cargar()} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-600 hover:border-slate-300" title="Actualizar" aria-label="Actualizar">
          <RefreshCw className={`h-4 w-4 ${cargando ? "animate-spin" : ""}`} />
        </button>
      </div>

      {error ? <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}

      {!data ? (
        <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 2xl:grid-cols-4">
          <Columna n={1} titulo="Presupuestos por cerrar" ayuda="Esperan la respuesta del cliente o ya están aceptados." cantidad={data.presupuestos.length} total={suma(data.presupuestos)}
            vacio="No hay presupuestos abiertos.">
            {data.presupuestos.map((p) => {
              const e = estadoPresu(p.estado);
              return (
                <Link key={p.id} href={`/ventas/presupuestos?presupuesto=${p.id}`} className={TARJETA}>
                  <Cabecera titulo={`Presupuesto #${p.numero}`} etiqueta={e.label} cls={e.cls} />
                  <p className="mt-1 truncate text-sm text-slate-700">{p.cliente_nombre}</p>
                  <p className={`mt-0.5 text-xs ${p.dias_para_vencer <= 2 ? "font-semibold text-amber-700" : "text-slate-400"}`}>{textoValidez(p.dias_para_vencer)}{p.enviado_at ? " · ya enviado" : " · sin enviar"}</p>
                  <Pie total={p.total} vendedor={p.vendedor_nombre} />
                </Link>
              );
            })}
          </Columna>

          <Columna n={2} titulo="Pedidos en curso" ayuda="Confirmar, pedir a Fastrax, preparar y entregar." cantidad={data.en_curso.length} total={suma(data.en_curso)}
            vacio="No hay pedidos en preparación.">
            {data.en_curso.map((p) => <TarjetaPedido key={p.id} p={p} />)}
          </Columna>

          <Columna n={3} titulo="Por cobrar en caja" ayuda="Listos o entregados: falta hacer la venta." cantidad={data.por_cobrar.length} total={suma(data.por_cobrar)}
            vacio="No hay nada esperando en caja." resaltar={data.por_cobrar.length > 0}>
            {data.por_cobrar.map((p) => <TarjetaPedido key={p.id} p={p} cobrar />)}
          </Columna>

          <Columna n={4} titulo="Vendido en el mes" ayuda={`Ventas con vendedor. Comisión: ${gs(comisionMes)}.`} cantidad={data.vendidos.length} total={suma(data.vendidos)}
            vacio="Todavía no hay ventas con vendedor en este mes.">
            {data.vendidos.map((v) => (
              <div key={v.venta_id} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
                <Cabecera titulo={`Venta ${v.numero_control}`} etiqueta="Cobrada" cls="bg-emerald-50 text-emerald-700 ring-emerald-200" />
                <p className="mt-1 truncate text-sm text-slate-700">{v.cliente_nombre}</p>
                <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-400">
                  <span>{fechaHora(v.created_at)}</span>
                  {v.presupuesto_id ? <Link href={`/ventas/presupuestos?presupuesto=${v.presupuesto_id}`} className="font-medium text-slate-600 hover:underline">Presupuesto #{v.presupuesto_numero}</Link> : null}
                  {v.pedido_id ? <Link href={`/ventas/pedidos?pedido=${v.pedido_id}`} className="font-medium text-slate-600 hover:underline">Pedido #{v.pedido_numero}</Link> : null}
                </p>
                <Pie total={v.total} vendedor={v.vendedor_nombre} extra={`Comisión ${gs(v.comision)}`} />
              </div>
            ))}
          </Columna>
        </div>
      )}
    </div>
  );
}

function TarjetaPedido({ p, cobrar }: { p: Pedido; cobrar?: boolean }) {
  const e = estadoPedido(p.estado);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <Link href={`/ventas/pedidos?pedido=${p.id}`} className="block hover:opacity-80">
        <Cabecera titulo={`Pedido #${p.numero}`} etiqueta={e.label} cls={e.cls} />
        <p className="mt-1 truncate text-sm text-slate-700">{p.cliente_nombre}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1">{p.modalidad === "delivery" ? <Truck className="h-3 w-3" /> : <Store className="h-3 w-3" />}{p.modalidad === "delivery" ? "Delivery" : "Retira"}{p.fecha_entrega ? ` · ${fechaCorta(p.fecha_entrega)}` : ""}</span>
          {p.fastrax_estado === "enviado" ? <span className="inline-flex items-center gap-1 font-medium text-emerald-700"><PackageCheck className="h-3 w-3" /> Fastrax Nº {p.fastrax_pedido_id ?? "—"}</span>
            : p.fastrax_estado === "error" ? <span className="font-semibold text-rose-600">Fastrax: falló el envío</span>
            : p.fastrax_estado === "pendiente" ? <span className="font-medium text-amber-700">Enviando a Fastrax…</span>
            : p.tiene_fastrax ? <span className="font-medium text-amber-700">Falta pedir a Fastrax</span> : null}
        </p>
        <Pie total={p.total} vendedor={p.vendedor_nombre} />
      </Link>
      {cobrar ? (
        <Link href={`/caja/nueva?pedido_venta=${p.id}`} className="mt-2 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-white" style={{ backgroundColor: TEAL }}>
          <Receipt className="h-4 w-4" /> Cobrar en caja
        </Link>
      ) : null}
    </div>
  );
}

function Columna({ n, titulo, ayuda, cantidad, total, vacio, resaltar, children }: { n: number; titulo: string; ayuda: string; cantidad: number; total: number; vacio: string; resaltar?: boolean; children: React.ReactNode }) {
  return (
    <section className={`rounded-2xl border p-3 ${resaltar ? "border-amber-200 bg-amber-50/50" : "border-slate-200 bg-slate-50"}`}>
      <div className="flex items-start gap-2.5 px-1 pb-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: TEAL }}>{n}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-slate-900">{titulo} <span className="ml-1 rounded-md bg-white px-1.5 text-xs font-semibold text-slate-500 ring-1 ring-slate-200">{cantidad}</span></h2>
          <p className="text-xs text-slate-500">{ayuda}</p>
          <p className="mt-1 text-sm font-semibold tabular-nums text-slate-800">{gs(total)}</p>
        </div>
      </div>
      <div className="space-y-2">
        {cantidad === 0 ? <p className="rounded-xl border border-dashed border-slate-200 bg-white px-3 py-5 text-center text-sm text-slate-400">{vacio}</p> : children}
      </div>
    </section>
  );
}

function Cabecera({ titulo, etiqueta, cls }: { titulo: string; etiqueta: string; cls: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-sm font-semibold text-slate-900">{titulo}</span>
      <span className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${cls}`}>{etiqueta}</span>
    </div>
  );
}

function Pie({ total, vendedor, extra }: { total: number; vendedor: string | null; extra?: string }) {
  return (
    <div className="mt-2 flex items-end justify-between gap-2 border-t border-slate-100 pt-2">
      <span className="min-w-0 truncate text-xs text-slate-500">{vendedor ?? "Sin vendedor"}{extra ? <span className="block font-semibold text-emerald-700">{extra}</span> : null}</span>
      <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{gs(total)}</span>
    </div>
  );
}
