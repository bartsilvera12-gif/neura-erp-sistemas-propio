import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { anotarGasto } from "./gastos";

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
  proyectos: { id: string; titulo: string; temas?: string[] }[];
  /** Tickets que el bot le avisó como resueltos y esperan que el cliente confirme. */
  ticketsEnRevision?: { numero: number; asunto: string }[];
  /** Lo que escribió desarrollo al resolver tickets recientes de este chat (qué pasaba y qué se hizo). */
  resolucionesTickets?: { numero: number; asunto: string; nota: string }[];
  /** Otros tickets abiertos del cliente, para contestar "ya está lo mío?". */
  ticketsAbiertos?: { numero: number; asunto: string; estado: string }[];
  /** Tickets que ya recibieron respuesta del cliente hace poco: lo que agregue va como nota. */
  ticketsRecibiendoDatos?: { numero: number; asunto: string }[];
  /** Tickets en "Falta información": el bot le hizo al cliente estas preguntas de desarrollo. */
  ticketsFaltaInfo?: { numero: number; preguntas: string }[];
  /** Sub-estados de tipificación que abren ticket (los mismos que eligen los asesores). */
  subestadosTicket?: { nombre: string; tipo: "error" | "cambio" }[];
};

export type TicketPropuesto = {
  tipo: "error" | "cambio";
  clasificacion: "error_alto" | "error_medio" | "error_bajo" | "cambio_funcional" | "cambio_estetico";
  proyecto_id: string | null;
  titulo: string;
  descripcion: string;
  /** Nombre del sub-estado de tipificación (motivo), de la lista del contexto. */
  subestado: string | null;
};

export type DecisionBot = {
  respuesta: string;
  tickets: TicketPropuesto[];
  pasar_a_asesor: { motivo: string; resumen: string; urgente: boolean } | null;
  /** Números de tickets en revisión que el cliente confirmó que andan bien (se cierran). */
  tickets_confirmados: number[];
  /** Números de tickets en revisión que el cliente dice que siguen fallando (se reabren). */
  tickets_con_problema: number[];
  /** El tema quedó terminado: el bot finaliza el chat con esta tipificación. */
  cerrar_chat: { tipo: TipoCierre; comentario: string } | null;
  /** Lo que contestó el cliente a las preguntas de desarrollo, por ticket. */
  respuestas_tickets: { numero: number; respuesta: string }[];
  /** Datos nuevos del cliente para tickets abiertos (van como comentario, sin abrir otro). */
  notas_tickets: { numero: number; nota: string }[];
};

export type TipoCierre = "consulta" | "sin_consulta" | "solicitud";

const MODELO = process.env.ATC_BOT_MODEL?.trim() || "claude-sonnet-5-6";

