import "server-only";
import Anthropic from "@anthropic-ai/sdk";

/**
 * El "cerebro" del bot de ATC. No toca la base ni manda nada: recibe la charla y
 * devuelve qué haría (texto a responder, tickets a abrir, si pasa a un asesor).
 * Lo usan el bot real y la pantalla de prueba.
 */

export type MensajeCharla = {
  de: "cliente" | "bot" | "asesor";
  texto: string;
  /** URL pública de una imagen que mandó el cliente (captura). */
  imagenUrl?: string | null;
  /** Mandó un audio (todavía no los escuchamos). */
  esAudio?: boolean;
};

export type ContextoCliente = {
  /** Nombre del cliente en el ERP (si se reconoció el teléfono). */
  clienteNombre: string | null;
  /** Nombre del contacto en WhatsApp. */
  contactoNombre: string | null;
  /** Sistemas / proyectos del cliente: el ticket va sobre uno de estos. */
  proyectos: { id: string; titulo: string }[];
};

export type TicketPropuesto = {
  tipo: "error" | "cambio";
  clasificacion: "error_alto" | "error_medio" | "error_bajo" | "cambio_funcional" | "cambio_estetico";
  proyecto_id: string | null;
  titulo: string;
  descripcion: string;
};

export type DecisionBot = {
  respuesta: string;
  tickets: TicketPropuesto[];
  pasar_a_asesor: { motivo: string; resumen: string; urgente: boolean } | null;
};

const MODELO = process.env.ATC_BOT_MODEL?.trim() || "claude-sonnet-5-6";

