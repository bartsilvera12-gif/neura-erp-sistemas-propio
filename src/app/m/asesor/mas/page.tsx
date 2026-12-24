"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useAppCompleta } from "@/shared/hooks/useAppCompleta";
import { useMisModulos } from "@/shared/hooks/useMisModulos";
import AsesorTabBar from "../AsesorTabBar";
import { familiasVisibles } from "./menu";

/** Menú "Más" de la app: los módulos que la persona tiene habilitados en la web. */
export default function MAsesorMasPage() {
  const { appCompleta, email } = useAppCompleta();
  const { modulos, isLoading, error } = useMisModulos();
  const familias = familiasVisibles(new Set(modulos.map((m) => (m.slug ?? "").trim().toLowerCase())), email);

  return (
    <div className="flex h-svh min-h-0 flex-col bg-slate-50">
      <header
        className="shrink-0 bg-[#3F8E91] px-4 pb-3 text-white shadow-sm"
        style={{ paddingTop: "calc(env(safe-area-inset-top) + 0.75rem)" }}
      >
        <h1 className="text-base font-semibold">Más</h1>
        <p className="text-[11px] text-white/80">Todos tus módulos</p>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
        {appCompleta === false ? (
          <p className="p-6 text-center text-sm text-slate-500">
            Tu usuario no tiene habilitada esta vista.
            <Link href="/m/asesor" className="mt-3 block text-[#3F8E91] underline">
              Volver a mis conversaciones
            </Link>
          </p>
        ) : appCompleta === null || isLoading ? (
          <p className="p-6 text-center text-sm text-slate-400 animate-pulse">Cargando…</p>
        ) : error ? (
          <p className="m-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error.message}</p>
        ) : (
          familias.map((f) => (
            <section key={f.titulo} className="pt-4">
              <h2 className="px-4 pb-1.5 text-[12px] font-semibold text-slate-500">{f.titulo}</h2>
              <ul className="divide-y divide-slate-100 border-y border-slate-100 bg-white">
                {f.items.map((it) => (
                  <li key={it.href}>
                    <Link
                      href={it.href}
                      className="flex min-h-[48px] items-center justify-between gap-3 px-4 text-[14px] text-slate-800 active:bg-slate-50"
                    >
                      {it.label}
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
        <div className="h-4" />
      </main>

      <AsesorTabBar />
    </div>
  );
}
