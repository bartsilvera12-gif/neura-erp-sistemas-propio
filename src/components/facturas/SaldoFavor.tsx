"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Wallet } from "lucide-react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import { CapaModal, ALTO_MAX_MODAL } from "@/erp2/components/CapaModal";

/**
 * Saldo a favor de clientes (UI): el pago de una factura anulada queda a favor del cliente
 * y después se aplica a otras facturas, por el total o por una parte.
 */

export type SaldoFavorAplicacion = { factura_id: string; numero_factura: string | null; monto: number; fecha: string; automatica: boolean };
export type SaldoFavorItem = {
  id: string; cliente_id: string; cliente_nombre?: string | null; monto: number; saldo: number; moneda: string;
  metodo_pago: string | null; fecha_pago: string | null; referencia: string | null; banco_origen: string | null; titular: string | null;
  factura_origen_id: string | null; numero_factura_origen: string | null; motivo: string | null; created_at: string;
  aplicaciones: SaldoFavorAplicacion[];
};
type Respuesta = { disponible: number; disponible_usd: number; saldos: SaldoFavorItem[] };

const METODO: Record<string, string> = {
  efectivo: "Efectivo", transferencia: "Transferencia", cheque: "Cheque", tarjeta: "Tarjeta", otro: "Otro", saldo_favor: "Saldo a favor",
};
const fmtFecha = (s: string | null) => { if (!s) return "—"; const [y, m, d] = s.slice(0, 10).split("-"); return `${d}/${m}/${y}`; };
const fmtMonto = (n: number, moneda: string) => `${moneda === "USD" ? "USD" : "Gs."} ${Number(n).toLocaleString(moneda === "USD" ? "en-US" : "es-PY")}`;

/** De dónde salió la plata: método, banco, fecha y número de operación. */
export function origenSaldoFavor(s: SaldoFavorItem): string {
  const partes = [
    [METODO[s.metodo_pago ?? ""] ?? s.metodo_pago ?? "Pago", s.banco_origen].filter(Boolean).join(" "),
    s.fecha_pago ? `del ${fmtFecha(s.fecha_pago)}` : null,
    s.referencia ? `N° de operación ${s.referencia}` : null,
  ].filter(Boolean);
  return partes.join(" · ");
}

/** Saldo a favor de un cliente (o de toda la empresa si `clienteId` es null). */
export function useSaldosFavor(clienteId: string | null | undefined, opts: { todos?: boolean } = {}) {
  const [data, setData] = useState<Respuesta>({ disponible: 0, disponible_usd: 0, saldos: [] });
  const [cargando, setCargando] = useState(false);
  const activo = opts.todos === true || !!clienteId;
  const recargar = useCallback(async () => {
    if (!activo) return;
    setCargando(true);
    try {
      const qs = clienteId ? `?cliente_id=${encodeURIComponent(clienteId)}` : "";
      const res = await fetchWithSupabaseSession(`/api/cobranzas/saldos-favor${qs}`);
      const j = (await res.json().catch(() => ({}))) as { success?: boolean; data?: Respuesta };
      if (res.ok && j.success && j.data) setData(j.data);
    } catch {
      /* sin saldo a favor a la vista: no rompe la pantalla */
    } finally {
      setCargando(false);
    }
  }, [clienteId, activo]);
  useEffect(() => { void recargar(); }, [recargar]);
  return { ...data, cargando, recargar };
}

const CLAVE_ABIERTO = "saldo-favor-detalle-abierto";

/**
 * Saldo a favor, su origen y a qué facturas se aplicó. No se muestra si nunca hubo.
 * Es un renglón que se despliega: cerrado muestra solo cuánto hay disponible; abierto,
 * el detalle. En la ficha de un cliente arranca cerrado y recuerda cómo lo dejó el usuario.
 */