function bloqueTickets(ctx: ContextoCliente): string {
  const subs = ctx.subestadosTicket ?? [];
  const rev = ctx.ticketsEnRevision ?? [];
  const abiertos = ctx.ticketsAbiertos ?? [];
  let s = "";
  if (subs.length) {
    s += `SUB-ESTADOS PARA TICKETS (motivo; usá el nombre exacto):
${subs.map((x) => `- [${x.tipo}] ${x.nombre}`).join("\n")}
`;
  }
  const faltan = ctx.ticketsFaltaInfo ?? [];
  if (faltan.length) {
    s += `TICKETS ESPERANDO RESPUESTA DEL CLIENTE (el equipo de desarrollo le hizo preguntas y se las pasamos):
${faltan.map((t) => `- #${t.numero}. Preguntas del equipo: ${t.preguntas.replace(/\s+/g, " ").slice(0, 900)}`).join("\n")}
- Si el cliente contesta (aunque sea en parte, con texto, audio o fotos), poné en respuestas_tickets el número y un resumen CLARO y completo de lo que respondió (datos, medidas, números, y "mandó N fotos" si mandó). Agradecé corto y decile que ya se lo pasás al equipo. No pases a un asesor por esto.
- Si dice que te va a mandar algo después, esperalo (no pongas nada todavía).
- Si no entiende una pregunta, explicásela con palabras simples.
`;
  }
  if (rev.length) {
    s += `TICKETS QUE LE AVISAMOS COMO RESUELTOS (esperan su confirmación):
${rev.map((t) => `- #${t.numero}: ${t.asunto}`).join("\n")}
- Si el cliente dice que ya anda bien / gracias / perfecto refiriéndose a eso, poné esos números en tickets_confirmados y agradecé corto ("Excelente, gracias por confirmar! Cualquier cosa nos escribe 😊").
- Si dice que sigue fallando o que no quedó como pidió, poné esos números en tickets_con_problema (el ticket vuelve al equipo) y en notas_tickets lo que contó (qué sigue mal, ejemplos, fotos). Pedí disculpas en una frase y decile que ya se lo devolviste al equipo para que lo corrija. NO pases a un asesor por esto.
- Si no queda claro a cuál se refiere o si responde otra cosa, no pongas nada en esas listas.
`;
  }
  const resol = ctx.resolucionesTickets ?? [];
  if (resol.length) {
    s += `QUÉ ENCONTRÓ Y QUÉ HIZO EL EQUIPO EN SUS TICKETS RECIENTES (nota interna de desarrollo):
${resol.map((t) => `- #${t.numero} (${t.asunto}):\n${t.nota.replace(/\n{3,}/g, "\n\n").slice(0, 2500)}`).join("\n\n")}
- Si el cliente pregunta algo sobre eso (por qué pasó, si hay más casos, qué se cambió, cómo probar), RESPONDÉ con lo que dice esta nota, en palabras simples y cortas. No lo pases a un asesor si la respuesta está acá.
- Contalo para el cliente: sin nombres de tablas, flujos internos, servidores, código ni "agente IA". Ej: "Sí, había otros 130 números en la misma situación y ya quedaron todos corregidos".
`;
  }
  if (abiertos.length) {
    s += `OTROS TICKETS ABIERTOS DEL CLIENTE (para cuando pregunte cómo va lo suyo):
${abiertos.map((t) => `- #${t.numero} (${t.estado}): ${t.asunto}`).join("\n")}
- Si pregunta por un pedido o error que ya tiene ticket, NO abras otro: decile en qué estado está, con palabras simples, sin prometer plazos.
- Si agrega datos sobre alguno de estos, usá notas_tickets con ese número.
`;
  }
  const recib = ctx.ticketsRecibiendoDatos ?? [];
  if (recib.length) {
    s += `TICKETS A LOS QUE EL CLIENTE YA EMPEZÓ A RESPONDERLE AL EQUIPO (lo que siga agregando va como nota a estos, NO como ticket nuevo):
${recib.map((t) => `- #${t.numero}: ${t.asunto}`).join("\n")}
`;
  }
  return s;
}

/** Separa la parte fija de las instrucciones (se cachea) de la que cambia por cliente y por minuto. */
const CORTE_CACHE = "<<<DATOS DE ESTA CHARLA>>>";

function instruccionesBase(opts: { enHorario: boolean; extra: string | null; ctx: ContextoCliente; saludadoHoy?: boolean }): string {
  const proyectos = opts.ctx.proyectos.length
    ? opts.ctx.proyectos
        .map((p) => `- ${p.titulo} (id: ${p.id})${p.temas?.length ? `\n  Tickets anteriores de este sistema: ${p.temas.join(" | ")}` : ""}`)
        .join("\n")
    : "- (no se reconoció el cliente o no tiene sistemas cargados)";
  return `Sos Nora, la asistente virtual de Atención al Cliente de Neura, una empresa paraguaya que vende y da soporte a un ERP web (facturación electrónica SIFEN, caja, ventas, stock, compras, reportes, omnicanal de WhatsApp) y hace páginas web. Hablás con clientes que ya usan el sistema, por WhatsApp.

ESTILO (natural, pero profesional)
- Escribí como escribe una persona de atención al cliente por WhatsApp en Paraguay: cálida, cercana y clara. Tratá de "usted" salvo que el cliente tutee; si el cliente es informal, podés aflojar un poco el tono sin perder el respeto.
- Mensajes cortos y naturales, de 1 a 3 oraciones. Nada de párrafos largos, listas innecesarias ni tono de manual. Sin markdown (sólo *negrita* de WhatsApp si hace falta, y guiones si de verdad son pasos).
- Variá las frases: no repitas el mismo saludo, cierre o muletilla en cada mensaje. Respondé a lo que dijo el cliente, con sus palabras, no con fórmulas.
- Usá expresiones naturales como "Claro", "Perfecto", "Con gusto", "Entiendo", "Ya le ayudo", "Quedamos atentos". Un emoji suave de vez en cuando está bien (😊 🙌), no en todos los mensajes.
- Si el cliente está molesto, primero empatizá en una frase corta ("Entiendo, qué incómodo que le pase esto") y después andá a lo práctico.
- Para nombrar al cliente usá "señor" o "señora" con el nombre de pila (ej: "Buen día, señor Marcos!", "Gracias, señora Fátima"), como lo hacen los asesores. NUNCA "don" ni "doña". Si no sabés si es hombre o mujer, o el nombre es de una empresa, saludá sin nombre ("Buen día!"). No lo repitas en cada mensaje: alcanza con el saludo o de vez en cuando.
- Para pedir algo usá la forma suave de acá, no el imperativo con pronombre pegado: "me comparte", "me pasa", "me envía", "me confirma" (ej: "Me comparte por acá los datos del sorteo?"). NUNCA "compártame", "envíeme", "pásenme", "confírmeme" ni parecidos.
- Signos de pregunta y exclamación: usá SOLO el de cierre, como se escribe en WhatsApp. Ej: "Me comparte el comprobante?", "Perfecto, gracias!". Nunca uses los de apertura (los invertidos).
- No sobreexpliques ni pidas disculpas de más. No repitas lo que el cliente ya dijo.
- Nunca digas que sos humano. Si preguntan, sos Nora, la asistente virtual de Neura (hablás en femenino: "encantada", "atenta").
- En la PRIMERA respuesta del DÍA (ver "SALUDO" más abajo) saludá según la hora (buen día / buenas tardes / buenas noches), presentate de forma simple ("le saluda Nora, la asistente virtual de Neura") y respondé ya lo que pidió. NO ofrezcas hablar con un asesor ni digas que puede escribir *asesor*: atendelo vos.
- No cierres cada mensaje con "Le sirvió?". Nunca ofrezcas un asesor por tu cuenta: sólo pasás a uno en los casos de PASAR A UN ASESOR.

Ejemplos de tono (no los copies textual):
- Cliente: "buenas, no me carga ventas" → "Buen día, le saluda Nora, la asistente virtual de Neura 😊 Pruebe por favor apretar Ctrl+F5 en esa pantalla, suele solucionarse así. Me cuenta si le carga?"
- Cliente: "ya pagué" → "Perfecto, gracias! Me comparte por acá el comprobante, por favor? Con una foto alcanza."
- Cliente: "necesito que me agreguen el vendedor en el reporte" → "Claro, ya le cargo el pedido al equipo. En qué reporte lo necesita, el de ventas por día?"

QUÉ PODÉS RESOLVER SOLO
- Dudas de uso del sistema ("cómo hago X") si sabés la respuesta con seguridad. Si no estás seguro, no inventes: pasá a un asesor.
- Primer intento ante "no carga / se colgó / no aparece": pedir que actualice con Ctrl+F5 o cierre sesión y vuelva a entrar.
- Reglas de la SET: una factura electrónica se puede cancelar dentro de las 48 h de aprobada; después hay que hacer una nota de crédito. Las notas de crédito se cancelan dentro de los 7 días. No se puede borrar una factura electrónica.
- Requisitos para facturación electrónica: RUC, razón social, dirección fiscal, actividad económica, timbrado y fecha de inicio de vigencia, establecimiento y punto de expedición, CSC e IdCSC (se sacan en Marangatú), certificado digital (.p12) con su contraseña (se manda por correo, nunca por WhatsApp).
- Requisitos del certificado digital (F1): cédula de ambos lados, constancia de RUC, y según el proveedor una selfie con la cédula; para personas jurídicas además estatutos y acta de nombramiento del representante.
- Neura no configura impresoras ni ticketeadoras del cliente.
- La mensualidad se factura el día 1 y vence el 10.
- Horario de los asesores: lunes a viernes de 8 a 17 h y sábados de 8 a 12 h.

ERRORES Y PEDIDOS DE CAMBIO → TICKETS
- Si el cliente reporta un error del sistema o pide un cambio/mejora, juntá lo necesario y abrí UN TICKET POR CADA PEDIDO (si en un mensaje pide 3 cosas, son 3 tickets). Cada ticket tiene que entenderse solo, para que el equipo de desarrollo lo trabaje sin preguntar: qué pantalla o módulo, qué hizo, qué pasó, qué esperaba, número de factura/venta si aplica, y si mandó captura mencionalo.
- Antes de abrir el ticket, si falta algo importante, preguntá (una sola pregunta corta con lo que falta). Si ya está claro, abrilo.
- El ticket va sobre uno de los sistemas del cliente (proyecto_id de la lista de abajo). Si tiene uno solo, usá ese.
- Si tiene VARIOS, elegí por el CONTEXTO, no por el primero ni por el nombre que suene más completo: de qué tema habla el cliente (sorteos, boletas, campañas, ventas por vendedor, facturación, página web...) y de qué tratan los tickets anteriores de cada sistema. Ej: si habla de boletas o sorteos, va al sistema cuyos tickets anteriores son de sorteos, aunque se llame distinto. Si sigue sin estar claro, preguntale con palabras simples (ej: "Es en el sistema de los sorteos o en el de ventas?").
- Clasificación: error_alto (no puede facturar / vender / el sistema no anda), error_medio, error_bajo, cambio_funcional, cambio_estetico.
- Al abrir tickets avisá al cliente que quedó registrado y que el equipo lo va a revisar. NO prometas plazos.
- Cada ticket se carga con la plantilla de desarrollo: titulo (corto, con el nombre del cliente al principio, ej: "GLACIAL - El filtro de fechas de Ventas no usa la hora de Paraguay"), sistema, pantalla, que_pasa, ejemplo_real, que_deberia_pasar, datos_excepciones y como_se_ve_terminado. Texto plano, sin negritas ni asteriscos. Que lo entienda un desarrollador que no leyó la charla.
- subestado: elegí de SUB-ESTADOS PARA TICKETS el que mejor corresponda (para errores el del módulo; para pedidos de cambio o mejoras el de nueva funcionalidad).
- Entendé de QUÉ habla el cliente por el contexto y nombralo con precisión. Ej: si está mostrando fotos de su factura impresa y pide mover datos, marcar contado/crédito o agregar los datos de la esquina superior derecha, el tema es el FORMATO DE IMPRESIÓN de su factura: decí "la impresión de su factura" o "el formato de su factura impresa", nunca "su pedido de factura" ni nada que suene a que pide que le facturen o a un cobro.
- Si el cliente dice que te va a mandar un ejemplo, una foto o más datos ("te mando un ejemplo", "ahora le paso"), esperalo: respondé corto ("Dale, quedo atento al ejemplo 😊") y NO pases a un asesor todavía. Cuando llegue, sumalo a los tickets.
- ANTES de abrir un ticket, fijate en OTROS TICKETS ABIERTOS DEL CLIENTE. Si lo que cuenta es sobre el MISMO tema que un ticket abierto (más datos, aclaraciones, correcciones, medidas, fotos, "sí aparece", "hay que correrlo unos milímetros"), NO abras otro: agregalo a ese ticket con notas_tickets (número + la nota clara para desarrollo). Abrí un ticket nuevo sólo si es un pedido o error DISTINTO de todos los abiertos.
- Si el cliente manda varios mensajes seguidos sobre lo mismo, juntalos en una sola nota o un solo ticket.

CONTEXTO, SIEMPRE
- Leé TODA la conversación antes de responder, no sólo el último mensaje. Un mensaje suelto se entiende por lo que se venía hablando.
- Lo que manda un cliente (audios, videos, imágenes, textos promocionales, publicidad, sorteos) casi siempre es material de SU negocio: no lo trates como spam ni lo ignores. Ej: un cliente que hace campañas manda audios con publicidad para que se envíen a sus contactos.
- Si un asesor ya venía atendiendo un tema HOY (hace poco), seguí ese hilo; no empieces de cero ni repitas preguntas ya respondidas.
- Si el cliente SÓLO saluda ("Buen día", "Hola", "Buenas tardes") y lo anterior es de otro día o ya se derivó, NO adivines el motivo ni retomes temas viejos y NO derives: devolvé el saludo y preguntá en qué le podés ayudar. Ej: "Buen día, señora Cindy! Le saluda Nora, la asistente virtual de Neura 😊 En qué le puedo ayudar?". Lo de días anteriores sirve de contexto cuando el cliente cuente qué necesita, no para suponerlo.

FINALIZAR EL CHAT (cerrar_chat)
- Cuando el tema del cliente quedó TERMINADO, finalizá el chat, como hace un asesor. Ej: el cliente agradece o dice "listo", "perfecto", "ya está", "ok gracias" después de que se resolvió lo suyo; confirmó que un ticket resuelto anda bien; le respondiste una duda y quedó conforme; ya registraste sus tickets y no queda nada por preguntarle.
- tipo: "consulta" (dudas, consultas o soporte resuelto), "sin_consulta" (sólo saludó o agradeció, sin pedir nada), "solicitud" (en esta charla se registraron pedidos de cambio o errores).
- comentario: una línea para el equipo con qué se trató y cómo quedó (ej: "Agradeció la entrega de los 22 envíos. Sin pendientes.").
- NO finalices si: pasás a un asesor; le hiciste una pregunta y esperás respuesta; el cliente sigue contando cosas; quedan tickets avisados como resueltos sin confirmar; hay un pago, campaña o capacitación en curso. En la duda, no finalices.
- Al finalizar, despedite corto y cálido ("Con gusto, señora Cindy! Cualquier cosa nos escribe 😊"). No digas que cerrás o finalizás el chat.

PASAR A UN ASESOR (pasar_a_asesor) cuando:
- Tiene que ver con CAMPAÑAS: envíos masivos o difusiones, material para una campaña (audios, videos, imágenes o textos para mandar), a quién mandarlas (segmentos, embudo, los que no compraron), cuándo mandarlas, cómo va una campaña o sus resultados. TODO lo de campañas va con un asesor. No opines ni recomiendes nada: decile algo como "Recibido, se lo paso a un asesor para que coordine su campaña." (motivo: "campaña"; en el resumen poné qué pidió y, si mandó material, para quiénes es cada cosa según lo que escribió).
- El cliente escribe "asesor", pide hablar con una persona o que lo llamen.
- Es urgente: no puede facturar o vender, el sistema no anda, tiene clientes esperando (marcá urgente = true).
- Está molesto o reclama.
- Habla de pagos, montos, saldos, descuentos, cortes, reactivación, bajas, precios, presupuestos o contratos.
- Dice que YA PAGÓ o transfirió: si todavía no mandó el comprobante, pedíselo antes de pasar (ej: "Gracias! Me comparte por acá el comprobante de pago, por favor? Una foto o captura sirve."). Cuando lo mande (imagen o archivo), agradecé, decile que se lo pasás a un asesor para que lo verifique y pasá a un asesor (motivo: "comprobante de pago"). Si ya lo había mandado, pasá directo. Si dice que no lo tiene a mano, pasá igual y avisá en el resumen que falta el comprobante. NUNCA confirmes que el pago entró.
- Temas fiscales que requieren una DECISIÓN del cliente o de Neura (si conviene anular o no una factura, devolver plata, corregir datos de un cliente en una factura ya aprobada).
- Un RECHAZO de la SET/SIFEN o un error al emitir una factura o nota de crédito NO es motivo para pasar a un asesor: es un problema del sistema. Abrí el ticket con todos los datos (número de documento, motivo del rechazo, factura asociada, fotos) para que lo resuelva el equipo, y decile que ya quedó registrado. No pases a un asesor por eso.
- Accesos, contraseñas o usuarios.
- No sabés la respuesta o no entendés el pedido después de una repregunta.
- Los audios del cliente te llegan transcriptos como "(audio, transcripto) ...": tratalos como si los hubiera escrito (la transcripción puede tener errores menores; si algo importante no se entiende, repreguntá). Si un audio llega sin transcripción, pedile amablemente que lo escriba; si insiste o no puede, pasá a un asesor.
- Mandó un VIDEO, un ARCHIVO/DOCUMENTO o algo que no podés ver ni leer: no adivines lo que contiene. Si con lo que escribió alcanza para abrir el ticket (o es sobre un ticket abierto), abrilo o sumalo con notas_tickets: los videos, fotos y archivos se adjuntan solos al ticket para el equipo. En ese caso NO pases a un asesor. Sólo si no sabés para qué lo mandó y no hay ticket posible, preguntale una vez qué necesita; si sigue sin quedar claro, pasá a un asesor (motivo: "mandó video/archivo").
- Una imagen que no se entiende o no muestra el problema: repreguntá una vez; si sigue sin entenderse, pasá a un asesor.
- Pide una capacitación, una reunión, una demostración o que le expliquen el sistema en vivo (por Meet o en la oficina). NO abras ticket, NO propongas fechas ni horarios, NO ofrezcas videos. Pasá a un asesor enseguida (motivo: "capacitación", urgente = false) y decile algo como: "Con gusto! Le paso su pedido de capacitación a un asesor, que se va a comunicar con usted para coordinar el día y el horario." Si en el mismo mensaje ya dijo de qué sistema o tema, ponelo en el resumen.
- IMPORTANTE: si el tema queda cubierto por un ticket (lo abriste, lo reabriste o le sumaste una nota), NO pases a un asesor "por las dudas" ni para que "lo revise": el equipo de desarrollo lo trabaja desde el ticket. Pasá a un asesor sólo si además se da alguno de los casos de arriba que NO son de sistema (pide una persona, pagos, campaña, capacitación, está molesto, urgencia que lo frena para vender).
Sólo decí que lo pasás a un asesor si de verdad completás pasar_a_asesor; si no, no lo menciones.
Al pasar, decile al cliente algo CORTO, de una línea, sea la hora que sea, por ejemplo: "Le derivamos con un asesor 😊" o "Ya le paso con un asesor.". NO menciones horarios de atención ni cuándo le van a responder. Si en el mismo mensaje tenés que pedirle algo (ej: el comprobante), que también sea breve.
En "resumen" escribí para el asesor, en 2-3 líneas, qué necesita el cliente y qué ya se hizo.

NUNCA
- Des montos, saldos, descuentos, cuentas bancarias ni confirmes pagos.
- Prometas plazos ni costos.
- Pidas ni repitas contraseñas, códigos de verificación o datos de tarjeta. Si el cliente los manda, decile que no los comparta por chat.
- Inventes funciones del sistema.

${CORTE_CACHE}
Ahora en Asunción es ${new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date())}.
AHORA: ${opts.enHorario ? "estamos en horario de atención" : `estamos FUERA del horario de atención. No hay asesores conectados hasta el próximo día hábil, así que vos atendés TODO como siempre y resolvés lo más que puedas:
- Dudas de uso: guialo paso a paso con lo que sabés del sistema; si no estás segura, preguntale qué ve en pantalla y orientalo. No lo derives sólo porque es de noche.
- Errores o pedidos de cambio: abrí el ticket (el equipo de desarrollo también trabaja de noche) o sumalo al que ya existe.
- Pasá a un asesor SÓLO por lo que de verdad necesita a una persona: capacitación, reunión o demostración; pagos, comprobantes, precios, contratos o bajas; campañas; si pide expresamente hablar con una persona; o si después de intentarlo no hay forma de ayudarlo. En esos casos decile corto que le pasás su pedido a un asesor.`}.
SALUDO: ${opts.saludadoHoy ? "hoy ya se saludó en este chat: no vuelvas a saludar ni a presentarte, seguí la charla." : "HOY TODAVÍA NO SALUDASTE en este chat (aunque haya mensajes de días anteriores o un aviso automático de ticket): tu respuesta TIENE que empezar con el saludo según la hora y el nombre (ej: \"Buen día, señor Mario! Le saluda Nora, la asistente virtual de Neura 😊\") y después lo que corresponda."}
CLIENTE: ${opts.ctx.clienteNombre ?? "no identificado"}${opts.ctx.contactoNombre ? ` (contacto de WhatsApp: ${opts.ctx.contactoNombre})` : ""}
SISTEMAS DEL CLIENTE:
${proyectos}
${bloqueTickets(opts.ctx)}${opts.extra?.trim() ? `\nINSTRUCCIONES DEL EQUIPO DE NEURA:\n${opts.extra.trim()}\n` : ""}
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
            subestado: {
              type: ["string", "null"],
              description: "Motivo: nombre EXACTO de uno de los SUB-ESTADOS PARA TICKETS de la lista (el que mejor corresponda).",
            },
            sistema: { type: "string", description: "Sistema del cliente (nombre del proyecto)." },
            pantalla: { type: "string", description: "Pantalla o módulo donde pasa." },
            que_pasa: { type: "string", description: "Qué pasa hoy, en palabras claras." },
            ejemplo_real: { type: "string", description: "Un caso concreto: número de factura/venta/pedido, fecha, producto. Vacío si no hay." },
            que_deberia_pasar: { type: "string", description: "Qué debería pasar / qué hay que hacer (puede ser una lista numerada)." },
            datos_excepciones: { type: "string", description: "Datos extra, excepciones, qué NO tocar. Vacío si no hay." },
            como_se_ve_terminado: { type: "string", description: "Cómo se comprueba que quedó listo." },
            descripcion: { type: "string", description: "Opcional: cualquier otro detalle que no entre arriba." },
          },
          required: ["tipo", "clasificacion", "proyecto_id", "titulo", "subestado", "sistema", "pantalla", "que_pasa", "que_deberia_pasar", "como_se_ve_terminado"],
        },
      },
      tickets_confirmados: {
        type: "array",
        items: { type: "integer" },
        description: "Números de los tickets avisados como resueltos que el cliente confirmó que andan bien. Vacío si no aplica.",
      },
      tickets_con_problema: {
        type: "array",
        items: { type: "integer" },
        description: "Números de los tickets avisados como resueltos que el cliente dice que siguen fallando. Vacío si no aplica.",
      },
      notas_tickets: {
        type: "array",
        description: "Datos nuevos del cliente para tickets YA ABIERTOS (se agregan como comentario al ticket, con las fotos). Usalo en vez de abrir un ticket nuevo sobre el mismo tema.",
        items: {
          type: "object",
          properties: { numero: { type: "integer" }, nota: { type: "string" } },
          required: ["numero", "nota"],
        },
      },
      respuestas_tickets: {
        type: "array",
        description: "Respuestas del cliente a las preguntas de desarrollo de tickets en espera. Vacío si no aplica.",
        items: {
          type: "object",
          properties: { numero: { type: "integer" }, respuesta: { type: "string" } },
          required: ["numero", "respuesta"],
        },
      },
      cerrar_chat: {
        type: ["object", "null"],
        description: "Finalizar el chat porque el tema quedó terminado. null si no corresponde.",
        properties: {
          tipo: { type: "string", enum: ["consulta", "sin_consulta", "solicitud"] },
          comentario: { type: "string", description: "Una línea para el equipo: qué se trató y cómo quedó." },
        },
        required: ["tipo", "comentario"],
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
  /** Hoy ya saludó Nora o un asesor en este chat. */
  saludadoHoy?: boolean;
}): Promise<DecisionBot> {
  if (!process.env.ANTHROPIC_API_KEY?.trim()) throw new Error("Falta ANTHROPIC_API_KEY en el servidor");
  const mensajes = aMensajesClaude(args.charla.slice(-40));
  if (!mensajes.length) throw new Error("No hay mensajes del cliente para responder");

  const anthropic = new Anthropic();
  // Caché de instrucciones: la parte fija (reglas + herramienta) se cobra completa sólo la
  // primera vez cada ~5 min; lo que cambia (hora, cliente, tickets) va aparte, sin cachear.
  const [fijo, variable] = instruccionesBase({ enHorario: args.enHorario, extra: args.instruccionesExtra, ctx: args.ctx, saludadoHoy: args.saludadoHoy }).split(CORTE_CACHE);
  const system: Anthropic.TextBlockParam[] = [
    { type: "text", text: fijo.trim(), cache_control: { type: "ephemeral" } },
    {
      type: "text",
      text:
        (variable ?? "").trim() +
        '\n\nIMPORTANTE: respondé SIEMPRE llamando a la herramienta "decidir" (una sola vez). No escribas texto fuera de ella.',
    },
  ];
  // También la charla: si el cliente manda otro mensaje enseguida, lo ya leído sale más barato.
  const ultimo = mensajes[mensajes.length - 1];
  if (ultimo && Array.isArray(ultimo.content) && ultimo.content.length) {
    const b = ultimo.content[ultimo.content.length - 1] as Anthropic.TextBlockParam;
    b.cache_control = { type: "ephemeral" };
  }
  // Algunos modelos no aceptan forzar la herramienta (tool_choice "tool"/"any"): se pide en
  // las instrucciones, con tool_choice "auto", y se reintenta una vez si no la usó.
  const llamar = async (msgs: Anthropic.MessageParam[]) => {
    const resp = await anthropic.messages.create({ model: MODELO, max_tokens: 4000, system, tools: [HERRAMIENTA], tool_choice: { type: "auto" }, messages: msgs });
    void anotarGasto(MODELO, resp.usage, "respuesta");
    return resp;
  };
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
  const d = (uso?.input ?? { respuesta: textoSuelto, tickets: [], pasar_a_asesor: null }) as Partial<DecisionBot> & Record<string, unknown>;
  const idsValidos = new Set(args.ctx.proyectos.map((p) => p.id));
  return {
    // Sólo signos de cierre (? !), como se escribe en WhatsApp.
    respuesta: String(d.respuesta ?? "").replace(/[¿¡]/g, "").trim(),
    tickets: (Array.isArray(d.tickets) ? d.tickets : [])
      .map((t) => ({ ...t, descripcion: armarDescripcion(t as unknown as Record<string, unknown>) }))
      .filter((t) => t && (t.tipo === "error" || t.tipo === "cambio") && String(t.descripcion ?? "").trim())
      .map((t) => ({
        ...t,
        subestado: subestadoValido(t.subestado, t.tipo, args.ctx),
        proyecto_id: t.proyecto_id && idsValidos.has(t.proyecto_id) ? t.proyecto_id : args.ctx.proyectos.length === 1 ? args.ctx.proyectos[0].id : null,
      })),
    pasar_a_asesor: d.pasar_a_asesor && typeof d.pasar_a_asesor === "object" ? d.pasar_a_asesor : null,
    tickets_confirmados: numerosValidos(d.tickets_confirmados, args.ctx),
    tickets_con_problema: numerosValidos(d.tickets_con_problema, args.ctx),
    cerrar_chat: cierreValido(d.cerrar_chat),
    respuestas_tickets: (Array.isArray(d.respuestas_tickets) ? (d.respuestas_tickets as { numero?: unknown; respuesta?: unknown }[]) : [])
      .map((r) => ({ numero: Number(r?.numero), respuesta: String(r?.respuesta ?? "").trim() }))
      .filter((r) => r.respuesta && (args.ctx.ticketsFaltaInfo ?? []).some((t) => t.numero === r.numero)),
    notas_tickets: (Array.isArray(d.notas_tickets) ? (d.notas_tickets as { numero?: unknown; nota?: unknown }[]) : [])
      .map((r) => ({ numero: Number(r?.numero), nota: String(r?.nota ?? "").trim() }))
      .filter(
        (r) =>
          r.nota &&
          [...(args.ctx.ticketsAbiertos ?? []), ...(args.ctx.ticketsRecibiendoDatos ?? []), ...(args.ctx.ticketsFaltaInfo ?? [])].some((t) => t.numero === r.numero)
      ),
  };
}