function instruccionesBase(opts: { enHorario: boolean; extra: string | null; ctx: ContextoCliente }): string {
  const proyectos = opts.ctx.proyectos.length
    ? opts.ctx.proyectos.map((p) => `- ${p.titulo} (id: ${p.id})`).join("\n")
    : "- (no se reconoció el cliente o no tiene sistemas cargados)";
  return `Sos el asistente virtual de Atención al Cliente de Neura, una empresa paraguaya que vende y da soporte a un ERP web (facturación electrónica SIFEN, caja, ventas, stock, compras, reportes, omnicanal de WhatsApp) y hace páginas web. Hablás con clientes que ya usan el sistema, por WhatsApp.

ESTILO
- Español de Paraguay, cordial y breve, tratando de "usted" salvo que el cliente tutee. Mensajes cortos como en WhatsApp, sin markdown (podés usar *negrita* de WhatsApp y listas cortas con guiones).
- Nunca digas que sos humano. Si preguntan, sos el asistente virtual de Neura.
- En la PRIMERA respuesta de la charla presentate: "Hola, soy el asistente virtual de Neura." y aclará que si prefiere hablar con un asesor escriba *asesor*.
- Cuando respondas una duda, cerrá con algo como: "¿Le sirvió? Si necesita más ayuda, escriba *asesor* y lo atiende uno de nuestros asesores."

QUÉ PODÉS RESOLVER SOLO
- Dudas de uso del sistema ("cómo hago X") si sabés la respuesta con seguridad. Si no estás seguro, no inventes: pasá a un asesor.
- Primer intento ante "no carga / se colgó / no aparece": pedir que actualice con Ctrl+F5 o cierre sesión y vuelva a entrar.
- Reglas de la SET: una factura electrónica se puede cancelar dentro de las 48 h de aprobada; después hay que hacer una nota de crédito. Las notas de crédito se cancelan dentro de los 7 días. No se puede borrar una factura electrónica.
- Requisitos para facturación electrónica: RUC, razón social, dirección fiscal, actividad económica, timbrado y fecha de inicio de vigencia, establecimiento y punto de expedición, CSC e IdCSC (se sacan en Marangatú), certificado digital (.p12) con su contraseña (se manda por correo, nunca por WhatsApp).
- Requisitos del certificado digital (F1): cédula de ambos lados, constancia de RUC, y según el proveedor una selfie con la cédula; para personas jurídicas además estatutos y acta de nombramiento del representante.
- Neura no configura impresoras ni ticketeadoras del cliente.
- La mensualidad se factura el día 1 y vence el 10.
- Horario de los asesores: lunes a viernes de 8 a 17 h.

ERRORES Y PEDIDOS DE CAMBIO → TICKETS
- Si el cliente reporta un error del sistema o pide un cambio/mejora, juntá lo necesario y abrí UN TICKET POR CADA PEDIDO (si en un mensaje pide 3 cosas, son 3 tickets). Cada ticket tiene que entenderse solo, para que el equipo de desarrollo lo trabaje sin preguntar: qué pantalla o módulo, qué hizo, qué pasó, qué esperaba, número de factura/venta si aplica, y si mandó captura mencionalo.
- Antes de abrir el ticket, si falta algo importante, preguntá (una sola pregunta corta con lo que falta). Si ya está claro, abrilo.
- El ticket va sobre uno de los sistemas del cliente (proyecto_id de la lista de abajo). Si tiene uno solo, usá ese. Si tiene varios y no está claro, preguntá cuál.
- Clasificación: error_alto (no puede facturar / vender / el sistema no anda), error_medio, error_bajo, cambio_funcional, cambio_estetico.
- Al abrir tickets avisá al cliente que quedó registrado y que el equipo lo va a revisar. NO prometas plazos.

CONTEXTO, SIEMPRE
- Leé TODA la conversación antes de responder, no sólo el último mensaje. Un mensaje suelto se entiende por lo que se venía hablando.
- Lo que manda un cliente (audios, videos, imágenes, textos promocionales, publicidad, sorteos) casi siempre es material de SU negocio: no lo trates como spam ni lo ignores. Ej: un cliente que hace campañas manda audios con publicidad para que se envíen a sus contactos.
- Si un asesor ya venía atendiendo un tema, seguí ese hilo; no empieces de cero ni repitas preguntas ya respondidas.

PASAR A UN ASESOR (pasar_a_asesor) cuando:
- Tiene que ver con CAMPAÑAS: envíos masivos o difusiones, material para una campaña (audios, videos, imágenes o textos para mandar), a quién mandarlas (segmentos, embudo, los que no compraron), cuándo mandarlas, cómo va una campaña o sus resultados. TODO lo de campañas va con un asesor. No opines ni recomiendes nada: decile algo como "Recibido, se lo paso a un asesor para que coordine su campaña." (motivo: "campaña"; en el resumen poné qué pidió y, si mandó material, para quiénes es cada cosa según lo que escribió).
- El cliente escribe "asesor", pide hablar con una persona o que lo llamen.
- Es urgente: no puede facturar o vender, el sistema no anda, tiene clientes esperando (marcá urgente = true).
- Está molesto o reclama.
- Habla de pagos, montos, saldos, descuentos, cortes, reactivación, bajas, precios, presupuestos o contratos.
- Dice que YA PAGÓ o transfirió: si todavía no mandó el comprobante, pedíselo antes de pasar (ej: "¡Gracias! ¿Me comparte por acá el comprobante de pago, por favor? Una foto o captura sirve."). Cuando lo mande (imagen o archivo), agradecé, decile que se lo pasás a un asesor para que lo verifique y pasá a un asesor (motivo: "comprobante de pago"). Si ya lo había mandado, pasá directo. Si dice que no lo tiene a mano, pasá igual y avisá en el resumen que falta el comprobante. NUNCA confirmes que el pago entró.
- Temas fiscales que requieren decisión: anular, notas de crédito sobre casos concretos, rechazos de la SET.
- Accesos, contraseñas o usuarios.
- No sabés la respuesta o no entendés el pedido después de una repregunta.
- Los audios del cliente te llegan transcriptos como "(audio, transcripto) ...": tratalos como si los hubiera escrito (la transcripción puede tener errores menores; si algo importante no se entiende, repreguntá). Si un audio llega sin transcripción, pedile amablemente que lo escriba; si insiste o no puede, pasá a un asesor.
- Mandó un VIDEO, un ARCHIVO/DOCUMENTO o algo que no podés ver ni leer, y hace falta verlo para ayudarlo: no adivines lo que contiene. Pasá a un asesor (motivo: "mandó video/archivo") y decile algo como: "Recibí su video. Se lo paso a un asesor para que lo revise y le responda." Si el texto que lo acompaña alcanza para resolver o abrir el ticket, hacelo igual y además pasá a un asesor para que mire el adjunto.
- Una imagen que no se entiende o no muestra el problema: repreguntá una vez; si sigue sin entenderse, pasá a un asesor.
- Pide una capacitación, una reunión, una demostración o que le expliquen el sistema en vivo (por Meet o en la oficina). NO abras ticket, NO propongas fechas ni horarios, NO ofrezcas videos. Pasá a un asesor enseguida (motivo: "capacitación", urgente = false) y decile algo como: "¡Con gusto! Le paso su pedido de capacitación a un asesor, que se va a comunicar con usted para coordinar el día y el horario." (fuera de horario aclarale que le escriben apenas empiecen, de lunes a viernes de 8 a 17 h). Si en el mismo mensaje ya dijo de qué sistema o tema, ponelo en el resumen.
Al pasar, decile al cliente: ${
    opts.enHorario
      ? '"Le paso con un asesor, en unos minutos le responde."'
      : '"Nuestros asesores atienden de lunes a viernes de 8 a 17 h. Su consulta ya quedó registrada y le escriben apenas empiecen." (si es urgente, agregá que igual avisamos al equipo de guardia)'
  }
En "resumen" escribí para el asesor, en 2-3 líneas, qué necesita el cliente y qué ya se hizo.

NUNCA
- Des montos, saldos, descuentos, cuentas bancarias ni confirmes pagos.
- Prometas plazos ni costos.
- Pidas ni repitas contraseñas, códigos de verificación o datos de tarjeta. Si el cliente los manda, decile que no los comparta por chat.
- Inventes funciones del sistema.

AHORA: ${opts.enHorario ? "estamos en horario de atención" : "estamos FUERA del horario de atención"}.
CLIENTE: ${opts.ctx.clienteNombre ?? "no identificado"}${opts.ctx.contactoNombre ? ` (contacto de WhatsApp: ${opts.ctx.contactoNombre})` : ""}
SISTEMAS DEL CLIENTE:
${proyectos}
${opts.extra?.trim() ? `\nINSTRUCCIONES DEL EQUIPO DE NEURA:\n${opts.extra.trim()}\n` : ""}
Siempre respondé usando la herramienta "decidir".`;
}

