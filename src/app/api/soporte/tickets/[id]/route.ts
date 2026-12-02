import { requireSoporteApi } from "@/lib/soporte/soporte-auth";
import {
  ESTADOS_EXIGEN_SUBTAREAS_FINALIZADAS,
  TICKET_CAMPOS,
  eventoDeTransicion,
  esResponsableElegible,
  fechaObjetivoAIso,
  mensajeEstadoFinal,
  puedeEstarACargo,
  qaSoporteHabilitado,
  requiereResponsable,
  slaDe,
  enFranjaDeGuardia,
  transicionPermitida,
  vencimientoSla,
  type TicketFila,
} from "@/lib/soporte/dominio";
import {
  errorInesperado,
  falla,
  leerCatalogos,
  ok,
  personasDeEmpresa,
  principalDeGuardia,
  registrarHistorial,
  sinPermiso,
  ticketDeEmpresa,
  type EventoHistorial,
} from "@/lib/soporte/servidor";
import { enriquecerTickets } from "@/lib/soporte/tickets-servidor";
import { abrirRevisionQa, avisarEstadoAPMs, avisarSoporte, subtareasSinFinalizar } from "@/lib/soporte/subtareas";
import { avisarSeguidoresMovilesSoporte } from "@/lib/soporte/notificar-seguidores-moviles";

type Params = { params: Promise<{ id: string }> };

/** GET /api/soporte/tickets/[id] — el ticket con etiquetas, personas y SLA. */
export async function GET(request: Request, { params }: Params) {
  const auth = await requireSoporteApi(request);
  if (!auth.ok) return sinPermiso(auth);
  try {
    const { id } = await params;
    // Todo lo que no depende del ticket sale junto con el ticket.
    const [fila, cat, { count: comentarios }, { count: archivos }, { count: relaciones }] = await Promise.all([
      ticketDeEmpresa<TicketFila>(auth.sb, auth.empresaId, id, TICKET_CAMPOS),
      leerCatalogos(auth.sb, auth.empresaId),
      auth.sb.from("soporte_ticket_comentarios").select("id", { count: "exact", head: true }).eq("empresa_id", auth.empresaId).eq("ticket_id", id).is("subtarea_id", null),
      auth.sb.from("soporte_ticket_archivos").select("id", { count: "exact", head: true }).eq("empresa_id", auth.empresaId).eq("ticket_id", id),
      auth.sb.from("soporte_ticket_relaciones").select("id", { count: "exact", head: true }).eq("empresa_id", auth.empresaId).or(`ticket_id.eq.${id},ticket_relacionado_id.eq.${id}`),
    ]);
    if (!fila) return falla("Ticket no encontrado", 404);

    const [[ticket], proyectoTitulo] = await Promise.all([
      enriquecerTickets(auth.sb, auth.empresaId, cat, [fila]),
      fila.proyecto_id
        ? auth.sb
            .from("proyectos")
            .select("titulo")
            .eq("empresa_id", auth.empresaId)
            .eq("id", fila.proyecto_id)
            .maybeSingle()
            .then(({ data }) => (data as { titulo?: string } | null)?.titulo ?? null)
        : Promise.resolve(null),
    ]);

    return ok({
      ticket: { ...ticket, proyecto_titulo: proyectoTitulo },
      contadores: { comentarios: comentarios ?? 0, archivos: archivos ?? 0, relaciones: relaciones ?? 0 },
    });
  } catch (e) {
    return errorInesperado(e);
  }
}

const TEXTOS = [
  ["asunto", 200],
  ["descripcion", 20_000],
  ["resultado_esperado", 20_000],
  ["impacto_operativo", 20_000],
  ["pasos_reproducir", 20_000],
  ["criterios_aceptacion", 20_000],
  ["modulo", 120],
  ["version", 60],
  ["entorno", 60],
  ["navegador", 120],
] as const;