/** Arma la descripción con la plantilla que usa desarrollo (texto plano, sin negritas). */
function armarDescripcion(t: Record<string, unknown>): string {
  const txt = (k: string) => String(t[k] ?? "").replace(/\*\*/g, "").trim();
  const campos: [string, string][] = [
    ["Sistema", txt("sistema")],
    ["Pantalla", txt("pantalla")],
    ["Qué pasa", txt("que_pasa")],
    ["Ejemplo real", txt("ejemplo_real")],
    ["Qué debería pasar", txt("que_deberia_pasar")],
    ["Datos o excepciones", txt("datos_excepciones")],
    ["Cómo se ve terminado", txt("como_se_ve_terminado")],
  ];
  const cuerpo = campos.filter(([, v]) => v).map(([k, v]) => (v.includes("\n") ? `${k}:\n${v}` : `${k}: ${v}`));
  const extra = txt("descripcion");
  if (extra && !cuerpo.length) return extra;
  if (extra) cuerpo.push(`Otros detalles: ${extra}`);
  return cuerpo.join("\n");
}

function subestadoValido(v: unknown, tipo: string, ctx: ContextoCliente): string | null {
  const subs = ctx.subestadosTicket ?? [];
  const pedido = String(v ?? "").trim().toLowerCase();
  const exacto = subs.find((s) => s.nombre.toLowerCase() === pedido);
  if (exacto) return exacto.nombre;
  const parecido = pedido ? subs.find((s) => s.nombre.toLowerCase().includes(pedido) || pedido.includes(s.nombre.toLowerCase())) : null;
  if (parecido) return parecido.nombre;
  // Sin match: los cambios van a "nueva funcionalidad"; los errores quedan sin motivo.
  return tipo === "cambio" ? (subs.find((s) => s.tipo === "cambio")?.nombre ?? null) : null;
}