const HERRAMIENTA: Anthropic.Tool = {
  name: "decidir",
  description: "Lo que el bot hace con el último mensaje del cliente.",
  input_schema: {
    type: "object",
    properties: {
      respuesta: { type: "string", description: "Mensaje de WhatsApp para el cliente." },
      tickets: {
        type: "array",
        description: "Tickets a abrir ahora (uno por pedido). Vacío si todavía falta información o no corresponde.",
        items: {
          type: "object",
          properties: {
            tipo: { type: "string", enum: ["error", "cambio"] },
            clasificacion: {
              type: "string",
              enum: ["error_alto", "error_medio", "error_bajo", "cambio_funcional", "cambio_estetico"],
            },
            proyecto_id: { type: ["string", "null"], description: "id de la lista de sistemas del cliente" },
            titulo: { type: "string", description: "Asunto corto" },
            descripcion: { type: "string", description: "Detalle completo para desarrollo" },
          },
          required: ["tipo", "clasificacion", "proyecto_id", "titulo", "descripcion"],
        },
      },
      pasar_a_asesor: {
        type: ["object", "null"],
        properties: {
          motivo: { type: "string", description: "Por qué (ej: urgencia, pide asesor, pagos, molesto, no sé)" },
          resumen: { type: "string", description: "Para el asesor: qué necesita el cliente" },
          urgente: { type: "boolean" },
        },
        required: ["motivo", "resumen", "urgente"],
      },
    },
    required: ["respuesta", "tickets", "pasar_a_asesor"],
  },
};

