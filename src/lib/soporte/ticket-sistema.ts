import "server-only";
import { registrarAltaTicket, type TicketPreparado } from "@/lib/soporte/crear-ticket";
import type { SoporteContexto } from "@/lib/soporte/soporte-auth";
import { leerCatalogos } from "@/lib/soporte/servidor";
import { avisarSoporte } from "@/lib/soporte/subtareas";
import { numeroTicket, slaDe, vencimientoSla } from "@/lib/soporte/dominio";
import { asuntoDesdeDescripcion, responsableAutomatico } from "@/lib/soporte/tipificacion-ticket";

/**
 * Tickets SOBRE NUESTRO SISTEMA (no de un cliente): se cargan desde Soporte › Tickets con el
 * botón "Reportar del sistema". Sólo se elige la parte, se describe y se adjunta captura/video.
 *
 * Van como Error de nivel Medio (mismo SLA y asignación automática que cualquier error), sin
 * cliente, con `origen = 'sistema'` y la parte en `modulo`. El navegador y la pantalla desde la
 * que se reporta se guardan solos (`navegador` / `entorno`).
 */
export const PARTES_SISTEMA = [
  "ERP web",
  "Facturación",
  "Conversaciones (WhatsApp)",
  "Chat interno",
  "App móvil",
  "Neurita",
  "Otro",
] as const;

const TIPO = "error";
const CLASIFICACION = "error_medio";

/** Repo del propio ERP de Neura: su proyecto es el que el agente IA usa para saber qué tocar. */
export const REPO_SISTEMA = "bartsilvera12-gif/neura-erp-sistemas-propio";

/** Proyecto "Neura ERP (sistema propio)": el que tiene una credencial con el repo del ERP. */
async function proyectoDelSistema(sb: SoporteContexto["sb"], empresaId: string): Promise<{ id: string; titulo: string | null } | null> {
  const { data } = await sb
    .from("proyecto_credenciales")
    .select("proyecto_id")
    .eq("empresa_id", empresaId)
    .eq("repositorio", REPO_SISTEMA)
    .limit(1)
    .maybeSingle();
  const id = (data as { proyecto_id?: string } | null)?.proyecto_id;
  if (!id) return null;
  const { data: p } = await sb.from("proyectos").select("id, titulo").eq("id", id).maybeSingle();
  return p ? { id, titulo: (p as { titulo?: string | null }).titulo ?? null } : { id, titulo: null };
}

export async function crearTicketSistema(
  soporte: SoporteContexto,
  args: { parte: string; descripcion: string; navegador?: string | null; pantalla?: string | null }
): Promise<{ ok: true; id: string; numero: number } | { ok: false; mensaje: string; status: number }> {
  const parte = PARTES_SISTEMA.find((p) => p === args.parte);
  if (!parte) return { ok: false, mensaje: "Elegí qué parte del sistema es", status: 400 };
  const descripcion = String(args.descripcion ?? "").trim();
  if (descripcion.length < 5) return { ok: false, mensaje: "Contá qué pasa", status: 400 };

  const cat = await leerCatalogos(soporte.sb, soporte.empresaId);
  const estado = cat.estados.find((e) => e.es_inicial) ?? cat.estados[0];
  if (!estado) return { ok: false, mensaje: "Soporte no tiene estados configurados", status: 500 };
  const prioridad = cat.prioridades.find((p) => p.activo && p.codigo === "normal") ?? cat.prioridades.find((p) => p.activo);
  if (!prioridad) return { ok: false, mensaje: "Soporte no tiene prioridades configuradas", status: 500 };
  const clasif = cat.clasificaciones.find((c) => c.activo && c.codigo === CLASIFICACION) ?? null;
  const slaHoras = slaDe(cat, TIPO, clasif?.codigo ?? null);
  const asignacion = await responsableAutomatico(soporte.sb, soporte.empresaId, TIPO);
  // Sin proyecto el agente IA no sabe qué repo tocar ("el ticket no tiene proyecto").
  const proyecto = await proyectoDelSistema(soporte.sb, soporte.empresaId).catch(() => null);

  const fila = {
    empresa_id: soporte.empresaId,
    numero: 0 as const,
    asunto: `${parte}: ${asuntoDesdeDescripcion(descripcion, 80)}`,
    descripcion: descripcion.slice(0, 8000),
    resultado_esperado: null,
    impacto_operativo: null,
    pasos_reproducir: null,
    criterios_aceptacion: null,
    cliente_id: null,
    proyecto_id: proyecto?.id ?? null,
    modulo: parte,
    version: null,
    entorno: (args.pantalla ?? "").trim().slice(0, 60) || null,
    navegador: (args.navegador ?? "").trim().slice(0, 120) || null,
    tipo_codigo: TIPO,
    clasificacion_codigo: clasif?.codigo ?? null,
    prioridad_codigo: prioridad.codigo,
    estado_codigo: estado.codigo,
    responsable_id: asignacion.responsableId,
    proxima_accion: null,
    sla_horas: slaHoras,
    fecha_objetivo: clasif ? vencimientoSla(Date.now(), slaHoras) : null,
    created_by: soporte.usuarioId,
    updated_by: soporte.usuarioId,
  };

  const { data, error } = await soporte.sb
    .from("soporte_tickets")
    .insert({ ...fila, origen: "sistema" })
    .select("id, numero")
    .single();
  if (error || !data) return { ok: false, mensaje: error?.message ?? "No se pudo crear el ticket", status: 400 };
  const creado = data as { id: string; numero: number };

  const ticket = {
    fila,
    resumen: {
      estado: estado.codigo,
      estado_nombre: estado.nombre,
      prioridad: prioridad.codigo,
      prioridad_nombre: prioridad.nombre,
      clasificacion: clasif?.codigo ?? null,
      clasificacion_nombre: clasif?.nombre ?? null,
      proyecto_titulo: proyecto?.titulo ?? null,
    },
  } as unknown as TicketPreparado;

  await registrarAltaTicket(soporte, {
    ticketId: creado.id,
    numero: creado.numero,
    ticket,
    metadataExtra: { origen: "sistema", parte, asignacion: asignacion.motivo },
  });
  await avisarSoporte(soporte, {
    usuarioId: asignacion.responsableId,
    titulo: `Nuevo ticket ${numeroTicket(creado.numero)} · Sistema (${parte})`,
    cuerpo: fila.asunto,
    ticketId: creado.id,
  });
  return { ok: true, id: creado.id, numero: creado.numero };
}