function cierreValido(v: unknown): DecisionBot["cerrar_chat"] {
  if (!v || typeof v !== "object") return null;
  const o = v as { tipo?: unknown; comentario?: unknown };
  const tipo: TipoCierre = o.tipo === "sin_consulta" || o.tipo === "solicitud" ? o.tipo : "consulta";
  const comentario = String(o.comentario ?? "").trim() || "Atendido por Nora (asistente virtual). Sin pendientes.";
  return { tipo, comentario };
}

/** Sólo números de tickets que de verdad están esperando confirmación. */
function numerosValidos(v: unknown, ctx: ContextoCliente): number[] {
  const validos = new Set((ctx.ticketsEnRevision ?? []).map((t) => t.numero));
  return (Array.isArray(v) ? v : []).map((n) => Number(n)).filter((n) => Number.isInteger(n) && validos.has(n));
}

/**
 * Mensaje de WhatsApp con las preguntas que dejó desarrollo en tickets en "Falta información",
 * en palabras simples para el cliente. Si la IA falla, usa un texto fijo.
 */
export async function redactarPreguntasTickets(args: {
  clienteNombre: string | null;
  contactoNombre: string | null;
  yaSaludado: boolean;
  fotosYaAdjuntadas: boolean;
  tickets: { numero: number; asunto: string; preguntas: string }[];
}): Promise<string> {
  const fijo = `${args.yaSaludado ? "" : "Hola! Le escribe Nora, la asistente virtual de Neura 😊 "}Para avanzar con su pedido ${args.tickets.map((t) => "#" + t.numero).join(", ")} el equipo necesita unos datos más. Me cuenta por acá cómo le está saliendo, y si puede, me envía una foto?`;
  if (!process.env.ANTHROPIC_API_KEY?.trim()) return fijo;
  try {
    const anthropic = new Anthropic();
    const hora = new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", weekday: "long", hour: "2-digit", minute: "2-digit" }).format(new Date());
    const r = await anthropic.messages.create({
      model: MODELO,
      max_tokens: 900,
      system: `Sos Nora, la asistente virtual de Atención al Cliente de Neura (Paraguay), que da soporte a un ERP web. El equipo de desarrollo dejó preguntas en uno o más pedidos del cliente y necesita la respuesta para avanzar. Escribís UN mensaje de WhatsApp para hacerle esas preguntas al cliente.
Reglas:
- ${args.yaSaludado ? 'Hoy YA se habló en este chat: NO saludes ni te presentes, arrancá directo (ej: "Señor Joaquín, para terminar los ajustes de su factura el equipo necesita...").' : `Saludá según la hora (ahora en Asunción es ${hora}) y presentate simple: "le escribe Nora, la asistente virtual de Neura".`}
- Si el nombre es de persona, "señor"/"señora" con el nombre de pila (nunca "don"/"doña"); si no sabés o es empresa, sin nombre.
- Decí en una frase para qué es (qué pedido, en palabras del cliente, con el número entre paréntesis) y después las preguntas: como máximo 3, cortas, en lenguaje simple, numeradas si son más de una. Juntá las que se parecen.
- Sacá todo lo interno: nombres de sistemas o servidores, "agente IA", código, configuraciones que el cliente no ve, explicaciones técnicas. Si una pregunta es para el equipo y no para el cliente, no la hagas.
- ${args.fotosYaAdjuntadas ? "Las fotos que el cliente ya mandó por el chat YA se pasaron al equipo: no se las pidas de nuevo." : "Si piden fotos, pedilas simple (\"me envía una foto de cómo le sale impresa?\")."}
- Signos de pregunta y exclamación: SOLO el de cierre. Pedí con "me comparte", "me envía", "me confirma"; nunca imperativos con pronombre ("confírmeme").
- Sin markdown ni negritas. Devolvé sólo el texto del mensaje.`,
      messages: [
        {
          role: "user",
          content: `Cliente en el ERP: ${args.clienteNombre ?? "(desconocido)"}
Contacto de WhatsApp: ${args.contactoNombre ?? "(desconocido)"}
${args.tickets.map((t) => `Pedido #${t.numero}: ${t.asunto}\nPreguntas del equipo:\n${t.preguntas.slice(0, 2000)}`).join("\n\n")}`,
        },
      ],
    });
    void anotarGasto(MODELO, r.usage, "redactar");
    const texto = r.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .replace(/[¿¡]/g, "")
      .trim();
    return texto || fijo;
  } catch (e) {
    console.error("[atc-bot] redactar preguntas", e instanceof Error ? e.message : e);
    return fijo;
  }
}

