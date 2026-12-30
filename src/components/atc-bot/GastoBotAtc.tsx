"use client";

import { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";

type Gasto = { hoy: number; mes: number; total: number; llamadas: number; llamadas_hoy: number };

const usd = (n: number) => n.toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Lo que lleva gastado el bot de ATC (mismo formato que el de Neurita). Solo lo ven ATC y admin. */
export default function GastoBotAtc() {
  const [g, setG] = useState<Gasto | null>(null);
  useEffect(() => {
    let vivo = true;
    const traer = () =>
      fetchWithSupabaseSession("/api/atc-bot/gastos", { cache: "no-store" })
        .then((r) => r.json())
        .then((j: { ok?: boolean; visible?: boolean } & Partial<Gasto>) => {
          if (!vivo || !j?.ok || !j.visible) return;
          setG({ hoy: j.hoy ?? 0, mes: j.mes ?? 0, total: j.total ?? 0, llamadas: j.llamadas ?? 0, llamadas_hoy: j.llamadas_hoy ?? 0 });
        })
        .catch(() => {});
    traer();
    const t = setInterval(traer, 60_000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, []);
  if (!g) return null;
  return (
    <div
      className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      title={`${g.llamadas_hoy} respuestas hoy · ${g.llamadas} en total · este mes US$ ${usd(g.mes)}`}
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-500">
        <Bot className="h-4 w-4" aria-hidden />
      </span>
      <div className="flex items-center gap-3.5">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Bot ATC hoy</p>
          <p className="text-[13px] font-semibold text-slate-700">US$ {usd(g.hoy)}</p>
        </div>
        <span className="h-7 w-px bg-slate-200" aria-hidden />
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Total</p>
          <p className="text-[13px] font-semibold text-slate-700">US$ {usd(g.total)}</p>
        </div>
      </div>
    </div>
  );
}