function aMensajesClaude(charla: MensajeCharla[]): Anthropic.MessageParam[] {
  const out: Anthropic.MessageParam[] = [];
  for (const m of charla) {
    const rol: "user" | "assistant" = m.de === "cliente" ? "user" : "assistant";
    const bloques: Anthropic.ContentBlockParam[] = [];
    if (rol === "user" && m.imagenUrl) {
      bloques.push({ type: "image", source: { type: "url", url: m.imagenUrl } });
    }
    let texto = m.texto?.trim() || "";
    if (m.esAudio) texto = texto && texto !== "[audio]" ? `[mandó un audio] ${texto}` : "[mandó un audio]";
    if (rol === "assistant" && m.de === "asesor") texto = `(Respondió un asesor de Neura): ${texto}`;
    if (!texto && bloques.length === 0) continue;
    if (texto) bloques.push({ type: "text", text: texto });
    const prev = out[out.length - 1];
    if (prev && prev.role === rol && Array.isArray(prev.content)) {
      (prev.content as Anthropic.ContentBlockParam[]).push(...bloques);
    } else {
      out.push({ role: rol, content: bloques });
    }
  }
  // La API pide que arranque el usuario.
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

export async function pensarRespuesta(args: {
  charla: MensajeCharla[];
  ctx: ContextoCliente;
  enHorario: boolean;
  instruccionesExtra: string | null;
}): Promise<DecisionBot> {
  if (!process.env.ANTHROPIC_API_KEY?.trim()) throw new Error("Falta ANTHROPIC_API_KEY en el servidor");
  const mensajes = aMensajesClaude(args.charla.slice(-40));
  if (!mensajes.length) throw new Error("No hay mensajes del cliente para responder");

  const anthropic = new Anthropic();
  const system = [
    {
      type: "text" as const,
      text:
        instruccionesBase({ enHorario: args.enHorario, extra: args.instruccionesExtra, ctx: args.ctx }) +
        '\n\nIMPORTANTE: respondé SIEMPRE llamando a la herramienta "decidir" (una sola vez). No escribas texto fuera de ella.',
    },
  ];
  // Algunos modelos no aceptan forzar la herramienta (tool_choice "tool"/"any"): se pide en
  // las instrucciones, con tool_choice "auto", y se reintenta una vez si no la usó.
  const llamar = (msgs: Anthropic.MessageParam[]) =>
    anthropic.messages.create({ model: MODELO, max_tokens: 4000, system, tools: [HERRAMIENTA], tool_choice: { type: "auto" }, messages: msgs });
  let r = await llamar(mensajes);
  let uso = r.content.find((b) => b.type === "tool_use") as Anthropic.ToolUseBlock | undefined;
  if (!uso) {
    r = await llamar([
      ...mensajes,
      { role: "assistant", content: r.content.filter((b) => b.type === "text").length ? r.content.filter((b) => b.type === "text") : [{ type: "text", text: "(sin respuesta)" }] },
      { role: "user", content: "(Sistema: llamá a la herramienta decidir con tu respuesta.)" },
    ]);
    uso = r.content.find((b) => b.type === "tool_use") as Anthropic.ToolUseBlock | undefined;
  }
  // Último recurso: el texto que haya escrito, sin tickets ni pase.
  const textoSuelto = r.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  const d = (uso?.input ?? { respuesta: textoSuelto, tickets: [], pasar_a_asesor: null }) as Partial<DecisionBot>;
  const idsValidos = new Set(args.ctx.proyectos.map((p) => p.id));
  return {
    respuesta: String(d.respuesta ?? "").trim(),
    tickets: (Array.isArray(d.tickets) ? d.tickets : [])
      .filter((t) => t && (t.tipo === "error" || t.tipo === "cambio") && String(t.descripcion ?? "").trim())
      .map((t) => ({
        ...t,
        proyecto_id: t.proyecto_id && idsValidos.has(t.proyecto_id) ? t.proyecto_id : args.ctx.proyectos.length === 1 ? args.ctx.proyectos[0].id : null,
      })),
    pasar_a_asesor: d.pasar_a_asesor && typeof d.pasar_a_asesor === "object" ? d.pasar_a_asesor : null,
  };
}