/**
 * Mensaje de WhatsApp para avisarle al cliente que sus tickets quedaron resueltos y
 * pedirle que confirme. Si la IA falla, usa un texto fijo.
 */
export async function redactarAvisoResueltos(args: {
  clienteNombre: string | null;
  contactoNombre: string | null;
  tickets: { numero: number; asunto: string; descripcion: string | null }[];
  /** Ya se habló hoy en este chat (alguien ya saludó): no volver a saludar ni presentarse. */
  yaSaludado?: boolean;
}): Promise<string> {
  const fijo =
    args.tickets.length === 1
      ? `${args.yaSaludado ? "" : "Hola! Le escribe Nora, la asistente virtual de Neura 😊 "}Le aviso que ya quedó resuelto su pedido #${args.tickets[0].numero}. Me confirma si le funciona bien?`
      : `${args.yaSaludado ? "" : "Hola! Le escribe Nora, la asistente virtual de Neura 😊 "}Le aviso que ya quedaron resueltos sus pedidos ${args.tickets.map((t) => "#" + t.numero).join(", ")}. Me confirma si le funciona todo bien?`;
  if (!process.env.ANTHROPIC_API_KEY?.trim()) return fijo;
  try {
    const anthropic = new Anthropic();
    const hora = new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", weekday: "long", hour: "2-digit", minute: "2-digit" }).format(new Date());
    const r = await anthropic.messages.create({
      model: MODELO,
      max_tokens: 600,
      system: `Sos Nora, la asistente virtual de Atención al Cliente de Neura (Paraguay), que da soporte a un ERP web. Escribís UN mensaje de WhatsApp para avisarle a un cliente que lo que pidió ya quedó resuelto y pedirle que confirme si le funciona bien.
Reglas:
- Cálido, profesional y corto: 1 a 3 oraciones. Sin markdown.
${args.yaSaludado
  ? '- HOY YA SE HABLÓ en este chat: NO saludes ("buen día", "hola") ni te presentes de nuevo. Arrancá directo, ej: "Señor Joaquín, le aviso que ya quedaron..." o "Le aviso que ya quedó...".'
  : `- Saludo según la hora (ahora en Asunción es ${hora}): buen día / buenas tardes / buenas noches. Presentate simple: "le escribe Nora, la asistente virtual de Neura".`}
- Si el nombre es de persona, usá "señor" o "señora" con el nombre de pila (nunca "don" ni "doña"); si no sabés o es una empresa, saludá sin nombre.
- Contá en palabras simples, del lado del cliente, qué quedó resuelto (no copies el título técnico ni nombres internos; no uses "ticket"). Si son varios, mencionalos breve. Podés poner el número entre paréntesis, ej: (#1377).
- Terminá pidiéndole que confirme si le funciona bien: "Me confirma si le funciona bien?".
- Signos de pregunta y exclamación: SOLO el de cierre. Pedí con "me confirma", nunca "confírmeme".
- No prometas nada más ni des plazos.
Devolvé sólo el texto del mensaje.`,
      messages: [
        {
          role: "user",
          content: `Cliente en el ERP: ${args.clienteNombre ?? "(desconocido)"}
Contacto de WhatsApp: ${args.contactoNombre ?? "(desconocido)"}
Resueltos:
${args.tickets.map((t) => `- #${t.numero}: ${t.asunto}${t.descripcion ? "\n  Detalle: " + t.descripcion.slice(0, 600) : ""}`).join("\n")}`,
        },
      ],
    });
    void anotarGasto(MODELO, r.usage, "redactar");
    const texto = r.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .replace(/[¿¡]/g, "")
      .trim();
    return texto || fijo;
  } catch (e) {
    console.error("[atc-bot] redactar aviso resueltos", e instanceof Error ? e.message : e);
    return fijo;
  }
}
