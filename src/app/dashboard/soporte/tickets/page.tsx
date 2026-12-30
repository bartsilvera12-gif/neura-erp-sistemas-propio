"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { Bug, ListChecks, Plus } from "lucide-react";
import { PESTANAS_TICKETS } from "@/lib/soporte/dominio";
import GastoNeurita from "../_ui/GastoNeurita";
import GastoBotAtc from "@/components/atc-bot/GastoBotAtc";
import TablaTickets from "../_ui/TablaTickets";
import ReportarSistemaModal from "../_ui/ReportarSistemaModal";
import { Cargando, Encabezado, Pagina, claseBoton } from "../_ui/ui";

export default function SoporteTicketsPage() {
  const [reportar, setReportar] = useState(false);
  return (
    <Pagina>
      <Encabezado
        titulo="Tickets"
        subtitulo="Listado de tickets de soporte"
        icono={ListChecks}
        tono="celeste"
        acciones={
          <div className="flex flex-wrap items-center gap-3">
            <GastoNeurita />
            <GastoBotAtc />
            <button type="button" onClick={() => setReportar(true)} className={claseBoton("secundario")} title="Algo de nuestro sistema que no anda o hay que cambiar">
              <Bug className="h-4 w-4" aria-hidden /> Reportar del sistema
            </button>
            <Link href="/gestion-clientes" className={claseBoton("primario")} title="Los tickets se cargan desde la tipificación del cliente">
              <Plus className="h-4 w-4" aria-hidden /> Cargar ticket
            </Link>
          </div>
        }
      />
      <Suspense fallback={<Cargando />}>
        <TablaTickets pestanas={PESTANAS_TICKETS} />
      </Suspense>
      {reportar ? <ReportarSistemaModal alCerrar={() => setReportar(false)} /> : null}
    </Pagina>
  );
}