/**
 * PATCH /api/soporte/tickets/[id] — edita el ticket y deja rastro de cada cambio.
 *
 * Cada campo que cambia genera su propio evento de historial con el valor
 * anterior y el nuevo. El historial se escribe DESPUÉS de que el cambio quedó
 * guardado: un cambio rechazado no deja un evento que nunca ocurrió.
 *
 * Reglas del flujo:
 *   · El cambio de estado respeta las transiciones del flujo (ver `TRANSICIONES`).
 *   · Un estado activo (salvo el inicial) no puede quedar sin responsable.
 *   · No se pasa a Resuelto ni a Cerrado con subtareas sin finalizar.
 *   · Al entrar a "Listo para revisión" se abre la subtarea de revisión de QA.
 *   · Cambiar la clasificación recalcula el SLA, y eso también queda registrado.
 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await requireSoporteApi(request);
  if (!auth.ok) return sinPermiso(auth);

  try {
    const { id } = await params;
    const actual = await ticketDeEmpresa<TicketFila>(auth.sb, auth.empresaId, id, TICKET_CAMPOS);
    if (!actual) return falla("Ticket no encontrado", 404);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return falla("Datos inválidos");

    const cat = await leerCatalogos(auth.sb, auth.empresaId);
    const patch: Record<string, unknown> = {};
    const eventos: EventoHistorial[] = [];
    const ahora = new Date().toISOString();

    // ---- textos
    const editados: string[] = [];
    for (const [campo, max] of TEXTOS) {
      if (!(campo in body)) continue;
      const v = typeof body[campo] === "string" ? (body[campo] as string).trim().slice(0, max) : "";
      const nuevo = v || null;
      if ((campo === "asunto" || campo === "descripcion") && !nuevo) {
        return falla(campo === "asunto" ? "El asunto es obligatorio" : "La descripción es obligatoria");
      }
      if (nuevo !== (actual[campo] ?? null)) {
        patch[campo] = nuevo;
        editados.push(campo);
      }
    }
    if (editados.length) eventos.push({ tipo_evento: "edicion", metadata: { campos: editados } });

    // ---- tipo y clasificación (definen el SLA)
    let tipoNuevo = actual.tipo_codigo;
    let clasifNueva = actual.clasificacion_codigo;
    if ("tipo_codigo" in body && body.tipo_codigo !== actual.tipo_codigo) {
      const t = cat.tipos.find((x) => x.activo && x.codigo === body.tipo_codigo);
      if (!t) return falla("Tipo inválido");
      tipoNuevo = t.codigo;
      patch.tipo_codigo = t.codigo;
      eventos.push({ tipo_evento: "cambio_tipo", valor_anterior: actual.tipo_codigo, valor_nuevo: t.codigo });
      clasifNueva = null;
    }
    if ("clasificacion_codigo" in body || patch.tipo_codigo) {
      const deseada = "clasificacion_codigo" in body ? (body.clasificacion_codigo as string | null) : clasifNueva;
      const posibles = cat.clasificaciones.filter((c) => c.activo && c.tipo_codigo === tipoNuevo);
      if (posibles.length > 0) {
        const c = posibles.find((x) => x.codigo === deseada);
        if (!c) return falla("Elegí una clasificación válida para el tipo");
        clasifNueva = c.codigo;
      } else {
        clasifNueva = null;
      }
      if (clasifNueva !== actual.clasificacion_codigo) {
        patch.clasificacion_codigo = clasifNueva;
        eventos.push({ tipo_evento: "cambio_clasificacion", valor_anterior: actual.clasificacion_codigo, valor_nuevo: clasifNueva });
      }
    }
    if (patch.tipo_codigo !== undefined || patch.clasificacion_codigo !== undefined) {
      const sla = slaDe(cat, tipoNuevo, clasifNueva);
      const previo = actual.sla_horas == null ? null : Number(actual.sla_horas);
      if (sla !== previo) {
        patch.sla_horas = sla;
        eventos.push({
          tipo_evento: "cambio_sla",
          valor_anterior: previo == null ? null : String(previo),
          valor_nuevo: sla == null ? null : String(sla),
        });
      }
    }

    // ---- prioridad
    if ("prioridad_codigo" in body && body.prioridad_codigo !== actual.prioridad_codigo) {
      const pr = cat.prioridades.find((x) => x.activo && x.codigo === body.prioridad_codigo);
      if (!pr) return falla("Prioridad inválida");
      patch.prioridad_codigo = pr.codigo;
      eventos.push({ tipo_evento: "cambio_prioridad", valor_anterior: actual.prioridad_codigo, valor_nuevo: pr.codigo });
    }

    // ---- responsable
    let responsableFinal = actual.responsable_id;
    if ("responsable_id" in body) {
      const nuevo = typeof body.responsable_id === "string" && body.responsable_id ? body.responsable_id : null;
      if (nuevo !== actual.responsable_id) {
        if (nuevo) {
          const equipo = await personasDeEmpresa(auth.empresaId);
          const persona = equipo.find((u) => u.id === nuevo);
          let elegible = persona ? puedeEstarACargo(persona) : false;
          // Durante la franja de guardia, el principal de guardia también puede quedar a cargo.
          if (persona && !elegible && enFranjaDeGuardia()) {
            elegible = esResponsableElegible(persona, await principalDeGuardia(auth.sb, auth.empresaId));
          }
          if (!elegible) return falla("A cargo sólo pueden quedar Desarrollo o QA");
        }
        patch.responsable_id = nuevo;
        responsableFinal = nuevo;
        eventos.push({ tipo_evento: "cambio_responsable", valor_anterior: actual.responsable_id, valor_nuevo: nuevo });
      }
    }

    // ---- próxima acción
    if ("proxima_accion" in body) {
      const v = typeof body.proxima_accion === "string" ? body.proxima_accion.trim().slice(0, 500) || null : null;
      if (v !== actual.proxima_accion) {
        patch.proxima_accion = v;
        eventos.push({ tipo_evento: "cambio_proxima_accion", valor_anterior: actual.proxima_accion, valor_nuevo: v });
      }
    }

    // ---- fecha objetivo
    // Si cambia la clasificación (error o cambio) y no se mandó fecha, vence con el SLA nuevo desde el alta.
    const nivelCambiado = patch.clasificacion_codigo !== undefined && clasifNueva != null;
    if ("fecha_objetivo" in body || nivelCambiado) {
      let v: string | null = null;
      if (typeof body.fecha_objetivo === "string" && body.fecha_objetivo) {
        const iso = fechaObjetivoAIso(body.fecha_objetivo);
        if (!iso) return falla("Fecha objetivo inválida");
        v = iso;
      } else if (nivelCambiado) {
        v = vencimientoSla(actual.created_at, slaDe(cat, tipoNuevo, clasifNueva));
      }
      const mismo = (a: string | null, b: string | null) => (a == null || b == null ? a === b : Date.parse(a) === Date.parse(b));
      if (!mismo(v, actual.fecha_objetivo)) {
        patch.fecha_objetivo = v;
        eventos.push({ tipo_evento: "cambio_fecha_objetivo", valor_anterior: actual.fecha_objetivo, valor_nuevo: v });
      }
    }

    // ---- estado
    let motivoDevolucion: string | null = null;
    if ("estado_codigo" in body && body.estado_codigo !== actual.estado_codigo) {
      const hacia = cat.estados.find((e) => e.activo && e.codigo === body.estado_codigo);
      if (!hacia) return falla("Estado inválido");
      // QA por-tenant: si la empresa desactivó "Listo para revisión" se permite
      // resolver directo desde En proceso / Reabierto.
      const qaHabilitado = qaSoporteHabilitado(cat.estados);
      if (!transicionPermitida(actual.estado_codigo, hacia.codigo, { guardia: enFranjaDeGuardia(), qaHabilitado })) {
        const desde = cat.estados.find((e) => e.codigo === actual.estado_codigo)?.nombre ?? actual.estado_codigo;
        const final = mensajeEstadoFinal(actual, desde);
        if (final) return falla(final);
        return falla(`No se puede pasar de "${desde}" a "${hacia.nombre}"`);
      }
      if (requiereResponsable(hacia) && !responsableFinal) {
        return falla(`Para pasar a "${hacia.nombre}" el ticket necesita un responsable`);
      }
      if (ESTADOS_EXIGEN_SUBTAREAS_FINALIZADAS.includes(hacia.codigo)) {
        const pendientes = await subtareasSinFinalizar(auth, id);
        if (pendientes.length > 0) {
          return falla(`No se puede pasar a "${hacia.nombre}": hay ${pendientes.length === 1 ? "una subtarea" : `${pendientes.length} subtareas`} sin finalizar (${pendientes.map((x) => x.titulo).join(", ")})`);
        }
      }
      const evento = eventoDeTransicion(actual.estado_codigo, hacia.codigo);
      if (evento === "devolucion_qa") {
        motivoDevolucion = typeof body.comentario === "string" ? body.comentario.trim() : "";
        if (!motivoDevolucion) return falla("Explicá qué observó QA para devolver el ticket");
      }

      patch.estado_codigo = hacia.codigo;
      if (hacia.detiene_sla) {
        if (!actual.resuelto_at) patch.resuelto_at = ahora;
      } else {
        patch.resuelto_at = null;
      }
      patch.cerrado_at = hacia.codigo === "cerrado" || hacia.codigo === "cancelado" ? ahora : null;
      eventos.push({ tipo_evento: evento, valor_anterior: actual.estado_codigo, valor_nuevo: hacia.codigo });

      // Fase 6 / hallazgo 5: CIERRE AUTOMÁTICO por agente requiere evidencia
      // efectiva de verificación técnica. Un agente (atencion_ia/agente_tecnico)
      // NO puede cerrar un ticket sin:
      //   (a) un comentario del agente_tecnico con la marca `verificacion_ok`
      //       en metadatos (o texto equivalente), Y
      //   (b) confirmación del cliente registrada por atencion_ia.
      // Los humanos con `puedeConfigurar` o PM siguen cerrando sin restricción
      // — el gate aplica SOLO al cierre automático de agentes.
      if (hacia.codigo === "cerrado" && auth.agentIdentity.status === "verified_agent") {
        const { data: verif, error: vErr } = await auth.sb
          .from("soporte_comentarios")
          .select("id, metadatos, contenido, created_by")
          .eq("ticket_id", id)
          .eq("empresa_id", auth.empresaId)
          .order("created_at", { ascending: false })
          .limit(50);
        if (vErr) return falla("No se pudo verificar evidencias de cierre: " + vErr.message);
        const list = (verif ?? []) as Array<{ metadatos: any; contenido: string }>;
        const tieneVerifTecnica = list.some(c =>
          c?.metadatos?.verificacion_ok === true ||
          c?.metadatos?.evento === "verificacion_tecnica_ok" ||
          /\bverificaci[oó]n[\s_-]*(?:t[eé]cnica)?[\s_-]*ok\b/i.test(c?.contenido ?? "")
        );
        const tieneConfirmCliente = list.some(c =>
          c?.metadatos?.confirmacion_cliente === true ||
          c?.metadatos?.evento === "confirmacion_cliente_ok" ||
          /\bcliente[_\s]+confirmo?\b|confirmado por el cliente/i.test(c?.contenido ?? "")
        );
        if (!tieneVerifTecnica || !tieneConfirmCliente) {
          return falla(
            "Cierre automático bloqueado: falta " +
            [!tieneVerifTecnica && "verificación técnica", !tieneConfirmCliente && "confirmación del cliente"]
              .filter(Boolean).join(" y "),
            422,
          );
        }
      }
    }

    if (Object.keys(patch).length === 0) return ok({ sin_cambios: true });

    patch.updated_at = ahora;
    patch.updated_by = auth.usuarioId;
    const { error } = await auth.sb.from("soporte_tickets").update(patch).eq("empresa_id", auth.empresaId).eq("id", id);
    if (error) return falla(error.message);

    if (motivoDevolucion) {
      const { data: com } = await auth.sb
        .from("soporte_ticket_comentarios")
        .insert({
          empresa_id: auth.empresaId,
          ticket_id: id,
          usuario_id: auth.usuarioId,
          contenido: motivoDevolucion,
          es_rechazo_qa: true,
        })
        .select("id")
        .single();
      eventos.push({ tipo_evento: "comentario", metadata: { comentario_id: com?.id ?? null, rechazo_qa: true } });
    }

    await registrarHistorial(auth.sb, { empresaId: auth.empresaId, ticketId: id, usuarioId: auth.usuarioId, eventos });
    // Después del historial: la subtarea queda registrada tras la entrega.
    if (patch.estado_codigo === "listo_revision") {
      await abrirRevisionQa(auth, { id, numero: actual.numero, asunto: (patch.asunto as string | undefined) ?? actual.asunto });
    }
    // Resuelto o Falta información: avisamos a las PM, que son las que hablan
    // con el cliente.
    if (typeof patch.estado_codigo === "string") {
      await avisarEstadoAPMs(
        auth,
        { id, numero: actual.numero, asunto: (patch.asunto as string | undefined) ?? actual.asunto },
        patch.estado_codigo
      );
    }
    // Push al 'seguimiento móvil especial' (Karen, Milagros) por cambios relevantes:
    // responsable o estado. Comentarios tienen su propio aviso en POST /comentarios.
    // Excluye al autor del cambio para no auto-notificar. Respeta la pref 'soporte'.
    const asuntoFinal = (patch.asunto as string | undefined) ?? actual.asunto;
    const numeroEt = `T-${actual.numero}`;
    if (patch.responsable_id !== undefined) {
      const nuevoResp = patch.responsable_id as string | null;
      let nombreResp = "sin asignar";
      if (nuevoResp) {
        const equipo = await personasDeEmpresa(auth.empresaId);
        nombreResp = equipo.find((u) => u.id === nuevoResp)?.nombre ?? "nuevo responsable";
      }
      void avisarSeguidoresMovilesSoporte({
        sb: auth.sb,
        empresaId: auth.empresaId,
        ticketId: id,
        titulo: `Responsable cambiado · ${numeroEt}`,
        cuerpo: `${asuntoFinal ?? "Ticket"}: ahora a cargo de ${nombreResp}`,
        excluirUsuarioId: auth.usuarioId,
      });
    }
    if (typeof patch.estado_codigo === "string") {
      const nombreEstado = cat.estados.find((e) => e.codigo === patch.estado_codigo)?.nombre ?? patch.estado_codigo;
      void avisarSeguidoresMovilesSoporte({
        sb: auth.sb,
        empresaId: auth.empresaId,
        ticketId: id,
        titulo: `${nombreEstado} · ${numeroEt}`,
        cuerpo: asuntoFinal ?? "Cambió el estado del ticket",
        excluirUsuarioId: auth.usuarioId,
      });
      // Aviso al RESPONSABLE del ticket (el dev a cargo): campanita + push. Se
      // omite si él mismo hizo el cambio (avisarSoporte ignora al autor).
      await avisarSoporte(auth, {
        usuarioId: responsableFinal,
        titulo: `${nombreEstado} · ${numeroEt}`,
        cuerpo: asuntoFinal ?? "Cambió el estado del ticket",
        ticketId: id,
      });
    }
    return ok({ actualizado: true, eventos: eventos.map((e) => e.tipo_evento) });
  } catch (e) {
    return errorInesperado(e);
  }
}