export function SaldoFavorPanel({ saldos, disponible, disponibleUsd = 0, mostrarCliente = false, titulo = "Saldo a favor", clienteId, onDescontado }: {
  saldos: SaldoFavorItem[]; disponible: number; disponibleUsd?: number; mostrarCliente?: boolean; titulo?: string;
  /** Con cliente: ofrece descontar ahora el saldo de sus facturas de suscripción pendientes. */
  clienteId?: string | null;
  onDescontado?: () => void | Promise<void>;
}) {
  const [descontando, setDescontando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  // La lista de toda la empresa (Cobranzas) es para leerla: arranca abierta. La de un cliente, cerrada.
  const [abierto, setAbierto] = useState<boolean>(() => {
    if (mostrarCliente) return true;
    try { return window.localStorage.getItem(CLAVE_ABIERTO) === "1"; } catch { return false; }
  });
  function alternar() {
    setAbierto((v) => {
      if (!mostrarCliente) { try { window.localStorage.setItem(CLAVE_ABIERTO, v ? "0" : "1"); } catch { /* sin storage */ } }
      return !v;
    });
  }
  if (saldos.length === 0) return null;
  const usados = saldos.reduce((n, s) => n + s.aplicaciones.length, 0);
  const hay = disponible > 0 || disponibleUsd > 0;
  async function descontar() {
    if (!clienteId) return;
    setDescontando(true); setAviso(null);
    try {
      const res = await fetchWithSupabaseSession("/api/cobranzas/saldos-favor", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cliente_id: clienteId }),
      });
      const j = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string; data?: { facturas: number; aplicado: number } };
      if (!res.ok || !j.success) { setAviso(j.error ?? `Error ${res.status}`); return; }
      setAviso(j.data && j.data.facturas > 0
        ? `Se descontaron ${fmtMonto(j.data.aplicado, "GS")} de ${j.data.facturas} factura(s).`
        : "No hay facturas de suscripción pendientes para descontar.");
      await onDescontado?.();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "Error de red");
    } finally {
      setDescontando(false);
    }
  }
  return (
    <div className={`rounded-xl border ${hay ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-white"}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
        <button type="button" onClick={alternar} aria-expanded={abierto}
          className="group flex min-w-0 flex-1 items-center gap-2 text-left">
          <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${hay ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-400"}`}>
            <Wallet className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
          </span>
          <span className="text-xs font-semibold text-slate-700">{titulo}</span>
          <span className={`text-sm font-bold tabular-nums ${hay ? "text-emerald-700" : "text-slate-400"}`}>
            {fmtMonto(disponible, "GS")}{disponibleUsd > 0 ? ` + ${fmtMonto(disponibleUsd, "USD")}` : ""}
          </span>
          <span className="truncate text-[11px] text-slate-400">
            {hay ? "disponible" : usados > 0 ? "ya se usó todo" : "disponible"}
          </span>
        </button>
        {clienteId && hay && (
          <button type="button" disabled={descontando} onClick={() => void descontar()}
            className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-50">
            {descontando ? "Descontando…" : "Descontar ahora"}
          </button>
        )}
        <button type="button" onClick={alternar} aria-expanded={abierto}
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#3F8E91] transition hover:bg-[#4FAEB2]/10">
          {abierto ? "Ocultar detalle" : "Ver detalle"}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${abierto ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </div>
      {aviso && <p className="px-3 pb-2 text-xs font-medium text-slate-700">{aviso}</p>}
      {abierto && (
      <div className="border-t border-slate-200/70 px-3 pb-3 pt-2">
      <p className="text-[11px] leading-relaxed text-slate-500">
        Se descuenta solo de las facturas de suscripción pendientes y de las próximas que se generen. Si no alcanza para una factura, cobra lo que queda y el resto sigue a pagar.
      </p>
      <ul className="mt-2 space-y-2">
        {saldos.map((s) => (
          <li key={s.id} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold text-slate-800">
                {mostrarCliente && (
                  <Link href={`/clientes/${s.cliente_id}`} className="text-[#3F8E91] hover:underline">{s.cliente_nombre ?? "Cliente"}</Link>
                )}
                {mostrarCliente ? " · " : ""}{origenSaldoFavor(s)}
              </p>
              <p className="tabular-nums">
                <span className={`font-bold ${s.saldo > 0 ? "text-emerald-700" : "text-slate-400"}`}>{fmtMonto(s.saldo, s.moneda)}</span>
                <span className="text-slate-400"> de {fmtMonto(s.monto, s.moneda)}</span>
              </p>
            </div>
            <p className="mt-0.5 text-slate-500">
              Quedó a favor al anular la factura{" "}
              {s.factura_origen_id
                ? <Link href={`/facturas/${s.factura_origen_id}`} className="font-medium text-[#3F8E91] hover:underline">{s.numero_factura_origen ?? "anulada"}</Link>
                : "de origen"}
              {s.motivo ? ` — ${s.motivo}` : ""}
            </p>
            {s.aplicaciones.length > 0 && (
              <ul className="mt-1.5 space-y-0.5 border-t border-slate-100 pt-1.5 text-slate-600">
                {s.aplicaciones.map((a, i) => (
                  <li key={`${a.factura_id}-${i}`} className="flex flex-wrap items-baseline justify-between gap-2">
                    <span>
                      {fmtFecha(a.fecha)} · descontado de{" "}
                      <Link href={`/facturas/${a.factura_id}`} className="font-medium text-[#3F8E91] hover:underline">{a.numero_factura ?? "factura"}</Link>
                      {a.automatica ? " (automático)" : ""}
                    </span>
                    <span className="tabular-nums font-semibold text-slate-700">− {fmtMonto(a.monto, s.moneda)}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      </div>
      )}
    </div>
  );
}

/** Lista de saldos a favor de toda la empresa (Cobranzas). Se carga sola; no se muestra si no hay. */
export function SaldosFavorCobranzas() {
  const { saldos, disponible, disponible_usd } = useSaldosFavor(null, { todos: true });
  const [soloDisponibles, setSoloDisponibles] = useState(true);
  if (saldos.length === 0) return null;
  const visibles = soloDisponibles ? saldos.filter((s) => s.saldo > 0) : saldos;
  return (
    <div className="space-y-2">
      <SaldoFavorPanel saldos={visibles} disponible={disponible} disponibleUsd={disponible_usd}
        mostrarCliente titulo="Saldos a favor de clientes" />
      {visibles.length === 0 && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">No hay saldos a favor disponibles.</p>
      )}
      <button type="button" onClick={() => setSoloDisponibles((v) => !v)} className="text-xs font-medium text-[#3F8E91] hover:underline">
        {soloDisponibles ? "Ver también los ya aplicados" : "Ver solo los disponibles"}
      </button>
    </div>
  );
}

/**
 * Acción "Aplicar saldo a favor" sobre una factura pendiente. No se muestra si la factura
 * no tiene saldo o el cliente no tiene saldo a favor en esa moneda.
 */
export function AplicarSaldoFavorButton({ facturaId, numeroFactura, saldoFactura, estado, moneda = "GS", disponible, variant = "full", onAplicado }: {
  facturaId: string; numeroFactura?: string; saldoFactura: number; estado: string; moneda?: string;
  /** Saldo a favor disponible del cliente en la moneda de la factura. */
  disponible: number;
  variant?: "full" | "compact" | "icon";
  onAplicado?: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [monto, setMonto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const est = String(estado ?? "").trim();
  if (est === "Anulado" || est === "Corregida NC" || !(saldoFactura > 0) || !(disponible > 0)) return null;
  const maximo = Math.min(saldoFactura, disponible);

  async function confirmar() {
    setError(null);
    const n = Number(String(monto).replace(/[.\s]/g, "").replace(",", "."));
    if (!Number.isFinite(n) || n <= 0) { setError("Ingresá un monto mayor a 0."); return; }
    if (n > maximo) { setError(`El máximo que se puede aplicar es ${fmtMonto(maximo, moneda)}.`); return; }
    setEnviando(true);
    try {
      const res = await fetchWithSupabaseSession(`/api/facturas/${facturaId}/aplicar-saldo-favor`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ monto: n }),
      });
      const j = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !j.success) { setError(j.error ?? `Error ${res.status}`); return; }
      setOpen(false);
      await onAplicado?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error de red");
    } finally {
      setEnviando(false);
    }
  }

  const cls = variant === "icon"
    ? "inline-flex items-center justify-center w-8 h-8 rounded-lg border border-transparent transition-colors text-emerald-600 hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700"
    : variant === "compact"
    ? "inline-flex items-center justify-center rounded-lg border border-emerald-200 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50"
    : "inline-flex items-center justify-center rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:border-emerald-400 hover:bg-emerald-50";

  return (
    <>
      <button type="button" className={cls} aria-label="Aplicar saldo a favor"
        title={variant === "icon" ? `Aplicar saldo a favor (disponible ${fmtMonto(disponible, moneda)})` : "Pagar esta factura con el saldo a favor del cliente"}
        onClick={() => { setMonto(String(maximo)); setError(null); setOpen(true); }}>
        {variant === "icon" ? <Wallet className="w-4 h-4" strokeWidth={1.75} /> : "Aplicar saldo a favor"}
      </button>
      {open && (
        <CapaModal onClose={enviando ? undefined : () => setOpen(false)} z="z-[120]">
          <div className={`flex w-full max-w-md flex-col rounded-xl border border-slate-200 bg-white shadow-xl ${ALTO_MAX_MODAL}`}>
            <div className="shrink-0 border-b border-slate-100 px-5 py-4">
              <h4 className="text-sm font-bold text-slate-900">Aplicar saldo a favor{numeroFactura ? ` a ${numeroFactura}` : ""}</h4>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg bg-emerald-50 px-3 py-2">
                  <dt className="text-xs text-slate-500">Saldo a favor disponible</dt>
                  <dd className="font-bold tabular-nums text-emerald-700">{fmtMonto(disponible, moneda)}</dd>
                </div>
                <div className="rounded-lg bg-slate-50 px-3 py-2">
                  <dt className="text-xs text-slate-500">Saldo de la factura</dt>
                  <dd className="font-bold tabular-nums text-slate-800">{fmtMonto(saldoFactura, moneda)}</dd>
                </div>
              </dl>
              <label className="block text-xs font-semibold text-slate-600">
                Monto a aplicar
                <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="numeric"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-300" />
              </label>
              <button type="button" onClick={() => setMonto(String(maximo))} className="text-xs font-medium text-[#3F8E91] hover:underline">
                Aplicar el máximo ({fmtMonto(maximo, moneda)})
              </button>
              <p className="text-xs leading-relaxed text-slate-500">
                Se descuenta del saldo a favor del cliente y baja el saldo de la factura. No ingresa plata nueva al banco.
              </p>
              {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-slate-100 px-5 py-3">
              <button type="button" disabled={enviando} onClick={() => setOpen(false)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Cancelar</button>
              <button type="button" disabled={enviando} onClick={() => void confirmar()}
                className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                {enviando ? "Aplicando…" : "Aplicar saldo a favor"}
              </button>
            </div>
          </div>
        </CapaModal>
      )}
    </>
  );
}
