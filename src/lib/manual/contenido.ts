/**
 * Manual de usuario: una guía por tarea, escrita para ESTE ERP. Cada guía declara la pantalla que
 * explica (`ruta`), así se muestra solo si esa pantalla está en el menú de la persona.
 *
 * Los pasos con `marca` llevan una flecha sobre la captura: `marca` es el texto del botón o campo en
 * esa captura y su posición sale de marcas.json (se mide sobre la pantalla real al sacar la captura).
 * Las capturas están en public/guias/neura, con los datos reales difuminados.
 */
/** t: la frase grande, una sola acción. d: aclaración, en letra chica. */
export type Paso = { t: string; d?: string; marca?: string };
export type Bloque = { img?: string; alt?: string; pasos?: Paso[]; texto?: string; consejo?: string; ojo?: string; rubro?: "comercio" | "gastronomia" };
export type Guia = {
  id: string;
  grupo: string;
  titulo: string;
  resumen: string;
  /** Pantalla que explica. Sin ruta: se muestra siempre. */
  ruta?: string;
  rubro?: string;
  bloques: Bloque[];
};

/** Cómo se llega a la pantalla de cada guía: el renglón del menú y la tarjeta de su portada. */
/** El tercer dato es la captura de la portada, cuando la tarjeta no entra en la primera (hay que bajar). */
export const LLEGAR: Record<string, [string, string?, string?]> = {
  cliente: ["Comercial", "Clientes"],
  crm: ["Comercial", "CRM Funnel"],
  agenda: ["Comercial", "Agenda"],
  propuestas: ["Comercial", "Propuestas"],
  "proyecto-nuevo": ["Comercial", "Proyectos"],
  "proyecto-mover": ["Comercial", "Proyectos"],
  "proyecto-buscar": ["Comercial", "Proyectos"],
  "proyecto-ficha": ["Comercial", "Proyectos"],
  "proyecto-datos": ["Comercial", "Proyectos"],
  "proyecto-comentarios": ["Comercial", "Proyectos"],
  "proyecto-qa": ["Comercial", "Proyectos"],
  "proyecto-credenciales": ["Comercial", "Proyectos"],
  "proyecto-acceso": ["Comercial", "Proyectos"],
  "proyectos-tareas": ["Comercial", "Proyectos"],
  "proyectos-paginas": ["Comercial", "Proyectos"],
  "proyectos-reportes": ["Comercial", "Proyectos"],
  tableros: ["Comercial", "Tableros", "panel-comercial-2"],
  "tableros-sla": ["Comercial", "Tableros", "panel-comercial-2"],
  produccion: ["Operaciones", "Producción"],
  "qa-center": ["Comercial", "QA Center"],
  "qa-resultados": ["Comercial", "QA Center"],
  "gestion-clientes": ["Comercial", "Gestión Clientes"],
  finalizadas: ["Omnicanal", "Finalizadas"],
  "historial-omnicanal": ["Omnicanal", "Historial omnicanal"],
  monitoreo: ["Omnicanal", "Monitoreo"],
  campanas: ["Omnicanal", "Campañas"],
  "chat-interno": ["Omnicanal", "Chat interno"],
  "soporte-dashboard": ["Soporte", "Dashboard"],
  "ticket-filtrar": ["Soporte", "Tickets"],
  "ticket-detalle": ["Soporte", "Tickets"],
  neurita: ["Soporte", "Neurita"],
  "soporte-config": ["Soporte", "Configuración"],
  "chat-responder": ["Omnicanal", "Conversaciones"],
  "chat-transferir": ["Omnicanal", "Conversaciones"],
  "chat-finalizar": ["Omnicanal", "Conversaciones"],
  "chat-ticket": ["Omnicanal", "Conversaciones"],
  tickets: ["Soporte", "Tickets"],
  cobranzas: ["Finanzas", "Cobranzas"],
  reportes: ["Finanzas", "Reportes", "panel-finanzas-2"],
  "producto-buscar": ["Operaciones", "Productos"],
  "producto-nuevo": ["Operaciones", "Productos"],
  "productos-importar": ["Operaciones", "Productos"],
  "inventario-movimientos": ["Operaciones", "Movimientos"],
  "inventario-ajuste": ["Operaciones", "Ajustes y pérdidas"],
  "inventario-perdida": ["Operaciones", "Ajustes y pérdidas"],
  "inventario-traslado": ["Operaciones", "Traslados"],
  "inventario-depositos": ["Operaciones", "Depósitos"],
  "inventario-categorias": ["Operaciones", "Categorías"],
  "caja-abrir": ["Finanzas", "Turnos y arqueo"],
  "caja-vender": ["Finanzas", "Vender"],
  "caja-documento": ["Finanzas", "Vender"],
  "caja-retiro": ["Finanzas", "Vender"],
  "caja-turno": ["Finanzas", "Vender"],
  "caja-cerrar": ["Finanzas", "Vender"],
  "caja-configurar": ["Finanzas", "Turnos y arqueo"],
  "ordenes-venta": ["Finanzas", "Órdenes de venta"],
  "ventas-pedidos": ["Finanzas", "Pedidos"],
  deliverys: ["Finanzas", "Deliverys"],
  "factura-manual": ["Finanzas", "Factura manual"],
  "notas-credito": ["Finanzas", "Notas de crédito", "panel-finanzas-2"],
  "pagos-cobrar": ["Finanzas", "Pagos"],
  comisiones: ["Comercial", "Comisiones"],
  "gasto-solicitar": ["Finanzas", "Gastos"],
  "gasto-aprobar": ["Finanzas", "Gastos"],
  "gastos-mensuales": ["Finanzas", "Gastos"],
  "gasto-factura": ["Finanzas", "Gastos"],
  "cliente-contratos": ["Comercial", "Gestión Clientes"],
  compras: ["Finanzas", "Compras", "panel-finanzas-2"],
  "compra-nueva": ["Finanzas", "Compras", "panel-finanzas-2"],
  "compras-pagos": ["Finanzas", "Pagos a proveedores", "panel-finanzas-2"],
  proveedores: ["Finanzas", "Proveedores", "panel-finanzas-2"],
  "compras-roles": ["Administración", "Roles del flujo de compra"],
  "usuario-nuevo": ["RRHH", "Usuarios y accesos"],
  guardias: ["RRHH", "Guardias"],
  "personal-lista": ["RRHH", "Gestión de Personal"],
  "personal-ficha": ["RRHH", "Gestión de Personal"],
  "personal-asistencia": ["RRHH", "Gestión de Personal"],
  "personal-incidencias": ["RRHH", "Gestión de Personal"],
  "personal-desempeno": ["RRHH", "Gestión de Personal"],
  "personal-vacaciones": ["RRHH", "Gestión de Personal"],
  "usuario-editar": ["RRHH", "Usuarios y accesos"],
  organigrama: ["RRHH", "Organigrama"],
  planes: ["Comercial", "Planes"],
  configuracion: ["Administración", "Configuración"],
  "config-facturacion": ["Administración", "Facturación"],
  "equipos-supervision": ["Administración", "Equipos y supervisión"],
};
/** La captura de la portada que abre cada renglón del menú. */
export const PANELES: Record<string, string> = {
  Comercial: "panel-comercial",
  Finanzas: "panel-finanzas",
  Operaciones: "panel-operaciones",
  Omnicanal: "panel-omnicanal",
  Soporte: "panel-soporte",
  RRHH: "panel-rrhh",
  Administración: "panel-administracion",
};
/** La captura donde se ve el renglón en el menú, si no es la de Inicio. */
export const MENUS: Record<string, string> = {};

export const GUIAS: Guia[] = [
  // ── Primeros pasos ────────────────────────────────────────────────────────────────────
  {
    id: "moverse", grupo: "Primeros pasos", titulo: "Cómo moverte por el sistema",
    resumen: "El menú, las portadas, el buscador y cómo volver.",
    bloques: [
      { img: "inicio", alt: "Pantalla de inicio con el menú a la izquierda", pasos: [
        { t: "El menú de la izquierda tiene un renglón por área.", d: "Comercial, Finanzas, Omnicanal, Soporte… Ves solo las áreas que tenés habilitadas.", marca: "Comercial" },
      ] },
      { img: "panel-comercial", alt: "Portada de Comercial con sus tarjetas", pasos: [
        { t: "Al tocar un área se abre su portada, con una tarjeta por pantalla.", d: "Tocá la tarjeta de la pantalla a la que querés entrar.", marca: "Clientes" },
      ] },
      { img: "clientes", alt: "Pantalla de Clientes", pasos: [
        { t: "Para volver a la portada, usá el link de arriba a la izquierda.", d: "Dice el área y la pantalla donde estás: «← Comercial / Clientes»." },
      ] },
      { img: "inicio", pasos: [
        { t: "Si no encontrás una pantalla, escribí su nombre en el buscador del menú.", d: "Te muestra la pantalla directamente, sin pasar por la portada.", marca: "Buscar en el menú…" },
      ], consejo: "Arriba a la derecha están la Ayuda en línea, las Guardias de la semana y la campanita con tus avisos." },
    ],
  },
  {
    id: "inicio", grupo: "Primeros pasos", ruta: "/", titulo: "Entender la pantalla de Inicio",
    resumen: "Los números del período y cómo cambiarlo.",
    bloques: [
      { img: "inicio", alt: "Pantalla de inicio", pasos: [
        { t: "Inicio muestra cómo viene la empresa en el período elegido.", d: "Leads nuevos, ventas facturadas, clientes ganados y suscripciones nuevas." },
        { t: "Arriba a la derecha elegís el período: Hoy, 7 días, 30 días, Mes actual o Año." },
        { t: "Con las pestañas cambiás de vista: Comercial, Financiero o Deuda de suscripciones.", d: "Cada persona ve las vistas que tiene habilitadas." },
      ] },
    ],
  },

  // ── Clientes y ventas ─────────────────────────────────────────────────────────────────
  {
    id: "cliente", grupo: "Clientes y ventas", ruta: "/clientes", titulo: "Cargar un cliente",
    resumen: "Sumar una empresa o una persona a la base de clientes.",
    bloques: [
      { img: "clientes", alt: "Lista de clientes", pasos: [
        { t: "Tocá Nuevo cliente.", marca: "Nuevo cliente" },
      ] },
      { img: "cliente-nuevo", alt: "Formulario para crear un cliente", pasos: [
        { t: "Elegí si es una Empresa o una Persona.", marca: "Empresa" },
        { t: "Escribí el nombre.", marca: "NOMBRE DE EMPRESA *" },
        { t: "Elegí el tipo de servicio.", marca: "TIPO DE SERVICIO *" },
        { t: "Cargá la persona de contacto y su teléfono.", marca: "PERSONA DE CONTACTO *" },
        { t: "Completá lo demás si lo tenés y tocá Guardar cliente, al final del formulario.", d: "RUC, razón social, email, dirección, vendedor responsable y plan." },
      ], ojo: "Los campos con * son obligatorios: sin ellos no deja guardar." },
    ],
  },
  {
    id: "crm", grupo: "Clientes y ventas", ruta: "/crm", titulo: "Seguir a los posibles clientes",
    resumen: "Cargar un prospecto y moverlo por las etapas hasta que sea cliente.",
    bloques: [
      { img: "crm", alt: "Tablero del CRM con una columna por etapa", pasos: [
        { t: "Cada columna es una etapa y cada tarjeta es un prospecto.", d: "Lead, Contactado, Charlando, Negociación, Ganado.", marca: "Kanban" },
        { t: "Para cambiarlo de etapa, arrastrá la tarjeta a otra columna.", d: "También podés usar «Mover a etapa» en la misma tarjeta." },
        { t: "Para cargar uno nuevo, tocá Nuevo prospecto.", marca: "Nuevo prospecto" },
      ] },
      { img: "crm-nuevo", alt: "Formulario para crear un prospecto", pasos: [
        { t: "Escribí la empresa y la persona de contacto.", marca: "EMPRESA *" },
        { t: "Cargá el teléfono.", marca: "TELÉFONO" },
        { t: "Elegí en qué etapa arranca.", marca: "ETAPA INICIAL" },
        { t: "Anotá la próxima acción con su fecha y tocá Guardar prospecto, al final." },
      ], consejo: "Cuando el prospecto cierra, tocá «Transformar a cliente» en su tarjeta: crea el cliente con esos datos y lo marca como Ganado." },
    ],
  },
  {
    id: "agenda", grupo: "Clientes y ventas", ruta: "/dashboard/agenda", titulo: "Agendar una cita",
    resumen: "Una reunión, una demo o una capacitación, con día y hora.",
    bloques: [
      { img: "agenda", alt: "Agenda de la semana", pasos: [
        { t: "Tocá Nueva cita.", marca: "Nueva cita" },
      ] },
      { img: "agenda-nueva", alt: "Ventana para crear una cita", pasos: [
        { t: "Poné un título.", d: "Por ejemplo: Demo con cliente.", marca: "Título *" },
        { t: "Elegí quiénes participan.", marca: "Responsables *" },
        { t: "Elegí la fecha y la hora de inicio.", d: "Con los botones 15m, 30m, 1h marcás cuánto dura.", marca: "Fecha *" },
        { t: "Si es con un cliente, elegilo.", d: "Si todavía no es cliente, usá «Nuevo contacto».", marca: "Cliente existente" },
        { t: "Tocá Guardar.", marca: "Guardar" },
      ] },
    ],
  },

  {
    id: "propuestas", grupo: "Clientes y ventas", ruta: "/propuestas", titulo: "Armar una propuesta comercial",
    resumen: "Elegir los servicios, poner el cliente y los precios, y bajar el PDF.",
    bloques: [
      { img: "propuestas", alt: "Pantalla de Propuestas con el catálogo de piezas", pasos: [
        { t: "A la izquierda están las piezas: los servicios que se pueden ofrecer.", d: "Están agrupadas por sección. Tocá una sección para abrirla." },
        { t: "Si no encontrás una, buscala por lo que hace.", d: "Por ejemplo: stock, WhatsApp, reparto.", marca: "Buscar pieza: stock, WhatsApp, reparto…" },
        { t: "Tocá el + de una pieza para sumarla a la propuesta.", d: "También podés arrastrarla hasta la hoja.", marca: "Agregar Sistema CRM omnicanal a la propuesta" },
        { t: "Elegí el cliente, o escribí su nombre si todavía no está cargado.", marca: "O escribí el nombre" },
        { t: "Poné el título de la propuesta y una línea que la resuma.", marca: "Título de la propuesta" },
      ], consejo: "En la hoja, las piezas se reordenan arrastrándolas y se quitan con la ✕ que aparece al pasar el cursor." },
      { img: "propuestas-armada", alt: "Una propuesta con sus precios y clientes bandera", pasos: [
        { t: "Abajo, cargá la inversión total y la cuota mensual.", d: "Si dejás una vacía, no sale en el PDF.", marca: "Inversión total" },
        { t: "Sumá los clientes bandera: elegilos de la lista o escribilos.", d: "Quedan recordados para la próxima propuesta.", marca: "O escribí el nombre y Enter" },
      ] },
      { img: "propuestas", alt: "Botones de Propuestas", pasos: [
        { t: "Tocá Guardar para poder reabrirla después.", d: "Las guardadas se abren desde «Propuestas guardadas».", marca: "Guardar" },
        { t: "Tocá Descargar PDF y elegí «Guardar como PDF».", d: "El PDF sale igual a la hoja que ves en pantalla.", marca: "Descargar PDF" },
      ], consejo: "Si falta un servicio en el catálogo, cargalo con «Nueva pieza»: queda disponible para todas las propuestas." },
    ],
  },

  {
    id: "gestion-clientes", grupo: "Clientes y ventas", ruta: "/gestion-clientes", titulo: "Atender a un cliente desde Gestión",
    resumen: "Buscar al cliente y ver sus facturas, sus servicios y su historial en una sola pantalla.",
    bloques: [
      { img: "gestion-clientes", alt: "Buscador de Gestión del Cliente", pasos: [
        { t: "Escribí el nombre, el RUC, el teléfono o el correo del cliente.", d: "Un solo campo busca en todos esos datos.", marca: "Nombre, RUC, teléfono, correo, documento, código…" },
        { t: "Tocá al cliente en la lista que aparece." },
      ] },
      { img: "gestion-cliente", alt: "Un cliente abierto en Gestión del Cliente", pasos: [
        { t: "Arriba están sus datos: RUC, contacto, teléfono, tipo de cliente y si está activo." },
        { t: "Tipificación registra por qué se comunicó y qué se le respondió.", d: "Si es un problema o un pedido de cambio, desde ahí se carga el ticket de Soporte.", marca: "Tipificación" },
        { t: "Contactos muestra las personas de esa empresa.", marca: "Contactos" },
        { t: "Facturación muestra sus facturas, y Facturar venta emite una nueva.", marca: "Facturación" },
        { t: "Servicios asociados, Cambio de plan y Cambio fecha venc. son para su suscripción.", marca: "Servicios asociados" },
        { t: "Historial cliente muestra todo lo que se gestionó con él.", marca: "Historial cliente" },
        { t: "Proyectos abre los trabajos que tiene con nosotros.", marca: "Proyectos" },
      ] },
      { img: "gestion-cliente", alt: "Facturas del cliente en Gestión", pasos: [
        { t: "Abajo están sus facturas: cuántas tiene, cuánto debe y cuáles están vencidas.", d: "En rojo, las vencidas con sus días de mora." },
        { t: "Con Filtros facturas elegís qué facturas ver.", marca: "Filtros facturas" },
        { t: "Para atender a otro cliente, tocá Cambiar.", marca: "Cambiar" },
      ], ojo: "Cobrar, Anular, Cambio de plan y Cambio de fecha modifican la cuenta del cliente de verdad. Usalos solo cuando corresponde." },
    ],
  },
  {
    id: "cliente-contratos", grupo: "Clientes y ventas", ruta: "/gestion-clientes", titulo: "Guardar y descargar los contratos de un cliente",
    resumen: "Subir los contratos firmados a la ficha del cliente y bajarlos cuando hagan falta.",
    bloques: [
      { img: "cliente-contratos-boton", alt: "Ficha del cliente en Gestión de clientes", pasos: [
        { t: "Buscá al cliente en Gestión de clientes." },
        { t: "En la fila de botones de su ficha, tocá Contratos.", marca: "Contratos" },
      ] },
      { img: "cliente-contratos", alt: "Contratos del cliente", pasos: [
        { t: "Tocá Elegir archivo y buscá el contrato.", d: "Puede ser PDF, Word o una foto, de hasta 20 MB.", marca: "Elegir archivo" },
        { t: "Ponele un nombre que se entienda.", d: "Por ejemplo: Contrato de servicio 2026." },
        { t: "Tocá Subir contrato." },
        { t: "Abajo queda la lista de contratos, con quién subió cada uno y cuándo." },
        { t: "Tocá Descargar para bajar el archivo." },
      ], consejo: "Se pueden guardar varios contratos por cliente: el original, las renovaciones y los anexos." },
    ],
  },
  // ── Atención al cliente ───────────────────────────────────────────────────────────────
  {
    id: "chat-responder", grupo: "Atención al cliente", ruta: "/dashboard/conversaciones", titulo: "Responder los chats",
    resumen: "Encontrar un chat, abrirlo y contestarle al cliente.",
    bloques: [
      { img: "conversaciones", alt: "Bandeja de conversaciones", pasos: [
        { t: "A la izquierda están los chats. Tocá uno para abrirlo." },
        { t: "Con «Sin responder» ves solo los que esperan una respuesta.", d: "«No leídos» muestra los que tienen mensajes nuevos.", marca: "Sin responder" },
        { t: "Para encontrar a alguien, buscalo por nombre o por número.", marca: "Buscar por nombre o número" },
      ] },
      { img: "chat", alt: "Una conversación abierta", pasos: [
        { t: "Escribí abajo y apretá Enter, o tocá Enviar.", d: "Con Shift + Enter bajás de renglón sin enviar.", marca: "Escribí un mensaje… (Enter envía · Shift+Enter salto de línea)" },
      ], consejo: "Al lado del cuadro de texto están el clip para adjuntar fotos y archivos, el micrófono para un audio, los emojis y el rayo de las respuestas rápidas." },
      { ojo: "En los canales oficiales de WhatsApp, si pasaron más de 24 horas desde el último mensaje del cliente solo se puede mandar una plantilla. Arriba del chat ves cuánto queda de esa ventana." },
    ],
  },
  {
    id: "chat-transferir", grupo: "Atención al cliente", ruta: "/dashboard/conversaciones", titulo: "Pasarle un chat a otra persona",
    resumen: "Transferir la conversación a una cola o a un agente.",
    bloques: [
      { img: "chat", alt: "Una conversación abierta", pasos: [
        { t: "Con el chat abierto, tocá Transferir.", marca: "Transferir" },
      ] },
      { img: "chat-transferir", alt: "Ventana para transferir la conversación", pasos: [
        { t: "Para pasarlo a una cola, elegila arriba y tocá Transferir.", marca: "COLAS" },
        { t: "Para pasarlo a una persona, buscala en Agentes y tocá Transferir al lado de su nombre.", marca: "AGENTES" },
      ], consejo: "Debajo de cada agente ves si está disponible o en pausa y cuántos chats tiene abiertos." },
    ],
  },
  {
    id: "chat-finalizar", grupo: "Atención al cliente", ruta: "/dashboard/conversaciones", titulo: "Finalizar una conversación",
    resumen: "Cerrar el chat dejando anotado cómo terminó.",
    bloques: [
      { img: "chat", alt: "Una conversación abierta", pasos: [
        { t: "Con el chat abierto, tocá Finalizar.", marca: "Finalizar" },
      ] },
      { img: "chat-finalizar", alt: "Ventana para finalizar la conversación", pasos: [
        { t: "Elegí el estado y el subestado.", d: "Es el resultado de la conversación: queda en el historial.", marca: "ESTADO" },
        { t: "Escribí un comentario corto.", d: "Qué se resolvió o qué quedó pendiente.", marca: "COMENTARIO" },
        { t: "Si hay que volver a contactarlo, anotá la próxima acción con su fecha.", d: "Es opcional y queda en Seguimientos." },
        { t: "Tocá Confirmar finalización.", marca: "Confirmar finalización" },
      ], consejo: "Si el cliente vuelve a escribir, el chat se abre de nuevo solo." },
    ],
  },
  {
    id: "chat-ticket", grupo: "Soporte", ruta: "/dashboard/conversaciones", titulo: "Cargar un ticket desde el chat",
    resumen: "Cuando el cliente reporta un problema o pide un cambio.",
    bloques: [
      { img: "chat", alt: "Una conversación abierta", pasos: [
        { t: "Con el chat abierto, tocá Soporte.", marca: "Soporte" },
      ] },
      { img: "chat-soporte", alt: "Ventana para tipificar desde el chat", pasos: [
        { t: "Revisá que el cliente y el proyecto sean los correctos.", marca: "CLIENTE *" },
        { t: "Elegí el estado: qué tipo de pedido es.", d: "Según lo que elijas, te pide el subestado.", marca: "ESTADO *" },
        { t: "Contá qué pasa, desde cuándo y qué mensaje aparece.", d: "Cuanto más claro, más rápido se resuelve.", marca: "DESCRIPCIÓN *" },
        { t: "Tocá Guardar tipificación.", marca: "Guardar tipificación" },
      ], consejo: "El ticket se asigna solo. Si necesitás que lo tome alguien en particular, elegilo en «Asignar a» antes de guardar." },
    ],
  },

  {
    id: "finalizadas", grupo: "Atención al cliente", ruta: "/dashboard/conversaciones-finalizadas", titulo: "Revisar las conversaciones finalizadas",
    resumen: "Cómo terminó cada chat, quién lo cerró y qué quedó pendiente.",
    bloques: [
      { img: "finalizadas", alt: "Conversaciones finalizadas con sus filtros", pasos: [
        { t: "Cada renglón es una conversación cerrada.", d: "Con la fecha, el contacto, el canal, la cola, quién la atendió y quién la cerró." },
        { t: "Más a la derecha están el estado y el subestado con que se cerró, la próxima acción y el comentario.", d: "Es lo que el asesor cargó al finalizar." },
        { t: "Elegí el período con Desde y Hasta.", marca: "Desde" },
        { t: "Filtrá por cola o por agente.", marca: "Cola" },
        { t: "Filtrá por estado y subestado para ver, por ejemplo, solo las ventas o solo los reclamos.", marca: "Estado" },
        { t: "El semáforo marca hace cuánto fue el último mensaje del asesor.", d: "Sirve para encontrar a quién hay que volver a escribirle." },
        { t: "Tocá Aplicar filtros.", marca: "Aplicar filtros" },
      ] },
      { img: "finalizadas", alt: "Botón para descargar las finalizadas", pasos: [
        { t: "Para trabajar la lista en Excel, tocá Descargar Excel (CSV).", d: "Baja lo que está filtrado en ese momento.", marca: "Descargar Excel (CSV)" },
      ], consejo: "Si el cliente vuelve a escribir, la conversación se abre sola de nuevo en Conversaciones: no hace falta buscarla acá." },
    ],
  },
  {
    id: "historial-omnicanal", grupo: "Atención al cliente", ruta: "/dashboard/historial-omnicanal", titulo: "Releer conversaciones cerradas",
    resumen: "Encontrar un chat que ya se finalizó y volver a leerlo.",
    bloques: [
      { img: "historial-omnicanal", alt: "Historial omnicanal con la lista de chats cerrados", pasos: [
        { t: "Acá están los chats que ya se finalizaron.", d: "Los abiertos siguen en Conversaciones; esta pantalla es solo para los cerrados." },
        { t: "Buscá por nombre o por número.", d: "Alcanza con una parte del nombre o los últimos dígitos.", marca: "Buscar por nombre o número" },
        { t: "Elegí el canal si atienden por más de uno.", marca: "Todos los canales" },
        { t: "Elegí la cola.", marca: "Todas las colas" },
        { t: "Filtrá por asignación para ver, por ejemplo, los que quedaron sin asignar.", marca: "Asignación: todas" },
      ] },
      { img: "historial-omnicanal", alt: "Pestañas de la lista de chats", pasos: [
        { t: "Las pestañas achican la lista.", d: "Todos, Sin responder y No leídos.", marca: "Sin responder" },
        { t: "Tocá un chat de la lista para leerlo completo a la derecha." },
        { t: "Para volver a los chats abiertos, tocá Inbox.", marca: "Inbox" },
      ], consejo: "Si necesitás saber cómo se cerró cada chat (estado, subestado, comentario) o bajar la lista a Excel, usá Finalizadas." },
    ],
  },
  {
    id: "monitoreo", grupo: "Atención al cliente", ruta: "/dashboard/monitoreo", titulo: "Controlar la atención en vivo",
    resumen: "Chats sin asignar, sin primera respuesta y carga de cada agente.",
    bloques: [
      { img: "monitoreo", alt: "Pantalla de Monitoreo", pasos: [
        { t: "Arriba está el resumen del momento.", d: "Leads de hoy, colas activas, agentes asignados, chats sin asignar, pendientes de primera respuesta, chats pendientes y canales activos.", marca: "Resumen general" },
        { t: "Chats sin asignar muestra las conversaciones que nadie tomó.", d: "Con cuánto llevan esperando, el canal, la cola y por qué no se asignaron.", marca: "Chats sin asignar (recientes)" },
        { t: "En cada renglón, el ojo abre el chat en el inbox." },
        { t: "Las flechas lo transfieren a una cola o a un agente." },
        { t: "Actualizar vuelve a traer la lista.", marca: "Actualizar" },
      ], ojo: "Un chat queda sin asignar cuando la cola es manual, no hay agentes en estado Disponible o está esperando en la cola. Si la lista crece, revisá quién está disponible." },
      { img: "monitoreo-2", alt: "Lista de chats en espera en Monitoreo", pasos: [
        { t: "Más abajo siguen los chats que esperan en cola y los que todavía no tuvieron una respuesta de una persona." },
      ] },
      { img: "monitoreo", alt: "Botones de Monitoreo", pasos: [
        { t: "Ir al inbox abre Conversaciones.", marca: "Ir al inbox" },
        { t: "Colas y enrutamiento abre la configuración de quién atiende cada cola.", marca: "Colas y enrutamiento" },
      ] },
    ],
  },
  {
    id: "campanas", grupo: "Atención al cliente", ruta: "/dashboard/campanas", titulo: "Mandar una campaña de WhatsApp",
    resumen: "Envíos masivos con plantillas aprobadas, y cómo ver el resultado.",
    bloques: [
      { img: "campanas", alt: "Lista de campañas de WhatsApp", pasos: [
        { t: "Arriba ves el total de campañas, los mensajes enviados y cuántos respondieron." },
        { t: "Cada renglón es una campaña con su plantilla y su estado.", d: "Borrador todavía no salió; Completada ya se envió.", marca: "Estado" },
        { t: "Las columnas muestran a cuántos iba, cuántos se enviaron, cuántos fallaron y cuántos respondieron.", marca: "Fallidos" },
        { t: "Para armar una, tocá Nueva campaña.", marca: "Nueva campaña" },
      ] },
      { img: "campana-nueva", alt: "Ventana para crear una campaña", pasos: [
        { t: "Poné un nombre que la identifique.", d: "Por ejemplo: Promo marzo.", marca: "Nombre de la campaña" },
        { t: "Elegí el canal de WhatsApp desde el que sale.", marca: "Canal WhatsApp" },
        { t: "Elegí la cola que va a recibir las respuestas.", d: "Es opcional: si no elegís, se usan las reglas del canal.", marca: "Cola de respuesta" },
        { t: "Elegí la plantilla.", d: "Solo se pueden usar plantillas aprobadas por WhatsApp. Si no aparece la tuya, tocá «Sincronizar plantillas aprobadas».", marca: "Plantilla" },
        { t: "Tocá Crear borrador y continuar.", d: "En el paso siguiente se cargan los destinatarios y se confirma el envío.", marca: "Crear borrador y continuar" },
      ], ojo: "Una campaña les escribe a clientes reales y no se puede deshacer. Revisá la plantilla y la lista de destinatarios antes de confirmar el envío." },
    ],
  },
  // ── Soporte ───────────────────────────────────────────────────────────────────────────
  {
    id: "tickets", grupo: "Soporte", ruta: "/dashboard/soporte/tickets", titulo: "Seguir los tickets",
    resumen: "Ver en qué está cada ticket y encontrar los tuyos.",
    bloques: [
      { img: "tickets", alt: "Listado de tickets de soporte", pasos: [
        { t: "Arriba están los tickets separados por estado.", d: "Pendientes, En proceso, Falta información, Resueltos, Revisión cliente y Cerrados." },
        { t: "Con «Mis tickets» ves solo los que tenés asignados.", d: "«Cargados por mí» muestra los que cargaste vos.", marca: "Mis tickets" },
        { t: "Tocá un ticket para abrirlo.", d: "Adentro están la descripción, los comentarios, los archivos y el historial, y ahí se cambia el estado." },
        { t: "Para cargar uno a mano, tocá Cargar ticket.", marca: "Cargar ticket" },
      ], ojo: "Un ticket en Revisión cliente se cierra solo a las 24 horas. Si el cliente dice que sigue mal, hay que reabrirlo." },
    ],
  },

  {
    id: "soporte-dashboard", grupo: "Soporte", ruta: "/dashboard/soporte", titulo: "Ver cómo viene Soporte",
    resumen: "Cuántos tickets hay en cada estado y de qué tipo son.",
    bloques: [
      { img: "soporte-dashboard", alt: "Dashboard de Soporte", pasos: [
        { t: "Arriba elegís el período con Desde y Hasta.", marca: "Desde" },
        { t: "Las tarjetas cuentan los tickets de ese período por estado.", d: "Total, pendientes, en proceso, falta información, en revisión, resueltos, cerrados y con SLA vencido.", marca: "Total de tickets" },
        { t: "Tocá una tarjeta para abrir esos tickets." },
        { t: "Los cuatro accesos llevan a cargar un ticket, a los tuyos, a todos y a los reportes.", marca: "Mis tickets" },
        { t: "Abajo, los gráficos muestran los tickets por estado y por tipo de solicitud.", marca: "Tickets por estado" },
      ], consejo: "«SLA vencidos» son los tickets que pasaron el tiempo comprometido para su clasificación. Son los primeros para mirar." },
    ],
  },
  {
    id: "ticket-filtrar", grupo: "Soporte", ruta: "/dashboard/soporte/tickets", titulo: "Encontrar un ticket",
    resumen: "Buscar y filtrar por cliente, estado, tipo, responsable o fecha.",
    bloques: [
      { img: "tickets-filtros", alt: "Listado de tickets con los filtros abiertos", pasos: [
        { t: "Las pestañas de arriba separan los tickets por estado, con la cantidad de cada uno." },
        { t: "Tocá la lupa para buscar por número, motivo o cliente.", marca: "Buscar tickets" },
        { t: "Con Hoy y Ayer ves los de ese día.", marca: "Hoy" },
        { t: "Tocá Filtros para abrir los demás.", marca: "Filtros" },
        { t: "Elegí el cliente, el estado, el tipo o el responsable.", marca: "Todos los clientes" },
        { t: "Con Columnas elegís qué datos se muestran en la tabla.", marca: "Columnas" },
      ], consejo: "«Mis tickets» muestra los que tenés asignados y «Cargados por mí» los que cargaste vos: son la forma más rápida de ver lo tuyo." },
    ],
  },
  {
    id: "ticket-detalle", grupo: "Soporte", ruta: "/dashboard/soporte/tickets", titulo: "Trabajar un ticket",
    resumen: "Leerlo, tomarlo, cambiarle el estado y ver los accesos del proyecto.",
    bloques: [
      { img: "ticket-detalle", alt: "Un ticket abierto", texto: "En el listado de Tickets, tocá un ticket para abrirlo.", pasos: [
        { t: "Arriba están el número y el motivo del ticket." },
        { t: "La franja de datos muestra el proyecto, el cliente, el tipo, la clasificación, el responsable y el SLA.", d: "El SLA es el tiempo comprometido para resolverlo, en horas laborales.", marca: "SLA" },
        { t: "Tocá Tomar para asignártelo.", marca: "Tomar" },
        { t: "Cambiá el estado a medida que avanza.", d: "En proceso, Falta información, Listo para revisión, Resuelto…", marca: "Estado del ticket" },
        { t: "En A cargo elegís el área o la persona que tiene la próxima acción.", marca: "A cargo" },
      ] },
      { img: "ticket-detalle", alt: "Pestañas del ticket", pasos: [
        { t: "Descripción tiene lo que reportó el cliente.", marca: "Descripción" },
        { t: "Archivos tiene las capturas y documentos adjuntos." },
        { t: "Historial muestra cada cambio de estado y quién lo hizo.", marca: "Historial" },
        { t: "Relaciones muestra otros tickets vinculados a este.", marca: "Relaciones" },
        { t: "Con Editar corregís el motivo, el tipo o la clasificación.", marca: "Editar" },
      ] },
      { img: "ticket-detalle-2", alt: "Datos y accesos del proyecto dentro del ticket", pasos: [
        { t: "A la derecha están las fechas: creado, actualizado y entrega estimada." },
        { t: "Debajo están los accesos del proyecto: link, usuario, repositorio y contraseña.", d: "Son los mismos que se cargan en la pestaña Credenciales del proyecto. Se copian con el ícono de la derecha." },
      ], ojo: "Un ticket en Revisión cliente se cierra solo a las 24 horas. Si el cliente avisa que sigue mal, reabrilo en vez de cargar otro." },
    ],
  },
  {
    id: "neurita", grupo: "Soporte", ruta: "/dashboard/soporte/neurita", titulo: "Ver qué hizo Neurita",
    resumen: "Cuántos tickets resolvió el agente de IA, cuánto tardó y cuánto costó.",
    bloques: [
      { img: "neurita", alt: "Panel de Neurita", pasos: [
        { t: "Elegí el período: Hoy, 7 días, 30 días o Este mes.", marca: "7 días" },
        { t: "Las primeras tarjetas son el gasto: hoy, este mes y el total histórico." },
        { t: "Resueltos cuenta los tickets que resolvió, y debajo cuántos tiene abiertos ahora.", marca: "Resueltos" },
        { t: "Costo por ticket es el gasto dividido por los resueltos.", marca: "Costo por ticket" },
        { t: "«Le volvieron» es el porcentaje de tickets que hubo que reabrir.", d: "Cuanto más bajo, mejor resuelve a la primera.", marca: "Le volvieron" },
        { t: "Abajo, el gráfico muestra el gasto día por día." },
        { t: "Descargar PDF baja el informe.", marca: "Descargar PDF" },
      ] },
    ],
  },
  {
    id: "soporte-config", grupo: "Soporte", ruta: "/dashboard/soporte/configuracion", titulo: "Configurar Soporte",
    resumen: "Estados, tipos de solicitud, prioridades, tiempos de respuesta y equipos.",
    bloques: [
      { img: "soporte-config", alt: "Configuración de Soporte, pestaña Estados", pasos: [
        { t: "Cada pestaña es un catálogo del módulo.", d: "Estados, Tipos de solicitud, Prioridades, SLA, Equipos y Notificaciones.", marca: "Tipos de solicitud" },
        { t: "En Estados, cada renglón es un estado del ticket, con su color y su orden." },
        { t: "«Área de la próxima acción» dice a quién le toca cuando el ticket está en ese estado.", marca: "Área de la próxima acción" },
        { t: "«Detiene SLA» pausa el reloj mientras el ticket está en ese estado.", d: "Por ejemplo, mientras se espera una respuesta del cliente.", marca: "Detiene SLA" },
      ], ojo: "Los cambios se guardan solos al salir de cada campo, y afectan a todos los tickets. Es una pantalla para administradores." },
      { img: "soporte-config-sla", alt: "Configuración de Soporte, pestaña SLA", pasos: [
        { t: "En SLA se define cuántas horas laborales hay para resolver cada clasificación.", d: "Por ejemplo: un error urgente, 2 horas; un cambio funcional, 48.", marca: "SLA (horas)" },
        { t: "Cada clasificación tiene además una prioridad sugerida." },
        { t: "Para sumar una, elegí el tipo, escribí el nombre y las horas, y tocá Nueva clasificación.", marca: "Nueva clasificación" },
      ] },
    ],
  },
  // ── Proyectos ─────────────────────────────────────────────────────────────────────────
  {
    id: "proyecto-nuevo", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Crear un proyecto",
    resumen: "Dar de alta el trabajo de un cliente para que entre a producción.",
    bloques: [
      { img: "proyectos", alt: "Tablero de proyectos", pasos: [
        { t: "Tocá Nuevo proyecto.", marca: "Nuevo proyecto" },
      ] },
      { img: "proyecto-nuevo", alt: "Formulario para crear un proyecto", pasos: [
        { t: "Poné el título del proyecto.", marca: "TÍTULO" },
        { t: "Elegí el tipo de proyecto.", d: "Según el tipo, cambian los datos que pide más abajo.", marca: "Tipo de proyecto" },
        { t: "Elegí el responsable comercial.", marca: "Responsable comercial" },
        { t: "Si es un proyecto web, indicá si la página va a contar con Panel Administrador.", d: "Es obligatorio: sin elegir Sí o No no deja crear el proyecto." },
        { t: "Completá los datos y escribí en Comentarios qué necesita el cliente.", d: "Ese texto queda como primer comentario del proyecto. También podés adjuntar archivos." },
        { t: "Tocá Crear proyecto, al final del formulario." },
      ], consejo: "Si la reunión con el cliente quedó grabada en Fireflies, no hace falta escribir el comentario a mano: seguí con los pasos que vienen." },
      // ── Traer la reunión de Fireflies a Comentarios (solo quien tiene un canal asignado) ──
      { img: "fireflies-mover", alt: "Lista de reuniones en Fireflies, con el menú de una reunión abierto",
        texto: "Traer una reunión grabada a Comentarios. Primero, en Fireflies: la reunión tiene que estar en tu canal.", pasos: [
        { t: "En Fireflies (app.fireflies.ai), entrá a Meetings y pasá el mouse sobre tu reunión: aparece el botón de los tres puntos.", d: "Esto se hace una sola vez por reunión, cuando termina.", marca: "···" },
        { t: "Tocá los tres puntos y elegí Move to channel.", marca: "Move to channel" },
      ] },
      { img: "fireflies-canal", alt: "Ventana de Fireflies para elegir el canal de la reunión", pasos: [
        { t: "Elegí el canal que lleva tu nombre.", d: "En el ejemplo, Patricio. La reunión queda en el canal al instante, con la etiqueta # y el nombre del canal.", marca: "Patricio" },
      ], ojo: "En el ERP solo ves las reuniones de tu canal. Si no la movés, no aparece." },
      { img: "proyecto-reunion-boton", alt: "Formulario de proyecto nuevo, con el botón Traer de una reunión sobre Comentarios", pasos: [
        { t: "De vuelta en el ERP, en el formulario del proyecto, tocá Traer de una reunión.", d: "Está arriba a la derecha del campo Comentarios. Si no lo ves, todavía no tenés un canal asignado.", marca: "Traer de una reunión" },
      ] },
      { img: "proyecto-reunion-elegir", alt: "Ventana para elegir la reunión, con el resumen a la derecha", pasos: [
        { t: "Tocá la reunión en la lista.", d: "Están de la más nueva a la más vieja. A la derecha se ve el resumen y los pendientes.", marca: "entrenador pato" },
        { t: "Si hay muchas, usá el buscador.", d: "Podés escribir el título, el cliente o un tema que se haya hablado.", marca: "Buscar" },
        { t: "Dejá marcado Puntos clave para pasar el resumen y los pendientes.", d: "Es lo más usado.", marca: "Puntos clave" },
      ] },
      { img: "proyecto-reunion-completa", alt: "La misma ventana con Reunión completa elegida y la transcripción a la derecha", pasos: [
        { t: "Si necesitás todo lo conversado, elegí Reunión completa.", d: "Suma la transcripción: quién dijo qué y en qué minuto.", marca: "Reunión completa" },
        { t: "La transcripción no se pega en el comentario: va como archivo adjunto.", marca: "Transcripción completa" },
      ] },
      { img: "proyecto-reunion-elegir", alt: "Ventana para elegir la reunión", pasos: [
        { t: "Tocá Usar en Comentarios.", marca: "Usar en Comentarios" },
      ] },
      { img: "proyecto-reunion-comentario", alt: "Formulario con el texto de la reunión ya cargado en Comentarios", pasos: [
        { t: "El texto de la reunión queda en Comentarios, y lo podés editar.", d: "Si ya habías escrito algo, no se borra: la reunión se agrega debajo.", marca: "COMENTARIOS" },
        { t: "Debajo dice de qué reunión salió. Con Quitar lo sacás.", marca: "Quitar" },
        { t: "Si elegiste Reunión completa, la transcripción aparece en Archivos.", marca: "Reunión - entrenador pato" },
        { t: "Completá lo que falte y tocá Crear proyecto." },
      ], consejo: "Si el cliente llamó por teléfono o vino al local, escribí el comentario a mano como siempre: el botón es solo un atajo." },
    ],
  },
  {
    id: "proyecto-mover", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Mover un proyecto de etapa",
    resumen: "Avanzar un proyecto, verlo en lista y dejar comentarios.",
    bloques: [
      { img: "proyectos", alt: "Tablero de proyectos", pasos: [
        { t: "Cada columna es un estado. Arrastrá la tarjeta a otra columna para moverla.", d: "También podés usar «Mover a» en la misma tarjeta.", marca: "Kanban" },
        { t: "Con Lista los ves en una tabla.", marca: "Lista" },
        { t: "Con Ordenar los acomodás del más nuevo al más viejo, o al revés.", marca: "Ordenar" },
        { t: "Tocá una tarjeta para abrirla.", d: "Adentro están los datos, los comentarios y los archivos." },
      ], consejo: "En los comentarios podés avisarle a alguien escribiendo @ y su nombre, y arrastrar archivos al cuadro de texto." },
    ],
  },

  {
    id: "proyecto-buscar", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Encontrar un proyecto",
    resumen: "Buscar, filtrar por estado, tipo o responsable, y ver solo los tuyos.",
    bloques: [
      { img: "proyectos-lista", alt: "Proyectos en vista de lista, con los filtros arriba", pasos: [
        { t: "Escribí el cliente, el tipo, el estado o el responsable en el buscador.", d: "Busca mientras escribís, no hace falta apretar Enter.", marca: "Buscar cliente, tipo, estado o responsable…" },
        { t: "Con «Mías» ves solo los proyectos donde sos responsable.", d: "«Todas» vuelve a mostrar los de todo el equipo.", marca: "Mías" },
        { t: "«En proceso» esconde los entregados, pausados y cancelados.", d: "Sirve para ver solo lo que está en trabajo ahora.", marca: "En proceso" },
        { t: "Filtrá por estado.", marca: "Todos los estados" },
        { t: "Filtrá por tipo de proyecto.", d: "Web, SaaS / ERP, o los dos juntos.", marca: "Todos los tipos" },
        { t: "Filtrá por responsable comercial o por técnico.", marca: "Resp. comercial" },
        { t: "Para ver los entregados en un período, poné las fechas en Desde y Hasta.", marca: "Desde" },
      ], consejo: "Los filtros se suman: podés combinar estado, tipo y responsable. Para sacarlos, volvé a elegir «Todos»." },
      { img: "proyectos-lista", alt: "Vista de lista de proyectos", pasos: [
        { t: "En Lista, cada renglón es un proyecto con su tipo, prioridad, estado y responsables.", marca: "Lista" },
        { t: "La última columna muestra la última actividad y cuánto lleva en el área.", d: "Si un proyecto lleva muchos días sin moverse, se nota acá." },
        { t: "Tocá el nombre del proyecto para abrir su ficha." },
      ], ojo: "El desplegable de Estado de cada renglón cambia el estado del proyecto en el momento: no lo toques para «mirar»." },
    ],
  },
  {
    id: "proyecto-ficha", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Leer la ficha de un proyecto",
    resumen: "Qué muestra cada pestaña y cómo cambiar el tipo, el estado y la sub-etapa.",
    bloques: [
      { img: "proyecto-ficha", alt: "Ficha de un proyecto, pestaña Resumen", texto: "Abrí un proyecto tocando su tarjeta en el tablero, o su nombre en la lista.", pasos: [
        { t: "Arriba están el nombre, el tipo de proyecto y el avance." },
        { t: "Con el primer desplegable cambiás el tipo de proyecto.", marca: "Proyecto Web" },
        { t: "Con el segundo cambiás el estado.", d: "Es lo mismo que mover la tarjeta de columna en el tablero.", marca: "Revisión Cliente" },
        { t: "Con el tercero marcás la sub-etapa dentro de ese estado.", d: "Por ejemplo, dentro de desarrollo: Esqueleto finalizado, QA, Finalizado.", marca: "Sin sub-etapa" },
      ] },
      { img: "proyecto-ficha", alt: "Pestaña Resumen de la ficha", pasos: [
        { t: "Resumen muestra el cliente, su contacto y su WhatsApp.", d: "Con el ícono de copiar al lado de cada dato lo llevás al portapapeles.", marca: "WhatsApp" },
        { t: "Más abajo, quién lo vendió, qué técnico lo tiene y la fecha prometida.", marca: "Asesor comercial" },
        { t: "SLA acumulado dice cuánto tiempo lleva el proyecto de cada lado.", d: "Tiempo interno es nuestro; Espera cliente es lo que tardó el cliente; Pausado no cuenta para nadie.", marca: "SLA acumulado" },
      ] },
      { img: "proyecto-historial", alt: "Pestaña Historial de la ficha", pasos: [
        { t: "Historial muestra cada cambio de estado, con día, hora y quién lo hizo.", d: "También las reasignaciones de técnico." },
        { t: "En cada movimiento ves cuánto tiempo estuvo en el estado anterior." },
        { t: "Con este botón das vuelta el orden: lo más nuevo arriba o lo más viejo arriba.", marca: "Más recientes primero" },
      ], consejo: "Las otras pestañas tienen su propia guía: Datos, QA, Comentarios, Credenciales y Acceso." },
      { ojo: "El botón Eliminar borra el proyecto. Si el trabajo se cayó, lo correcto es pasarlo a Cancelado, no eliminarlo." },
    ],
  },
  {
    id: "proyecto-datos", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Cambiar los datos de un proyecto",
    resumen: "Cliente, factura de la venta, asesor, técnico y prioridad.",
    bloques: [
      { img: "proyecto-ficha", alt: "Ficha de un proyecto", pasos: [
        { t: "Con la ficha abierta, tocá Datos.", marca: "Datos" },
      ] },
      { img: "proyecto-datos", alt: "Pestaña Datos de la ficha", pasos: [
        { t: "Arriba está el cliente asignado.", d: "Si el proyecto se creó sin cliente, buscalo acá por nombre o empresa.", marca: "Cliente asignado" },
        { t: "Elegí la factura de la venta, si ya está emitida.", d: "Así se ve desde el proyecto si el cliente debe. Es opcional.", marca: "Factura de la venta (opcional)" },
        { t: "Más abajo cambiás el asesor comercial y el técnico responsable.", marca: "Asesor comercial" },
        { t: "Seguí bajando para la prioridad, la fecha prometida y los datos propios del tipo de proyecto.", d: "Marca, dominio, tipo de web y lo que pida ese tipo." },
        { t: "Tocá Guardar datos.", d: "El botón se activa recién cuando cambiaste algo.", marca: "Guardar datos" },
      ], ojo: "Al cambiar el técnico, el proyecto pasa a la lista de tareas de la otra persona y queda anotado en el Historial." },
    ],
  },
  {
    id: "proyecto-comentarios", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Comentar en un proyecto",
    resumen: "Dejar un aviso para comercial o para desarrollo, mencionar a alguien y adjuntar archivos.",
    bloques: [
      { img: "proyecto-ficha", alt: "Ficha de un proyecto", pasos: [
        { t: "Con la ficha abierta, tocá Comentarios.", marca: "Comentarios" },
      ] },
      { img: "proyecto-comentarios", alt: "Pestaña Comentarios de la ficha", pasos: [
        { t: "Elegí el canal: Comercial o Desarrollo.", d: "Son dos conversaciones separadas dentro del mismo proyecto. Cada una muestra solo sus comentarios.", marca: "Comercial" },
        { t: "Escribí el comentario.", d: "Con @ y el nombre le avisás a esa persona: le llega a la campanita.", marca: "Comentario para el PM · @ para mencionar" },
        { t: "Para sumar una foto o un documento, tocá Archivo.", d: "También podés arrastrarlo al cuadro de texto.", marca: "Archivo" },
        { t: "Tocá Publicar.", marca: "Publicar" },
      ] },
      { img: "proyecto-comentarios", alt: "Comentarios publicados", pasos: [
        { t: "Cada comentario queda con quién lo escribió, el día y la hora." },
        { t: "Con la flecha de la derecha lo reenviás al otro canal.", d: "Por ejemplo, para que desarrollo vea algo que el cliente le dijo a comercial.", marca: "Reenviar comentario al otro canal" },
      ], consejo: "Todo lo que se acuerda con el cliente va acá: así el que toma el proyecto después no tiene que preguntar." },
    ],
  },
  {
    id: "proyecto-qa", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Cargar observaciones de QA",
    resumen: "Anotar lo que hay que corregir antes de entregar y seguirlo hasta que esté resuelto.",
    bloques: [
      { img: "proyecto-ficha", alt: "Ficha de un proyecto", pasos: [
        { t: "Con la ficha abierta, tocá QA.", marca: "QA" },
      ] },
      { img: "proyecto-qa", alt: "Pestaña QA de la ficha con una observación", pasos: [
        { t: "Tocá Nueva observación para anotar algo a corregir.", d: "Cada una lleva un título, una sección, una severidad y, si hace falta, capturas.", marca: "Nueva observación" },
        { t: "Las observaciones se numeran solas: QA-001, QA-002…", d: "Al lado ves la severidad y si está pendiente, en curso o resuelta." },
        { t: "Arriba ves cuántas quedan pendientes, en curso y resueltas." },
        { t: "Con Filtros ves solo las de un estado o una severidad.", marca: "Filtros" },
        { t: "Podés verlas agrupadas por sección, por revisión o en una lista corrida.", marca: "Revisiones" },
      ] },
      { img: "proyecto-qa", alt: "Botones de la pestaña QA", pasos: [
        { t: "Cuando se corrigió todo y hay que volver a probar, tocá Iniciar nueva revisión.", d: "Las observaciones nuevas quedan en esa revisión, separadas de las anteriores.", marca: "Iniciar nueva revisión" },
        { t: "Copiar arma el listado en texto para pegarlo en un chat.", marca: "Copiar" },
        { t: "Exportar lo baja como archivo.", marca: "Exportar" },
        { t: "Clonar trae las observaciones de otro proyecto parecido.", d: "Sirve como lista de control cuando el sistema es del mismo tipo.", marca: "Clonar" },
      ], consejo: "Si una observación resuelta vuelve a fallar, reabrila en vez de cargar otra: así queda todo el ida y vuelta junto." },
    ],
  },
  {
    id: "proyecto-credenciales", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Guardar los accesos de un proyecto",
    resumen: "Usuarios, contraseñas, links y repositorios, todos en un solo lugar.",
    bloques: [
      { img: "proyecto-ficha", alt: "Ficha de un proyecto", pasos: [
        { t: "Con la ficha abierta, tocá Credenciales.", marca: "Credenciales" },
      ] },
      { img: "proyecto-credenciales", alt: "Pestaña Credenciales con dos grupos cargados", pasos: [
        { t: "Cada tarjeta es un grupo: un acceso con su nombre, link, usuario, repositorio y contraseña.", d: "Por ejemplo: «Admin ERP» o «Repo página web»." },
        { t: "Para cargar uno, tocá Nuevo grupo.", marca: "Nuevo grupo" },
        { t: "Con el ícono de copiar llevás ese dato al portapapeles, sin seleccionarlo.", marca: "Copiar usuario" },
        { t: "La contraseña se muestra tapada. Con el ojo la ves.", marca: "Mostrar contraseña" },
        { t: "«Todo» copia el grupo completo, listo para pegar.", marca: "Todo" },
        { t: "Con el lápiz editás el grupo.", marca: "Editar credencial" },
      ], ojo: "Son accesos reales de los clientes. No los pegues en chats con el cliente ni en grupos: pasalos solo a quien va a trabajar en el proyecto." },
    ],
  },
  {
    id: "proyecto-acceso", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Bloquear el sistema de un cliente",
    resumen: "Cargar el dominio del sistema y suspender el acceso cuando corresponde.",
    bloques: [
      { img: "proyecto-ficha", alt: "Ficha de un proyecto", pasos: [
        { t: "Con la ficha abierta, tocá Acceso.", marca: "Acceso" },
      ] },
      { img: "proyecto-acceso", alt: "Pestaña Acceso de la ficha", pasos: [
        { t: "Arriba ves si el sistema del cliente está activo o bloqueado.", marca: "Sistema activo" },
        { t: "En Dominios del sistema se carga la dirección donde el cliente abre su ERP.", d: "Sin el dominio cargado, el bloqueo no sabe a qué sistema aplicarse.", marca: "Dominios del sistema" },
        { t: "Escribí el dominio y tocá Agregar.", marca: "Agregar" },
        { t: "Bloquear sistema le corta el acceso al cliente.", d: "Al entrar va a ver un aviso de servicio suspendido. Se desbloquea desde el mismo lugar.", marca: "Bloquear sistema" },
      ], ojo: "El bloqueo se aplica al sistema real del cliente y se usa por falta de pago, con autorización. No lo toques para probar." },
    ],
  },
  {
    id: "proyectos-tareas", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Ver en qué está cada técnico",
    resumen: "Los proyectos en curso de cada persona, con el tiempo que llevan.",
    bloques: [
      { img: "proyectos-lista", alt: "Pantalla de Proyectos", pasos: [
        { t: "En Proyectos, tocá Tareas del equipo.", marca: "Tareas del equipo" },
      ] },
      { img: "proyectos-tareas", alt: "Tareas del equipo, con los proyectos de un técnico", pasos: [
        { t: "Hay un bloque por técnico, con cuántos proyectos tiene y cuántos en pausa.", d: "Tocá el bloque para abrirlo o cerrarlo." },
        { t: "Adentro, los proyectos están agrupados por estado.", d: "Cada renglón muestra cuánto tiempo lleva trabajado." },
        { t: "Los colores avisan los que llevan muchos días.", d: "Amarillo desde 14 días; rojo desde 30." },
        { t: "Arriba cambiás entre los que están en curso y los finalizados." },
        { t: "Copiar para WhatsApp arma el resumen en texto.", d: "Sirve para pasarlo al grupo del equipo en la reunión diaria.", marca: "Copiar para WhatsApp" },
      ], ojo: "Los desplegables de cada renglón cambian el estado y el técnico del proyecto de verdad." },
    ],
  },
  {
    id: "proyectos-paginas", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Buscar una página web que hicimos",
    resumen: "El catálogo de todas las páginas, con su cliente, vendedor y link.",
    bloques: [
      { img: "proyectos-lista", alt: "Pantalla de Proyectos", pasos: [
        { t: "En Proyectos, tocá Páginas.", marca: "Páginas" },
      ] },
      { img: "proyectos-paginas", alt: "Catálogo de páginas web", pasos: [
        { t: "Cada renglón es una página: el cliente, quién la vendió, el tipo y el link.", marca: "Acceso al sitio" },
        { t: "Buscá por cliente, rubro, vendedor o dominio.", marca: "Buscar por cliente, rubro, vendedor o dominio…" },
        { t: "Tocá el link para abrir el sitio en otra pestaña." },
        { t: "Volver al tablero te lleva de nuevo a Proyectos.", marca: "Volver al tablero" },
      ], consejo: "Sirve para mostrarle a un posible cliente trabajos de su mismo rubro: filtrá por rubro con el desplegable de la derecha." },
    ],
  },
  {
    id: "proyectos-reportes", grupo: "Proyectos", ruta: "/dashboard/proyectos", titulo: "Ver cuántos proyectos entregó cada técnico",
    resumen: "Entregados por mes y por persona.",
    bloques: [
      { img: "proyectos-lista", alt: "Pantalla de Proyectos", pasos: [
        { t: "En Proyectos, tocá Reportes.", marca: "Reportes" },
      ] },
      { img: "proyectos-reportes", alt: "Reporte de entregados por técnico", pasos: [
        { t: "Elegí el mes con las flechas o con el calendario.", marca: "Mes a consultar" },
        { t: "Hay una tarjeta por técnico, con cuántos proyectos entregó ese mes.", d: "Debajo, cuántos fueron Web y cuántos SaaS / ERP, y el promedio de jornadas." },
        { t: "«Ver detalle» abre la lista de esos proyectos." },
        { t: "Mes actual te devuelve al mes en curso.", marca: "Mes actual" },
      ], ojo: "Cuenta solo la primera vez que el proyecto pasó a Entregado. Si se reabre y se vuelve a entregar, no suma dos veces." },
    ],
  },

  // ── Tableros y producción ─────────────────────────────────────────────────────────────
  {
    id: "tableros", grupo: "Tableros y producción", ruta: "/dashboard/tableros", titulo: "Mirar el tablero ejecutivo",
    resumen: "Cuántos proyectos hay, en qué estado y quién los tiene.",
    bloques: [
      { img: "tableros", alt: "Tablero ejecutivo de proyectos", pasos: [
        { t: "Arriba elegís el período con Desde y Hasta.", d: "Muestra los proyectos en curso y los entregados en esas fechas.", marca: "Desde" },
        { t: "Podés filtrar por tipo, por estado o por técnico.", marca: "Tipo" },
        { t: "Las tres tarjetas cuentan los proyectos por tipo: Web, SaaS / ERP y los dos juntos." },
        { t: "Proyectos por estado muestra cuántos hay en cada estado.", d: "Tocá un estado para ver solo esos en la tabla de abajo.", marca: "Proyectos por estado" },
        { t: "Por programador y Por PM muestran la carga de cada persona.", d: "Entregados, en proceso y pausados.", marca: "Por programador" },
      ] },
      { img: "tableros", alt: "Tablero ejecutivo", pasos: [
        { t: "Abajo está la tabla con los proyectos del período.", d: "Con su cliente, tipo, estado, técnico, asesor, si tiene deuda y cuánto lleva en ese estado." },
        { t: "Tocá el título de una columna para ordenar por ella." },
        { t: "«Definir tiempos» abre dónde se carga cuánto debería durar cada estado.", d: "Con eso el tablero marca los que se pasaron.", marca: "Definir tiempos →" },
      ] },
      { img: "tableros-totales", alt: "Pestaña Totales del tablero", pasos: [
        { t: "Totales cuenta todos los proyectos de siempre, sin filtro de fechas.", d: "No cuenta los archivados ni los cancelados." },
        { t: "Tocá una tarjeta para ver esa lista: todos los ERP o todas las páginas web.", marca: "Todos los ERP" },
        { t: "Buscá por proyecto, cliente, técnico o estado.", marca: "Buscar proyecto, cliente, técnico o estado…" },
      ] },
    ],
  },
  {
    id: "tableros-sla", grupo: "Tableros y producción", ruta: "/dashboard/tableros", titulo: "Controlar los tiempos con el tablero SLA",
    resumen: "Qué proyectos van al día, cuáles están vencidos y quién cumple.",
    bloques: [
      { img: "tableros", alt: "Tableros", pasos: [
        { t: "En Tableros, tocá SLA.", marca: "SLA" },
      ] },
      { img: "tableros-sla", alt: "Dashboard SLA", pasos: [
        { t: "Los números de arriba son el resumen del día.", d: "Proyectos monitoreados, % de cumplimiento, vencidos, en riesgo y entregados. Cada uno se compara con ayer." },
        { t: "El semáforo muestra cuántos van al día y cuántos están vencidos.", marca: "Semáforo SLA" },
        { t: "Al lado, el cumplimiento de cada técnico contra el objetivo.", marca: "Cumplimiento por responsable técnico" },
        { t: "Más abajo están los proyectos críticos y los que vencen pronto, y las alertas de hoy." },
        { t: "Con PDF o Excel lo bajás para compartirlo.", marca: "PDF" },
      ], consejo: "«Vencido» quiere decir que el proyecto lleva en su estado más tiempo del definido. Los tiempos se cargan en el tablero Ejecutivo, con «Definir tiempos»." },
    ],
  },
  {
    id: "produccion", grupo: "Tableros y producción", ruta: "/dashboard/produccion", titulo: "Leer el tablero de Producción",
    resumen: "El ritmo del mes, la carga del equipo y dónde se traban los proyectos.",
    bloques: [
      { img: "produccion", alt: "Tablero de Producción", pasos: [
        { t: "Arriba a la derecha elegís el mes." },
        { t: "La primera fila son los números del mes.", d: "Entregados, proyectos en curso (WIP), cuánto tarda un proyecto de punta a punta (lead time), cuánto tarda la parte técnica (cycle time), cumplimiento de la fecha prometida y estancados.", marca: "WIP activo" },
        { t: "Ritmo del mes compara contra el mes anterior y proyecta cómo cierra este.", marca: "Ritmo del mes" },
        { t: "Salud de producción avisa lo que necesita atención.", d: "Estancados, espera larga del cliente, proyectos sin técnico y fechas prometidas.", marca: "Salud de producción" },
        { t: "Carga del equipo muestra quién tiene más proyectos y si hay alguno sin asignar.", marca: "Carga del equipo" },
        { t: "Cuellos de botella muestra dónde se frenan.", marca: "Cuellos de botella" },
      ] },
      { img: "produccion-detalle", alt: "Parte de abajo del tablero de Producción", pasos: [
        { t: "Los gráficos muestran cuántos proyectos hay en cada estado y en cada etapa de desarrollo." },
        { t: "Al final están las listas: estancados, por vencer, sin técnico y entregados del mes." },
      ], ojo: "Higiene de datos dice qué tan completos están los proyectos. Si faltan fechas prometidas o montos, varios de estos números salen vacíos." },
    ],
  },

  // ── QA Center ─────────────────────────────────────────────────────────────────────────
  {
    id: "qa-center", grupo: "QA Center", ruta: "/dashboard/qa-center", titulo: "Probar un sistema antes de entregarlo",
    resumen: "El tablero de QA: correr las pruebas automáticas y entregar.",
    bloques: [
      { img: "qa-center", alt: "Tablero del QA Center", pasos: [
        { t: "Cada tarjeta es un sistema o una página en prueba.", d: "Dice si es ERP o Web, su repositorio y su dirección." },
        { t: "Las columnas son el estado: En desarrollo, En QA, Ejecutando, Error y Entregado.", marca: "En desarrollo" },
        { t: "Buscá por proyecto, repositorio o dirección.", marca: "Buscar proyecto, repo, URL…" },
        { t: "Para sumar un sistema al tablero, tocá Nuevo proyecto.", marca: "Nuevo proyecto" },
        { t: "Tocá una tarjeta para abrirla." },
      ], ojo: "Las pruebas corren contra el entorno de pruebas del sistema, nunca contra el del cliente en uso." },
      { img: "qa-proyecto", alt: "Un proyecto abierto en el QA Center", pasos: [
        { t: "Ejecutar sandbox lanza las pruebas funcionales.", d: "Un agente recorre el sistema como lo haría una persona y anota lo que falla. Tarda varios minutos.", marca: "Ejecutar pruebas funcionales" },
        { t: "En Credenciales QA se carga el usuario con el que entra el agente.", d: "Tiene que ser un usuario de prueba, no el del cliente.", marca: "Credenciales QA" },
        { t: "Renovar autorización extiende el permiso para correr pruebas.", d: "En la tarjeta ves hasta qué día está autorizado.", marca: "Renovar autorización" },
        { t: "Cuando las pruebas pasan, tocá Entregar al cliente.", d: "La tarjeta pasa a la columna Entregado.", marca: "Entregar al cliente" },
      ], consejo: "«Volver al CRM» abre el proyecto en Proyectos, donde están los comentarios y las observaciones de QA cargadas a mano." },
    ],
  },
  {
    id: "qa-resultados", grupo: "QA Center", ruta: "/dashboard/qa-center", titulo: "Leer los resultados de las pruebas",
    resumen: "Qué pasó en cada corrida y qué falló.",
    bloques: [
      { img: "qa-resultados", alt: "Resultados de las últimas pruebas", texto: "Al pie del tablero del QA Center, tocá Resultados.", pasos: [
        { t: "Cada renglón es una corrida de pruebas.", d: "Verde: aprobada. Rojo: con fallas." },
        { t: "La barra muestra cuántas pruebas pasaron sobre el total.", d: "Por ejemplo: 101/103 aprobadas, 2 fallidas." },
        { t: "Con las pestañas ves solo las aprobadas o solo las que tienen fallas.", marca: "Con fallas" },
        { t: "«Ver detalle» abre la corrida: qué se probó, qué falló y con qué captura." },
      ] },
      { img: "qa-historial", alt: "Historial de corridas por día", pasos: [
        { t: "Historial muestra todas las corridas, agrupadas por día.", d: "Sirve para ver si un sistema mejoró entre una prueba y la siguiente." },
      ] },
      { img: "qa-entregados", alt: "ERPs entregados", pasos: [
        { t: "Entregados lista los sistemas que pasaron QA y ya se le dieron al cliente." },
      ] },
    ],
  },
  // ── Caja y ventas ─────────────────────────────────────────────────────────────────────
  {
    id: "caja-abrir", grupo: "Caja y ventas", ruta: "/caja/turnos", titulo: "Abrir la caja",
    resumen: "Empezar el turno con el cambio inicial. Sin caja abierta no se puede vender.",
    bloques: [
      { img: "caja-turnos", alt: "Pantalla de apertura y cierre de cajas", pasos: [
        { t: "Arriba ves el día en números: cajas abiertas, lo vendido hoy, contado, crédito y cobros de cuentas.", marca: "Vendido hoy" },
        { t: "Abajo hay una tarjeta por cada caja, con su estado y quién tiene el turno." },
        { t: "Para empezar tu turno, tocá Abrir caja.", marca: "Abrir caja" },
      ] },
      { img: "caja-abrir", alt: "Ventana para abrir la caja", pasos: [
        { t: "Escribí con cuánto efectivo arranca el cajón.", d: "Es el cambio. Al cerrar, la cuenta se hace contra este monto.", marca: "Monto inicial en efectivo" },
        { t: "Si arrancás sin cambio, tocá Sin cambio. Los otros botones cargan montos redondos.", marca: "Sin cambio" },
        { t: "Si querés, dejá una observación, por ejemplo «turno mañana».", marca: "Observación (opcional)" },
        { t: "Tocá Abrir caja.", d: "Desde ese momento, todo lo que vendas y cobres queda en esa caja hasta el cierre." },
      ], ojo: "Cada caja tiene un solo turno abierto a la vez. Si aparece «Todas tus cajas ya están abiertas», no hay nada que abrir: andá directo a vender, o cerrá primero el turno anterior." },
      { img: "caja-turnos", alt: "Aviso de turno viejo", pasos: [
        { t: "Si una caja quedó abierta de otro día, la tarjeta lo avisa en amarillo.", d: "Cerrala y abrí un turno nuevo, así el arqueo es del día.", marca: "Ir a cerrar caja" },
        { t: "Con Ir a vender pasás a la pantalla de venta.", marca: "Ir a vender" },
      ] },
    ],
  },
  {
    id: "caja-vender", grupo: "Caja y ventas", ruta: "/caja/nueva", titulo: "Hacer una venta",
    resumen: "Cargar los productos, cobrar y entregar el ticket.",
    bloques: [
      { img: "vender", alt: "Pantalla de venta vacía", pasos: [
        { t: "Arriba dice en qué caja estás vendiendo. El punto verde indica que está abierta." },
        { t: "Escaneá el código de barras, o escribí el nombre o el SKU del producto.", marca: "Escaneá el código o buscá por nombre/SKU…" },
      ] },
      { img: "vender-busca", alt: "Resultados de la búsqueda de productos", pasos: [
        { t: "Aparecen los productos que coinciden, con su código y su precio." },
        { t: "Tocá el producto, o apretá Enter para cargar el primero." },
      ] },
      { img: "vender-carrito", alt: "Venta con un producto cargado", pasos: [
        { t: "El producto queda en la lista de ítems cargados." },
        { t: "Cambiá la cantidad con − y +.", marca: "+" },
        { t: "Si hace falta, cambiá el IVA de ese producto: exento, 5% o 10%.", marca: "IVA" },
        { t: "El tacho lo saca de la venta.", marca: "Quitar" },
        { t: "A la derecha ves las unidades, el IVA incluido y el total a cobrar.", marca: "Total a cobrar" },
        { t: "Seguí cargando productos de la misma forma. Cuando está todo, tocá Aceptar y cobrar.", marca: "Aceptar y cobrar" },
      ] },
      { img: "vender-cobrar", alt: "Ventana de cobro", pasos: [
        { t: "Elegí cómo paga: efectivo, débito, crédito, transferencia, QR o cheque.", marca: "Forma de pago" },
        { t: "En efectivo, escribí cuánto te entrega.", d: "«Justo» carga el monto exacto; los otros botones, el billete más cercano." },
        { t: "El sistema calcula el vuelto.", marca: "Vuelto" },
        { t: "Si paga con dos formas, por ejemplo parte en efectivo y parte con tarjeta, tocá «Agregar otra forma de pago»." },
        { t: "Tocá Cobrar.", d: "La venta queda registrada, baja el stock y sale el ticket.", marca: "Cobrar" },
      ], ojo: "Hasta que tocás Cobrar no se registró nada: con Volver regresás a la venta y podés corregir. Después de cobrar, una venta solo se puede anular, no editar." },
      { img: "vender", alt: "Atajos de teclado de la caja", pasos: [
        { t: "Todo se puede hacer con el teclado.", d: "Enter agrega, Espacio cobra, + y − cambian la cantidad, Supr quita el producto y Esc limpia.", marca: "Teclado" },
      ], consejo: "En la ventana de cobro también hay atajos: Alt+1 a Alt+6 eligen la forma de pago, Enter confirma y Esc vuelve." },
    ],
  },
  {
    id: "caja-documento", grupo: "Caja y ventas", ruta: "/caja/nueva", titulo: "Vender con factura o a crédito",
    resumen: "Elegir el cliente, la condición y el documento de la venta.",
    bloques: [
      { img: "vender", alt: "Cliente, condición y documento en la caja", pasos: [
        { t: "Para un ticket común no hace falta elegir cliente.", marca: "Solo ticket" },
        { t: "Para dar factura, primero buscá al cliente por nombre o RUC.", d: "Si no existe, lo cargás ahí mismo desde el buscador.", marca: "Cliente (opcional para ticket)" },
        { t: "Con el cliente elegido se habilita Factura.", d: "El cliente tiene que tener RUC con dígito verificador; con cédula sola sale ticket.", marca: "Factura" },
        { t: "Si quiere factura pero no da sus datos, tocá «Facturar como cliente ocasional».", d: "Sale a nombre del consumidor final, sin RUC.", marca: "Facturar como cliente ocasional (X)" },
      ] },
      { img: "vender", alt: "Condición de la venta", pasos: [
        { t: "La venta nace al Contado.", marca: "Condición" },
        { t: "Para fiar, elegí Crédito.", d: "Pide un cliente real: al cliente ocasional solo se le vende al contado. La deuda queda en la cuenta del cliente.", marca: "Crédito" },
      ], ojo: "Vender a crédito depende de tu perfil: si no tenés el permiso, la opción no te deja confirmar. El cobro de esa deuda se registra después y entra a la caja el día que se cobra." },
    ],
  },
  {
    id: "caja-retiro", grupo: "Caja y ventas", ruta: "/caja/nueva", titulo: "Sacar o poner efectivo en la caja",
    resumen: "Registrar un retiro o un ingreso para que el arqueo cierre.",
    bloques: [
      { img: "vender", alt: "Botón Retiro / ingreso", pasos: [
        { t: "En la pantalla de venta, tocá Retiro / ingreso.", marca: "Retiro / ingreso" },
      ] },
      { img: "caja-retiro", alt: "Ventana de retiro de efectivo", pasos: [
        { t: "Elegí Retiro si sale plata del cajón.", marca: "Retiro" },
        { t: "Elegí Ingreso si entra, por ejemplo cuando te traen más cambio.", marca: "Ingreso" },
        { t: "Marcá el motivo.", d: "Depósito en banco, retiro del dueño, a caja fuerte u otro.", marca: "Motivo" },
        { t: "Si querés, anotá el detalle, como el número de boleta.", marca: "Detalle (opcional)" },
        { t: "Escribí el monto.", d: "Debajo dice cuánto debería haber en la caja en ese momento.", marca: "Monto en efectivo" },
        { t: "Tocá Registrar retiro.", marca: "Registrar retiro" },
      ], ojo: "Toda plata que sale o entra del cajón sin ser una venta se registra acá. Si no, al cerrar la caja va a faltar o sobrar." },
    ],
  },
  {
    id: "caja-turno", grupo: "Caja y ventas", ruta: "/caja/nueva", titulo: "Ver cómo viene el turno",
    resumen: "Lo vendido, lo cobrado y el efectivo que debería haber, sin cerrar la caja.",
    bloques: [
      { img: "vender", alt: "Botón Turno", pasos: [
        { t: "En la pantalla de venta, tocá Turno.", marca: "Turno" },
      ] },
      { img: "caja-turno", alt: "Resumen del turno abierto", pasos: [
        { t: "Arriba están la apertura, el monto inicial y el efectivo esperado.", marca: "Efectivo esperado" },
        { t: "Arqueo y resumen muestra lo esperado por cada forma de pago.", marca: "Arqueo y resumen" },
        { t: "A la derecha, las ventas del turno separadas en contado y crédito." },
        { t: "Debajo, los cobros de cuentas y los retiros e ingresos de efectivo.", marca: "Salidas e ingresos de efectivo" },
        { t: "La pestaña Movimientos lista cada entrada y salida." },
        { t: "La pestaña Ventas lista cada venta del turno." },
        { t: "Imprimir arqueo parcial saca el resumen en papel sin cerrar.", marca: "Imprimir arqueo parcial" },
      ], consejo: "El arqueo parcial sirve para controlar a mitad del día o al cambiar de cajero sin cerrar el turno." },
    ],
  },
  {
    id: "caja-cerrar", grupo: "Caja y ventas", ruta: "/caja/nueva", titulo: "Cerrar la caja",
    resumen: "Contar el efectivo y cerrar el turno con su arqueo.",
    bloques: [
      { img: "vender", alt: "Botón Cerrar caja", pasos: [
        { t: "Al terminar el turno, tocá Cerrar caja.", marca: "Cerrar caja" },
      ] },
      { img: "caja-cerrar", alt: "Ventana de cierre de caja", pasos: [
        { t: "El sistema dice cuánto efectivo debería haber en el cajón.", marca: "Debería haber en el cajón" },
        { t: "«Ver de dónde sale» abre la cuenta: inicial, más ventas en efectivo, más ingresos, menos retiros.", marca: "Ver de dónde sale" },
        { t: "Contá la plata y escribí el total.", marca: "¿Cuánto efectivo contaste?" },
      ] },
      { img: "caja-cerrar-billetes", alt: "Conteo por billete al cerrar la caja", pasos: [
        { t: "Si preferís, tocá Por billete y cargá cuántos hay de cada uno.", d: "El sistema hace la suma." },
      ] },
      { img: "caja-cerrar", alt: "Confirmar el cierre", pasos: [
        { t: "Si sobra o falta, anotá por qué en la observación.", marca: "Observación (opcional)" },
        { t: "Tocá Cerrar caja.", d: "El turno queda cerrado con su arqueo y esa caja no vende más hasta que se abra otro turno." },
      ], ojo: "El cierre no se deshace. Contá antes de confirmar, y si algo no da, mirá primero el arqueo parcial y los retiros del turno." },
    ],
  },
  {
    id: "caja-configurar", grupo: "Caja y ventas", ruta: "/caja/turnos", titulo: "Crear y configurar las cajas",
    resumen: "Cuántas cajas hay en cada sucursal y de qué depósito sale la mercadería.",
    bloques: [
      { img: "caja-turnos", alt: "Botón Configurar cajas", pasos: [
        { t: "En Turnos y arqueo, tocá Configurar cajas.", marca: "Configurar cajas" },
      ] },
      { img: "caja-config", alt: "Ventana de configuración de cajas", pasos: [
        { t: "Las cajas están agrupadas por sucursal." },
        { t: "Debajo de cada caja dice de qué depósito sale la mercadería que vende." },
        { t: "El lápiz cambia el nombre o el depósito de la caja.", marca: "Editar Caja 1" },
        { t: "Nueva caja agrega otra en esa sucursal.", marca: "Nueva caja" },
      ], consejo: "Las sucursales y los depósitos no se crean acá: están en Operaciones, en Depósitos." },
    ],
  },
  {
    id: "ordenes-venta", grupo: "Caja y ventas", ruta: "/caja", titulo: "Buscar una venta ya hecha",
    resumen: "Todas las ventas de las cajas, con su forma de pago y su comprobante.",
    bloques: [
      { img: "ordenes-venta", alt: "Lista de órdenes de venta", pasos: [
        { t: "Cada renglón es una venta: número, productos, total, forma de pago, caja, usuario y fecha." },
        { t: "Buscá por número, producto, SKU o monto.", marca: "Buscar número, producto, SKU, monto…" },
        { t: "Elegí el período.", marca: "Todas las fechas" },
        { t: "Filtrá por caja, por condición (contado o crédito) o por forma de pago.", marca: "Pago: Todos" },
        { t: "Con Estado separás las vigentes de las anuladas.", marca: "Estado: Todos" },
        { t: "Tocá una venta para abrirla." },
      ] },
      { img: "orden-detalle", alt: "Detalle de una venta", pasos: [
        { t: "Arriba están el número, la fecha y quién la hizo." },
        { t: "Si está anulada, lo dice en rojo con el motivo." },
        { t: "Después vienen el cliente, la condición, la caja y el documento." },
        { t: "Forma de pago muestra cómo pagó, cuánto entregó y el vuelto.", marca: "Forma de pago" },
        { t: "Abajo, los productos y el total con el IVA." },
        { t: "Ver comprobante abre el ticket o la factura para reimprimir.", marca: "Ver comprobante" },
      ] },
    ],
  },
  {
    id: "ventas-presupuestos", grupo: "Caja y ventas", ruta: "/ventas/presupuestos", titulo: "Armar un presupuesto y convertirlo en venta",
    resumen: "Del presupuesto al pedido y al cobro en caja, con la comisión del vendedor.",
    bloques: [
      { texto: "El presupuesto es opcional: si el cliente ya decidió, cargá el pedido directo.", pasos: [
        { t: "Entrá a Comercial → Presupuestos y tocá Nuevo presupuesto.", marca: "Nuevo presupuesto" },
        { t: "Elegí el cliente (o escribí su nombre y teléfono si es nuevo).", d: "El vendedor es tu usuario; solo un administrador puede elegir otro." },
        { t: "Definí hasta cuándo vale y, si hace falta, las condiciones para el cliente.", marca: "Válido hasta" },
        { t: "Buscá los productos y cargá las cantidades.", d: "El precio de cada producto se puede cambiar en la línea.", marca: "Productos" },
        { t: "Tocá Guardar presupuesto: se abre su ficha.", marca: "Guardar presupuesto" },
      ] },
      { texto: "En la ficha del presupuesto:", pasos: [
        { t: "Descargar PDF baja el presupuesto para mandárselo al cliente.", marca: "Descargar PDF" },
        { t: "Enviar por WhatsApp abre el chat con el mensaje ya escrito.", d: "El PDF se adjunta a mano en el chat.", marca: "Enviar por WhatsApp" },
        { t: "Cuando el cliente confirme, tocá El cliente aceptó.", marca: "El cliente aceptó" },
        { t: "Pasar a pedido: es el paso que sigue siempre. Desde el pedido se pide a Fastrax y se cobra en caja.", marca: "Pasar a pedido" },
        
        { t: "Si no avanzó, tocá El cliente no lo quiso y escribí el motivo.", marca: "El cliente no lo quiso" },
      ], consejo: "La comisión es de quien armó el presupuesto y se gana cuando la venta se cobra en caja." },
      { texto: "En el pedido:", pasos: [
        { t: "Confirmalo. Si tiene productos de Fastrax aparece Pedir a Fastrax.", d: "Es un pedido real al proveedor: en menos de un minuto se ve el número de pedido de Fastrax.", marca: "Pedir a Fastrax" },
        { t: "Tocá Cobrar en caja para hacer la venta: el pedido queda entregado y cobrado.", d: "Si no cobrás vos, el pedido confirmado ya le aparece al cajero en la lista de Caja. Con delivery se puede cobrar antes de enviarlo o después de entregado.", marca: "Cobrar en caja" },
      ], ojo: "Si se anula la venta, el pedido vuelve a quedar por cobrar y la comisión se anula." },
    ],
  },
  {
    id: "ventas-pedidos", grupo: "Caja y ventas", ruta: "/ventas/pedidos", titulo: "Cargar y seguir un pedido",
    resumen: "Pedidos de la web y los cargados a mano, hasta la entrega.",
    bloques: [
      { img: "ventas-pedidos", alt: "Lista de pedidos", pasos: [
        { t: "Las pestañas son los pasos del pedido.", d: "Nuevo, Confirmado, Pedido al proveedor, En caja / listo para enviar, Entregado (falta cobrar), Entregado y cobrado, y Cancelado." },
        { t: "Buscá por cliente, teléfono, número o código web.", marca: "Buscar por cliente, teléfono, número o código web" },
        { t: "El filtro separa los que entraron por la web de los cargados en el sistema.", marca: "Web y sistema" },
        { t: "Para cargar uno, tocá Nuevo pedido.", marca: "Nuevo pedido" },
      ] },
      { img: "pedido-nuevo", alt: "Formulario de nuevo pedido", pasos: [
        { t: "Buscá al cliente si ya existe.", marca: "Buscar cliente existente (nombre, RUC, documento)" },
        { t: "Si es nuevo, tocá Crear cliente nuevo y cargalo en la ventana que se abre.", d: "El teléfono es obligatorio." },
        { t: "Buscá los productos por nombre, SKU o código y cargá las cantidades.", marca: "Productos" },
        { t: "Elegí si retira en el local o va por delivery.", marca: "Delivery" },
        { t: "Cargá la fecha de entrega y el método de pago.", marca: "Fecha de entrega" },
        { t: "Revisá el total y tocá Guardar pedido.", marca: "Guardar pedido" },
      ] },
      { img: "pedido-detalle", alt: "Detalle de un pedido", texto: "En la lista, tocá un pedido para abrirlo.", pasos: [
        { t: "Arriba está el estado en que se encuentra." },
        { t: "Después, el cliente y cómo se entrega.", marca: "Entrega" },
        { t: "Con «cambiar» corregís la fecha de entrega.", marca: "cambiar" },
        { t: "Historial muestra cada paso que dio el pedido y quién lo movió.", marca: "Historial" },
      ], consejo: "Un pedido no es una venta: no cobra ni baja el stock hasta que se cobra en caja. Al cobrarlo, el sistema arma sola la compra de esos productos y le avisa a Compras." },
    ],
  },
  {
    id: "deliverys", grupo: "Caja y ventas", ruta: "/ventas/deliverys", titulo: "Organizar las entregas a domicilio",
    resumen: "Qué pedidos salen hoy, quién los lleva y cómo se configuran las zonas.",
    bloques: [
      { img: "deliverys", alt: "Pantalla de Deliverys", pasos: [
        { t: "Acá aparecen los pedidos confirmados que van con delivery." },
        { t: "Las pestañas los separan por día: hoy, mañana y programados.", marca: "Mañana" },
        { t: "Sin asignar muestra los que todavía no tienen repartidor.", marca: "Sin asignar" },
        { t: "Imprimir hoja de ruta saca la lista del día para el repartidor.", marca: "Imprimir hoja de ruta" },
        { t: "Antes de usarlo hay que cargar repartidores y zonas: tocá Configuración.", marca: "Configuración" },
      ] },
      { img: "deliverys-config", alt: "Configuración de delivery", pasos: [
        { t: "La regla de entrega en el día define qué pedidos salen el mismo día.", d: "Solo si todos los productos son chicos, hay stock y el pedido entra antes de la hora de corte.", marca: "Regla de entrega en el día" },
        { t: "Poné la hora de corte y marcá los días en que se reparte.", marca: "Hora de corte" },
        { t: "Tocá Guardar regla.", marca: "Guardar regla" },
        { t: "En Zonas, cargá cada zona con su costo de envío y tocá Agregar.", marca: "Zonas y costo de envío" },
        { t: "En Repartidores, elegí un usuario del sistema, poné su WhatsApp y tocá Agregar.", d: "El repartidor entra desde el celular y ve solo sus entregas.", marca: "Repartidores" },
      ] },
    ],
  },
  {
    id: "factura-manual", grupo: "Caja y ventas", ruta: "/ventas", titulo: "Emitir una factura manual",
    resumen: "Una factura rápida por un servicio, sin pasar por la caja.",
    bloques: [
      { img: "factura-manual", alt: "Ventana de nueva factura", texto: "En Factura manual, tocá Nueva factura.", pasos: [
        { t: "Escribí el nombre o la razón social.", marca: "Nombre / Razón social *" },
        { t: "Escribí el RUC.", marca: "RUC *" },
        { t: "Describí qué se factura.", d: "Por ejemplo: honorarios profesionales de septiembre.", marca: "Descripción del servicio" },
        { t: "Escribí el monto.", marca: "Monto *" },
        { t: "Elegí el tipo de IVA.", marca: "Tipo de IVA" },
        { t: "Revisá la fecha de emisión: viene la de hoy.", marca: "Fecha de emisión" },
        { t: "Tocá Crear factura.", marca: "Crear factura" },
      ], ojo: "Una factura emitida no se borra: si salió mal, se corrige con una nota de crédito. Revisá el RUC y el monto antes de crearla." },
    ],
  },
  {
    id: "notas-credito", grupo: "Caja y ventas", ruta: "/notas-credito", titulo: "Consultar las notas de crédito",
    resumen: "Qué facturas se anularon o corrigieron y si la SET las aprobó.",
    bloques: [
      { img: "notas-credito", alt: "Lista de notas de crédito", pasos: [
        { t: "Cada renglón es una nota de crédito: fecha, cliente, factura que corrige y monto." },
        { t: "La columna ERP dice si quedó aplicada en el sistema; la columna SIFEN, si la SET la aprobó o la rechazó." },
        { t: "Filtrá por fecha o por cliente.", marca: "Cliente" },
        { t: "Filtrá por estado en el sistema o en la SET.", marca: "Estado SIFEN" },
        { t: "«Con error» deja solo las que fallaron.", marca: "Con error" },
        { t: "Tocá Aplicar filtros.", marca: "Aplicar filtros" },
        { t: "Con Ver detalle abrís una." },
      ] },
      { img: "nc-detalle", alt: "Detalle de una nota de crédito", pasos: [
        { t: "Datos generales muestra el cliente, la factura, el monto y el motivo.", marca: "Datos generales" },
        { t: "El estado aparece doble: en el sistema y en la SET." },
        { t: "Abajo están los datos del documento electrónico y, si falló, el error que devolvió la SET.", marca: "Documento electrónico (SIFEN)" },
        { t: "Ir a factura abre la factura original.", marca: "Ir a factura" },
      ], consejo: "Esta pantalla es de consulta. La nota de crédito se genera desde la factura que se quiere anular o corregir." },
    ],
  },

  // ── Inventario ────────────────────────────────────────────────────────────────────────
  {
    id: "producto-buscar", grupo: "Inventario", ruta: "/inventario", titulo: "Buscar un producto",
    resumen: "Encontrar un producto y ver su código, su categoría, su stock y su precio.",
    bloques: [
      { img: "productos", alt: "Lista de productos", pasos: [
        { t: "Arriba dice cuántos productos hay en total." },
        { t: "Buscá por nombre, SKU o código de barras.", d: "No hace falta escribirlo exacto ni con tildes." },
        { t: "Filtrá por categoría.", marca: "Categoría: Todas" },
        { t: "Tildá Ver inactivos para incluir los que se dieron de baja.", marca: "Ver inactivos" },
        { t: "Cada renglón muestra el producto, su SKU y su categoría. Corriendo la tabla hacia la derecha están el stock, los precios y las acciones." },
        { t: "Al final del renglón podés editarlo, desactivarlo o eliminarlo." },
      ], ojo: "Un producto que ya tuvo ventas o movimientos no conviene eliminarlo: desactivalo. Deja de aparecer en la caja pero conserva su historial." },
      { img: "productos", alt: "Botones de la lista de productos", pasos: [
        { t: "Exportar Excel baja la lista completa.", marca: "Exportar Excel" },
      ] },
    ],
  },
  {
    id: "producto-nuevo", grupo: "Inventario", ruta: "/inventario", titulo: "Cargar un producto nuevo",
    resumen: "Nombre, código, precios, stock y, si se quiere, su publicación en la web.",
    bloques: [
      { img: "productos", alt: "Botón Nuevo producto", pasos: [
        { t: "En Productos, tocá Nuevo producto.", marca: "Nuevo producto" },
      ] },
      { img: "producto-nuevo", alt: "Formulario de producto: datos principales", pasos: [
        { t: "Escribí el nombre tal como querés que salga en el ticket.", marca: "Nombre *" },
        { t: "Escribí el SKU, o tocá Generar para que el sistema arme uno.", d: "El SKU es el código interno del producto. No se puede repetir.", marca: "SKU *" },
        { t: "Escaneá el código de barras. Si el producto no trae, tocá Generar y después imprimís la etiqueta.", marca: "Código de barras (opcional)" },
        { t: "Las palabras clave ayudan al buscador a encontrarlo aunque lo escriban de otra forma.", d: "«Sugerir con IA» las propone a partir del nombre.", marca: "Palabras clave para búsqueda (opcional)" },
        { t: "Elegí la categoría y, si tiene, la subcategoría.", d: "Con «+ Nueva» creás una categoría sin salir del formulario.", marca: "Categoría" },
        { t: "Si siempre se lo comprás al mismo, cargá el proveedor principal.", d: "Después se propone solo al cargar una compra.", marca: "Proveedor principal (opcional)" },
        { t: "Tocá el cuadro Foto para subir la imagen.", marca: "Foto" },
      ] },
      { img: "producto-nuevo-2", alt: "Formulario de producto: precios y stock", texto: "Bajando en el mismo formulario están los precios y el stock.", pasos: [
        { t: "Cargá el costo y el precio de venta.", d: "El margen se calcula solo. Los precios se cargan con el IVA incluido.", marca: "Precio de venta" },
        { t: "Elegí el IVA del producto.", marca: "IVA" },
        { t: "Si vendés por mayor, cargá el precio mayorista y desde cuántas unidades se aplica.", marca: "Precio mayorista (opcional)" },
        { t: "Lo mismo para el precio de distribuidor.", marca: "Precio distribuidor (opcional)" },
        { t: "El descuento se aplica solo al vender en la caja.", marca: "Descuento" },
        { t: "Controla stock: descuenta al vender y avisa cuando queda por debajo del mínimo.", marca: "Controla stock" },
        { t: "Controla lotes y vencimiento: para perecibles. Cada compra pide lote y fecha, y se vende primero el que vence antes.", marca: "Controla lotes y vencimiento" },
        { t: "Se vende en caja: si lo apagás, no aparece en el buscador de la caja.", marca: "Se vende en caja" },
        { t: "Producto chico: se puede llevar en moto y entra en la entrega del mismo día.", marca: "Producto chico (se lleva en moto)" },
      ] },
      { img: "producto-nuevo-3", alt: "Formulario de producto: stock inicial y web", texto: "Al final del formulario:", pasos: [
        { t: "Stock mínimo es la cantidad a partir de la cual el sistema avisa que hay que reponer." },
        { t: "Elegí la unidad en que se vende." },
        { t: "Si ya tenés unidades, cargá el stock inicial y en qué depósito están.", d: "Queda registrado como un ajuste de inventario inicial. Si no cargás nada, el stock entra con la primera compra." },
        { t: "Para mostrarlo en la tienda, tildá Publicar en web y completá la marca y la descripción." },
        { t: "Tocá Crear producto." },
      ], consejo: "Lo único obligatorio es el nombre y el SKU. El resto se puede completar después, editando el producto." },
    ],
  },
  {
    id: "productos-importar", grupo: "Inventario", ruta: "/inventario", titulo: "Cargar muchos productos desde un Excel",
    resumen: "Subir o actualizar el catálogo de una sola vez.",
    bloques: [
      { img: "productos", alt: "Botón Importar Excel", pasos: [
        { t: "En Productos, tocá Importar Excel.", marca: "Importar Excel" },
      ] },
      { img: "productos-importar", alt: "Ventana para importar productos", pasos: [
        { t: "Bajá la plantilla y completala con tus productos.", d: "Así las columnas quedan con el nombre que el sistema espera.", marca: "Descargar plantilla" },
        { t: "Subí el archivo: elegilo o arrastralo al recuadro.", d: "Acepta Excel o CSV, hasta 5.000 filas.", marca: "Elegí el archivo o arrastralo acá" },
        { t: "Tocá Analizar.", d: "Todavía no guarda nada: muestra qué se va a crear, qué se va a actualizar y qué filas tienen errores.", marca: "Analizar (preview)" },
        { t: "Revisá el resultado y recién ahí confirmá la importación." },
      ], ojo: "La columna STOCK_ACTUAL es el stock real: si es distinto al del sistema, la diferencia queda como un ajuste de inventario. Si la dejás vacía, el stock no se toca." },
    ],
  },
  {
    id: "inventario-movimientos", grupo: "Inventario", ruta: "/inventario/movimientos", titulo: "Ver por qué cambió el stock",
    resumen: "Cada entrada y salida de mercadería, con su documento y quién la hizo.",
    bloques: [
      { img: "movimientos", alt: "Movimientos de inventario", pasos: [
        { t: "Cada renglón es un movimiento: fecha, producto, documento, depósito y cantidad.", d: "En verde lo que entró, en rojo lo que salió." },
        { t: "Las pestañas filtran por tipo: recargas de stock, ventas, traslados, ajustes, pérdidas, producción y anulaciones.", marca: "Recargas de stock" },
        { t: "Buscá por producto, SKU, documento o usuario." },
        { t: "Elegí si querés ver solo entradas o solo salidas.", marca: "Entradas y salidas" },
        { t: "Acotá por fecha.", marca: "Desde" },
        { t: "La columna Documento dice qué lo originó: una venta, una compra, un ajuste.", marca: "Documento" },
        { t: "Exportar Excel baja lo filtrado.", marca: "Exportar Excel" },
      ], consejo: "Si el stock de un producto no te cierra, buscalo acá: vas a ver uno por uno los movimientos que lo llevaron al número actual." },
    ],
  },
  {
    id: "inventario-ajuste", grupo: "Inventario", ruta: "/inventario/ajustes", titulo: "Corregir el stock con un ajuste",
    resumen: "Cuando lo que hay en el estante no coincide con lo que dice el sistema.",
    bloques: [
      { img: "ajustes", alt: "Ajustes y pérdidas", pasos: [
        { t: "Arriba ves cuánto valen, al costo, las pérdidas y los ajustes del período." },
        { t: "Abajo está cada documento con su motivo, su depósito, las unidades y su estado.", marca: "Estado" },
        { t: "Para corregir el stock, tocá Nuevo ajuste.", marca: "Nuevo ajuste" },
      ] },
      { img: "ajuste-nuevo", alt: "Formulario de nuevo ajuste", pasos: [
        { t: "Elegí en qué depósito estás contando.", marca: "Depósito" },
        { t: "Elegí el motivo, por ejemplo conteo físico.", marca: "Motivo" },
        { t: "Si querés, anotá un detalle.", d: "Por ejemplo: conteo de fin de mes, pasillo 3.", marca: "Detalle (opcional)" },
        { t: "Buscá o escaneá cada producto que vas a ajustar.", marca: "Productos" },
      ] },
      { img: "ajuste-producto", alt: "Ajuste con un producto cargado", pasos: [
        { t: "Debajo del producto dice cuántas unidades tiene hoy el sistema." },
        { t: "Con Conteo escribís cuántas contaste de verdad: el sistema calcula la diferencia." },
        { t: "Con Sumar o Restar cargás directamente cuántas agregar o quitar." },
        { t: "Abajo ves cuánto vale el ajuste al costo." },
        { t: "Cuando están todos los productos, tocá Aplicar ajuste." },
      ], ojo: "El ajuste cambia el stock en el momento y queda en Movimientos con tu usuario. Si lo que pasó es que la mercadería se rompió o venció, no uses un ajuste: registrá una pérdida." },
    ],
  },
  {
    id: "inventario-perdida", grupo: "Inventario", ruta: "/inventario/ajustes", titulo: "Registrar mercadería perdida",
    resumen: "Vencimientos, roturas y robos: la baja del stock, valorizada al costo.",
    bloques: [
      { img: "ajustes", alt: "Botón Nueva pérdida", pasos: [
        { t: "En Ajustes y pérdidas, tocá Nueva pérdida.", marca: "Nueva pérdida" },
      ] },
      { img: "perdida-nueva", alt: "Formulario de nueva pérdida", pasos: [
        { t: "Elegí de qué depósito sale.", marca: "Depósito" },
        { t: "Elegí el motivo, por ejemplo vencimiento.", marca: "Motivo" },
        { t: "Contá qué pasó en el detalle.", d: "Por ejemplo: se cortó la luz y se perdió la cadena de frío." },
        { t: "Buscá los productos que se perdieron y cargá cuántas unidades." },
        { t: "Tocá Registrar pérdida." },
      ], consejo: "Separar las pérdidas de los ajustes sirve para saber cuánta plata se va por año en vencimientos y roturas: la tarjeta «Pérdidas» de la pantalla anterior lo suma." },
    ],
  },
  {
    id: "inventario-traslado", grupo: "Inventario", ruta: "/inventario/traslados", titulo: "Mover mercadería entre depósitos",
    resumen: "El traslado, con su nota de remisión, de un depósito o sucursal a otro.",
    bloques: [
      { img: "traslados", alt: "Lista de traslados", pasos: [
        { t: "Las pestañas separan los traslados en tránsito, los recibidos y los anulados.", marca: "En tránsito" },
        { t: "Para mover mercadería, tocá Nuevo traslado.", marca: "Nuevo traslado" },
      ] },
      { img: "traslado-nuevo", alt: "Formulario de nuevo traslado", pasos: [
        { t: "Elegí de qué depósito sale.", marca: "Sale de" },
        { t: "Elegí a qué depósito llega.", d: "Las flechas del medio invierten origen y destino.", marca: "Llega a" },
        { t: "Buscá o escaneá los productos y cargá las cantidades.", marca: "Productos" },
        { t: "Completá la nota de remisión: motivo y fecha de inicio.", marca: "Nota de remisión" },
      ] },
      { img: "traslado-nuevo-2", alt: "Datos de transporte del traslado", texto: "Más abajo:", pasos: [
        { t: "Punto de partida y de llegada: si los dejás vacíos, se usa la dirección cargada en cada sucursal." },
        { t: "Los datos de transporte son opcionales: vehículo, chapa, chofer y transportista." },
        { t: "Tocá Enviar traslado." },
      ], ojo: "Al enviar, la mercadería sale del depósito de origen y queda en tránsito. No aparece en el destino hasta que allá la reciben: mientras tanto no está disponible para vender en ninguno de los dos." },
    ],
  },
  {
    id: "inventario-depositos", grupo: "Inventario", ruta: "/inventario/depositos", titulo: "Crear sucursales y depósitos",
    resumen: "Dónde está la mercadería: cada sucursal con sus depósitos.",
    bloques: [
      { img: "depositos", alt: "Sucursales y depósitos", pasos: [
        { t: "Cada tarjeta es una sucursal, con sus depósitos adentro." },
        { t: "Al lado de cada depósito ves cuántas unidades y cuántos productos tiene." },
        { t: "«Principal» marca el depósito del que salen las ventas y al que entran las compras de esa sucursal." },
        { t: "El lápiz edita la sucursal o el depósito.", marca: "Editar depósito CENTRAL" },
        { t: "Para sumar un depósito a la sucursal, tocá Agregar depósito.", marca: "Agregar depósito" },
      ] },
      { img: "deposito-nuevo", alt: "Ventana de nuevo depósito", pasos: [
        { t: "Poné el nombre, por ejemplo «Depósito trasero».", marca: "Nombre *" },
        { t: "Elegí a qué sucursal pertenece.", marca: "Sucursal" },
        { t: "Prendé «Depósito principal» solo si desde ahora las ventas y las compras de la sucursal pasan por este.", marca: "Depósito principal de la sucursal" },
        { t: "Tocá Crear depósito.", marca: "Crear depósito" },
      ] },
      { img: "depositos", alt: "Botón Nueva sucursal", pasos: [
        { t: "Para abrir otro local, tocá Nueva sucursal.", marca: "Nueva sucursal" },
      ] },
      { img: "sucursal-nueva", alt: "Ventana de nueva sucursal", pasos: [
        { t: "Cargá el nombre, la dirección, la ciudad y el teléfono.", d: "La dirección es la que sale como punto de partida o de llegada en las remisiones." },
        { t: "Establecimiento y punto de expedición numeran las notas de remisión que salen de esta sucursal.", d: "Son los del timbrado de la sucursal." },
        { t: "Poné el nombre de su depósito principal: se crea junto con la sucursal." },
        { t: "Tocá Crear sucursal." },
      ], consejo: "Las cajas de cada sucursal se crean aparte, en Finanzas, Turnos y arqueo, Configurar cajas." },
    ],
  },
  {
    id: "inventario-categorias", grupo: "Inventario", ruta: "/inventario/categorias", titulo: "Ordenar los productos en categorías",
    resumen: "Categorías y subcategorías, con su color y su foto para la web.",
    bloques: [
      { img: "categorias", alt: "Categorías de productos", pasos: [
        { t: "Para crear una, escribí el nombre.", marca: "Nombre" },
        { t: "En Ubicación elegí si es una categoría principal o si va dentro de otra.", d: "Por ejemplo: Bebidas › Gaseosas.", marca: "Ubicación" },
        { t: "Elegí el color con que se la identifica.", marca: "Color" },
        { t: "Tocá Crear categoría.", marca: "Crear categoría" },
      ] },
      { img: "categorias", alt: "Lista de categorías", pasos: [
        { t: "Abajo está cada categoría con sus subcategorías y cuántos productos tiene cada una." },
        { t: "Buscá una por nombre." },
        { t: "«+ Subcategoría» agrega una dentro de esa categoría.", marca: "Subcategoría" },
        { t: "«Foto y web» carga la imagen de la categoría y define si se muestra en el inicio de la tienda.", marca: "Foto y web" },
        { t: "Los tres puntos abren renombrar y eliminar.", marca: "Acciones de Accesorios" },
      ], consejo: "Las categorías se usan en todos lados: para filtrar productos, en los reportes de ventas y en el menú de la tienda web. Conviene pocas y claras." },
    ],
  },

  // ── Cobros ────────────────────────────────────────────────────────────────────────────
  {
    id: "cobranzas", grupo: "Cobros", ruta: "/cobranzas", titulo: "Saber quién debe",
    resumen: "Clientes con deuda, por tramo de mora.",
    bloques: [
      { img: "cobranzas", alt: "Seguimiento de cobranzas", pasos: [
        { t: "Arriba ves el total adeudado y cuántos clientes hay en cada tramo." },
        { t: "Con las pestañas filtrás por tramo de mora.", d: "Tramo 1 es la deuda más reciente; Tramo 3, la más vieja." },
        { t: "Para encontrar a un cliente, escribilo en el buscador.", marca: "Buscar cliente, plan o tipo…" },
        { t: "Para bajar la lista, tocá Exportar Excel.", marca: "Exportar Excel" },
      ], consejo: "En cada fila, «Ver detalle» muestra las cuotas del cliente y sus pagos." },
    ],
  },

  {
    id: "pagos-cobrar", grupo: "Cobros", ruta: "/pagos", titulo: "Registrar el pago de un cliente",
    resumen: "Cargar una transferencia contra las facturas pendientes del cliente.",
    bloques: [
      { img: "pagos", alt: "Pantalla de Pagos con las facturas pendientes", pasos: [
        { t: "Arriba ves cuántas facturas tienen saldo y cuánto suman.", marca: "Facturas con saldo" },
        { t: "Buscá al cliente por nombre.", marca: "Buscar por nombre de cliente" },
        { t: "También podés filtrar por vencimiento o por tipo de servicio.", marca: "Tipo de servicio" },
        { t: "Cada renglón es una factura con su vencimiento, su total y su saldo." },
        { t: "En el renglón del cliente, tocá Cobrar.", d: "El botón está al final del renglón, a la derecha." },
      ] },
      { img: "pago-cobrar", alt: "Ventana para registrar un cobro", pasos: [
        { t: "Tildá las facturas que está pagando.", d: "Vienen todas tildadas; destildá las que no entran en este pago.", marca: "Facturas pendientes" },
        { t: "Revisá que el total a cobrar coincida con la transferencia.", marca: "Total a cobrar" },
        { t: "Cargá la fecha de la transferencia y el banco de origen.", marca: "Fecha de la transferencia" },
        { t: "Cargá el titular de la cuenta que envía y el número de operación.", marca: "Titular (quién envía)" },
        { t: "Adjuntá el comprobante.", d: "Es obligatorio. Sirve una foto o un PDF." },
        { t: "Tocá Enviar a aprobación.", marca: "Enviar a aprobación" },
      ], ojo: "El cobro no queda firme en el momento: queda pendiente de aprobación en Conciliación bancaria. Recién cuando se aprueba, la factura figura como cobrada." },
      { img: "pagos", alt: "Pestañas Pendientes y Cobrados", pasos: [
        { t: "En Cobrados ves los pagos ya registrados, con su método, quién lo cargó y el recibo.", marca: "Cobrados" },
      ] },
    ],
  },
  {
    id: "comisiones", grupo: "Cobros", ruta: "/comisiones", titulo: "Ver las comisiones del mes",
    resumen: "Cuánto comisiona cada vendedor y qué le falta cobrar.",
    bloques: [
      { img: "comisiones", alt: "Pantalla de Comisiones", pasos: [
        { t: "Elegí el mes que querés mirar.", marca: "Mes a consultar" },
        { t: "Base comisionable es lo cobrado en el mes que cuenta para comisión.", marca: "Base comisionable" },
        { t: "Comisión estimada es lo que corresponde pagar según la política activa.", marca: "Comisión estimada" },
        { t: "Total pendiente de cobro es lo vendido que todavía no se cobró.", d: "Eso todavía no comisiona.", marca: "Total pendiente de cobro" },
        { t: "Líneas excluidas son los cobros que no comisionan en este período. Tocá «Ver detalle» para ver por qué.", marca: "Líneas excluidas" },
      ], ojo: "Si aparece el aviso amarillo, hay movimientos de clientes sin vendedor asignado: no le suman a nadie. Se arregla cargando el vendedor en la ficha del cliente." },
      { img: "comisiones-2", alt: "Comisiones por vendedor", pasos: [
        { t: "Más abajo está el detalle por vendedor: su base, su comisión y lo que tiene pendiente." },
        { t: "La barra muestra cuánto le falta para alcanzar la siguiente escala.", marca: "Progreso de escala" },
        { t: "Tocá la flecha del renglón para ver sus movimientos uno por uno." },
      ] },
      { img: "comisiones", alt: "Botones de Comisiones", pasos: [
        { t: "Recalcular vuelve a hacer la cuenta del mes con los datos de ahora.", marca: "Recalcular" },
        { t: "Configuración abre la política: porcentajes y escalas.", d: "Es para administradores.", marca: "Configuración" },
      ] },
    ],
  },

  // ── Gastos y compras ──────────────────────────────────────────────────────────────────
  {
    id: "gasto-solicitar", grupo: "Gastos y compras", ruta: "/gastos", titulo: "Pedir un gasto",
    resumen: "Cargar la solicitud para que la aprueben.",
    bloques: [
      { img: "gastos", alt: "Solicitudes de gasto", pasos: [
        { t: "Tocá Nueva solicitud de gasto.", marca: "Nueva solicitud de gasto" },
      ] },
      { img: "gasto-nuevo", alt: "Formulario de nueva solicitud de gasto", pasos: [
        { t: "Elegí el tipo de gasto.", marca: "Tipo de gasto *" },
        { t: "Indicá si es por única vez o si se repite todos los meses.", marca: "¿Cada cuánto?" },
        { t: "Escribí qué gasto es.", d: "Por ejemplo: alquiler de la oficina, una suscripción, la luz.", marca: "Descripción *" },
        { t: "Si corresponde, elegí a quién se le paga.", d: "Si el proveedor no está en la lista, lo cargás ahí mismo.", marca: "Proveedor (opcional)" },
        { t: "Si el gasto es por un cliente, elegilo y queda en su ficha.", marca: "Cliente (opcional)" },
      ] },
      { img: "gasto-nuevo-2", alt: "Monto y método de pago del gasto", pasos: [
        { t: "Elegí la moneda y escribí el monto.", d: "Si es en dólares, el sistema lo pasa a guaraníes con la cotización del día.", marca: "Moneda" },
        { t: "Si es una compra del exterior, tildá Compra internacional.", d: "Le suma un 10% al total.", marca: "Compra internacional" },
        { t: "Elegí el método de pago.", marca: "Método de pago" },
        { t: "Revisá el total y tocá Crear solicitud.", marca: "Crear solicitud" },
      ], consejo: "Los gastos mensuales piden además el día de vencimiento: el sistema avisa dos días antes para que no se pase." },
    ],
  },
  {
    id: "gasto-aprobar", grupo: "Gastos y compras", ruta: "/gastos", titulo: "Seguir y aprobar los gastos",
    resumen: "En qué estado está cada solicitud y cómo se aprueba o rechaza.",
    bloques: [
      { img: "gastos", alt: "Lista de solicitudes de gasto", pasos: [
        { t: "Las pestañas separan las solicitudes por estado.", d: "Por aprobar, Aprobadas y Rechazadas." },
        { t: "Buscá por tipo, descripción, cliente o quién la pidió.", marca: "Buscar por tipo, descripción, cliente o quién la pidió…" },
        { t: "Filtrá por único o mensual, por tipo o por quién lo solicitó.", marca: "Tipo: Todos" },
        { t: "La columna Estado dice en qué paso está cada una.", marca: "Estado" },
        { t: "Tocá Ver o Revisar al final del renglón para abrirla." },
      ] },
      { img: "gasto-detalle", alt: "Detalle de una solicitud de gasto", pasos: [
        { t: "Arriba dice en qué paso está y quién ya dio el visto bueno.", marca: "Esperando a Directorio" },
        { t: "Abajo está la cuenta completa: monto, cotización usada, interés internacional y total.", marca: "Interés internacional 10 %" },
        { t: "Si te toca decidir, tocá Aprobar.", marca: "Aprobar" },
        { t: "O Rechazar, escribiendo el motivo.", marca: "Rechazar" },
      ], ojo: "Una solicitud pasa por dos manos: primero recibe el visto bueno y después la aprueba Directorio. Los botones Aprobar y Rechazar solo le aparecen a quien le toca decidir en ese paso." },
      { img: "gastos", alt: "Botón del reporte de gastos", pasos: [
        { t: "Ver reporte de gastos muestra cuánto se gastó, por tipo y por mes.", marca: "Ver reporte de gastos" },
      ] },
    ],
  },
  {
    id: "gastos-mensuales", grupo: "Gastos y compras", ruta: "/gastos", titulo: "Controlar los gastos de todos los meses",
    resumen: "Suscripciones, alquileres y servicios: cuáles vencen y cuáles ya se pagaron.",
    bloques: [
      { img: "gastos-mensuales", alt: "Pestaña Gastos mensuales", texto: "En Gastos, tocá la pestaña Gastos mensuales.", pasos: [
        { t: "Cada renglón es un gasto que se repite todos los meses." },
        { t: "Vence dice qué día del mes hay que pagarlo.", marca: "Vence" },
        { t: "La columna del mes muestra cómo viene: si vence, si espera aprobación o si ya está pagado." },
        { t: "Últimos meses muestra los meses anteriores que se pagaron.", marca: "Últimos meses" },
        { t: "Tocá Revisar o Ver para abrir la solicitud de ese mes.", marca: "Revisar" },
      ], consejo: "Arriba de la tabla está el resumen: cuántos gastos mensuales hay activos, cuánto suman por mes y cuántos ya se pagaron este mes." },
    ],
  },
  {
    id: "gasto-factura", grupo: "Gastos y compras", ruta: "/gastos", titulo: "Subir la factura de un gasto",
    resumen: "Guardar la factura (foto o PDF) junto al gasto, también en los de todos los meses.",
    bloques: [
      { img: "gasto-factura", alt: "Detalle de un gasto con el bloque Factura", pasos: [
        { t: "En la lista de gastos, tocá Ver en el gasto." },
        { t: "Abajo del total está el bloque Factura.", d: "Dice si todavía no tiene o quién la subió y cuándo.", marca: "Factura" },
        { t: "Tocá Subir factura y elegí el archivo.", d: "Puede ser una foto (JPG, PNG, WebP) o un PDF, de hasta 10 MB.", marca: "Subir factura" },
        { t: "Cuando ya está subida, aparecen Ver factura y Reemplazar." },
      ], consejo: "La factura se puede subir en cualquier momento, antes o después de que aprueben el gasto." },
      { img: "gasto-mensual-detalle", alt: "Detalle de un gasto mensual", pasos: [
        { t: "En un gasto de todos los meses, la factura va en el mes que corresponde.", d: "Entrá a la pestaña Gastos mensuales y tocá Ver en el gasto." },
        { t: "Tocá Ver historial.", marca: "Ver historial" },
      ] },
      { img: "gasto-historial-factura", alt: "Historial de pagos con la factura de cada mes", pasos: [
        { t: "Cada mes tiene su renglón Factura.", marca: "Factura:" },
        { t: "Tocá Subir factura en el mes que estás cargando.", marca: "Subir factura" },
        { t: "Queda anotado quién la subió y cuándo, mes por mes." },
      ], consejo: "En la pestaña Gastos mensuales, los meses que ya tienen factura llevan un ícono de hoja en la columna Últimos meses." },
    ],
  },
  {
    id: "compras", grupo: "Gastos y compras", ruta: "/compras", titulo: "Seguir las compras",
    resumen: "Qué falta aprobar, qué falta pagar y dónde queda el registro.",
    bloques: [
      { img: "compras-en-curso", alt: "Listado de compras en curso", pasos: [
        { t: "Hay un solo listado: Compras en curso." },
        { t: "La columna Estado dice en qué está cada compra.", d: "Falta visto bueno, Espera a Directorio o Por pagar." },
        { t: "Cada renglón tiene un solo botón: el que corresponde a su estado.", d: "Aprobar, Ver o Pagar." },
        { t: "Detalle muestra de qué pedido, cliente y venta viene la compra." },
        { t: "Cuando se paga, la compra sale del listado y queda en el registro." },
      ], consejo: "El costo que se ve es el precio de compra, no el de venta." },
      { img: "compra-venta-registro", alt: "Registro de compras aprobadas y pagadas", texto: "Abajo del listado, tocá Ver registro. También está en Reportes, como «Compras aprobadas y pagadas».", pasos: [
        { t: "Están las compras pagadas y las rechazadas." },
        { t: "De cada una ves quién la aprobó, quién la pagó y cuándo." },
        { t: "En las rechazadas figura quién la rechazó y el motivo." },
        { t: "Buscá por número, proveedor, cliente o persona." },
      ] },
    ],
  },
  {
    id: "compra-de-venta", grupo: "Gastos y compras", ruta: "/compras", titulo: "Aprobar y pagar la compra de una venta",
    resumen: "Lo que pasa después de cobrar un pedido: visto bueno, Directorio y pago.",
    bloques: [
      { texto: "Cuando un pedido se cobra en caja, el sistema arma solo la compra de esos productos, a precio de costo, y le avisa a Compras por la campanita. Nadie tiene que cargarla." },
      { img: "compra-venta-solicitud", alt: "Ventana de la solicitud de compra", texto: "Paso 1 · Visto bueno de Compras. En Compras, tocá Aprobar en la compra que dice «Falta visto bueno».", pasos: [
        { t: "Arriba está la venta de la que viene: pedido, cliente, vendedor y entrega." },
        { t: "Revisá los productos y el costo de cada uno.", d: "Si hace falta, corregí la cantidad o el costo." },
        { t: "Tocá Aprobar.", d: "Es el visto bueno: todavía no pasa a pago. Se le avisa a Directorio." },
        { t: "Si no corresponde, tocá Rechazar y escribí el motivo." },
      ] },
      { img: "compra-venta-aviso", alt: "Aviso emergente de compra por aprobar", texto: "Paso 2 · Aprobación de Directorio. A Directorio le suena la campanita y le aparece un aviso chico arriba a la derecha.", pasos: [
        { t: "El aviso dice la compra, el proveedor, el costo, quién vendió y quién dio el visto bueno." },
        { t: "Tocá Aprobar para que pase a pago." },
        { t: "Si cerrás el aviso con la X, no se pierde: queda en la campanita y en Compras." },
      ] },
      { img: "compra-venta-rechazo", alt: "Rechazo de una compra desde el aviso", pasos: [
        { t: "Para rechazar, tocá Rechazar." },
        { t: "Escribí el motivo: es obligatorio." },
        { t: "Tocá Confirmar rechazo.", d: "Le llega el aviso, con el motivo, a quien hizo la venta." },
      ] },
      { img: "compra-venta-pago", alt: "Ventana para pagar la compra", texto: "Paso 3 · Pago. Aprobada por Directorio, la compra queda «Por pagar» y le avisa a quien paga. En Compras, tocá Pagar.", pasos: [
        { t: "Revisá el total a pagar, que es el costo." },
        { t: "Si hay productos de Fastrax, se ve cuánto es de Fastrax y el número de pedido." },
        { t: "Hacé la transferencia y después confirmá el pago acá." },
      ] },
      { img: "compra-venta-transferencia", alt: "Datos para transferencia con botones de copiar", pasos: [
        { t: "Datos para transferencia trae el banco, la cuenta, el titular y el RUC del proveedor." },
        { t: "Copiar copia un dato; Copiar todo los copia juntos." },
        { t: "Monto a transferir se copia como número solo, listo para pegar en el banco." },
      ], ojo: "Estas compras no se reciben ni suman stock: el stock ya lo movió la venta. Terminan cuando se pagan." },
    ],
  },
  {
    id: "compra-nueva", grupo: "Gastos y compras", ruta: "/compras", titulo: "Pedir una compra",
    resumen: "Armar la orden de compra para un proveedor.",
    bloques: [
      { img: "compras-ordenes", alt: "Botón Nueva orden de compra", texto: "En Compras, entrá a la pestaña Órdenes de compra.", pasos: [
        { t: "Tocá Nueva orden de compra.", marca: "Nueva orden de compra" },
      ] },
      { img: "compra-nueva", alt: "Formulario de nueva orden de compra", pasos: [
        { t: "Buscá al proveedor. Si no existe, lo creás ahí mismo.", marca: "Proveedor *" },
        { t: "Elegí si es al contado o a crédito.", marca: "Condición" },
        { t: "Elegí la moneda.", marca: "Moneda" },
        { t: "Buscá o escaneá cada producto y poné la cantidad." },
        { t: "«Ver qué está por debajo del stock mínimo» te sugiere qué reponer.", marca: "Ver qué está por debajo del stock mínimo" },
        { t: "Si hace falta, dejá una observación para el proveedor.", marca: "Observación para el proveedor (opcional)" },
        { t: "Revisá el total estimado y tocá Crear orden de compra.", marca: "Crear orden de compra" },
      ], ojo: "Crear la orden no mueve el stock ni paga nada: es el pedido. Primero se aprueba, y el stock entra cuando se recibe la mercadería." },
    ],
  },
  {
    id: "compras-pagos", grupo: "Gastos y compras", ruta: "/compras/pagos", titulo: "Ver qué hay que pagarles a los proveedores",
    resumen: "Lo que se debe, ordenado por vencimiento.",
    bloques: [
      { img: "compras-pagos", alt: "Pagos a proveedores", pasos: [
        { t: "Elegí la moneda: las deudas en guaraníes y en dólares se ven por separado.", marca: "Dólares" },
        { t: "A pagar es el total que se debe hoy.", marca: "A pagar" },
        { t: "Las tarjetas lo reparten por vencimiento: lo que vence esta semana, lo que está por vencer y lo vencido por antigüedad.", marca: "Vence esta semana" },
        { t: "Cuentas a pagar lista cada factura pendiente.", marca: "Cuentas a pagar" },
        { t: "Filtrá las vencidas o las que vencen esta semana.", marca: "Vencidas" },
        { t: "Pagos realizados muestra lo que ya se pagó.", marca: "Pagos realizados" },
        { t: "Excel baja la lista.", marca: "Excel" },
      ], consejo: "Acá aparecen las compras y los gastos a crédito hasta que se pagan. Lo que se compra al contado no pasa por esta pantalla." },
    ],
  },
  {
    id: "proveedores", grupo: "Gastos y compras", ruta: "/proveedores", titulo: "Cargar y consultar proveedores",
    resumen: "Los datos de a quién le comprás y cómo le pagás.",
    bloques: [
      { img: "proveedores", alt: "Lista de proveedores", pasos: [
        { t: "Buscá por nombre, RUC, vendedor, teléfono o rubro.", marca: "Buscar por nombre, RUC, vendedor, teléfono o rubro…" },
        { t: "Estado de cuenta muestra lo que se le compró y lo que se le debe.", marca: "Estado de cuenta" },
        { t: "Los tres puntos del renglón abren las demás acciones, como editar." },
        { t: "Para sumar uno, tocá Nuevo proveedor.", marca: "Nuevo proveedor" },
      ] },
      { img: "proveedor-nuevo", alt: "Formulario de nuevo proveedor", pasos: [
        { t: "Escribí la razón social. Es lo único obligatorio.", marca: "Razón social *" },
        { t: "Cargá el RUC si lo tenés.", marca: "RUC (opcional)" },
        { t: "Los rubros sirven después para filtrar y buscar.", marca: "Rubros (opcional)" },
        { t: "En Contacto van el teléfono, el correo y el vendedor que te atiende.", marca: "Contacto" },
        { t: "En Condiciones de pago elegís si le pagás al contado o a crédito, y en qué moneda.", marca: "Condiciones de pago" },
        { t: "Tocá Crear proveedor.", marca: "Crear proveedor" },
      ], consejo: "Si tenés muchos para cargar, usá Importar Excel en la lista de proveedores." },
    ],
  },
  {
    id: "compras-roles", grupo: "Gastos y compras", ruta: "/compras/roles", titulo: "Definir quién aprueba, paga y recibe las compras",
    resumen: "Los tres roles del flujo de compra, por usuario.",
    bloques: [
      { img: "compras-roles", alt: "Roles del flujo de compra", pasos: [
        { t: "Cada renglón es un usuario. Buscalo por nombre.", marca: "Buscar usuario…" },
        { t: "Confirma: aprueba o rechaza las solicitudes de compra.", marca: "Confirma" },
        { t: "Paga: confirma el pago de las órdenes.", marca: "Paga" },
        { t: "Recibe: registra la mercadería cuando llega.", marca: "Recibe" },
        { t: "Tildá o destildá la casilla del rol para cada usuario." },
      ], ojo: "El cambio se guarda al tildar. Es una pantalla para administradores: quien no tenga ningún rol puede pedir compras, pero no aprobarlas, pagarlas ni recibirlas." },
    ],
  },
  // ── Reportes ──────────────────────────────────────────────────────────────────────────
  {
    id: "reportes", grupo: "Reportes", ruta: "/reportes", titulo: "Sacar un reporte",
    resumen: "Libros de compras y ventas, estado de cuenta y más.",
    bloques: [
      { img: "reportes", alt: "Pantalla de reportes", pasos: [
        { t: "Tocá el reporte que necesitás.", d: "Están agrupados: Contabilidad, Finanzas y cobranzas, Comercial y atención.", marca: "Libro de Ventas" },
        { t: "Adentro elegís las fechas y lo bajás en Excel." },
      ], consejo: "Si dejás el cursor sobre una tarjeta, te dice qué trae ese reporte." },
    ],
  },

  // ── Personal (RRHH) ───────────────────────────────────────────────────────────────────
  {
    id: "personal-lista", grupo: "Personal", ruta: "/personal", titulo: "Ver al equipo y buscar a un funcionario",
    resumen: "La lista de todo el personal, con su área, su antigüedad y su actividad.",
    bloques: [
      { img: "personal", alt: "Gestión de Personal", pasos: [
        { t: "Arriba ves cuántos funcionarios hay, cuántos activos y cuántos inactivos.", marca: "Funcionarios" },
        { t: "Buscá por nombre, cargo, área o código.", marca: "Buscar por nombre, cargo, área o código…" },
        { t: "Filtrá por estado o por área.", d: "Las pastillas de abajo también filtran por área con un toque.", marca: "Todas las áreas" },
        { t: "Tocá el título de una columna para ordenar la lista.", marca: "Antigüedad" },
        { t: "La columna Actividad resume asistencias, incidencias y reconocimientos de cada uno.", marca: "Actividad" },
        { t: "Tocá un renglón para abrir la ficha del funcionario." },
      ], consejo: "Acá aparecen los mismos usuarios que en Usuarios y accesos. Para sumar a alguien nuevo, primero se crea su usuario." },
    ],
  },
  {
    id: "personal-ficha", grupo: "Personal", ruta: "/personal", titulo: "La ficha del funcionario: datos, contrato y documentos",
    resumen: "Todo lo de una persona en un solo lugar: sus datos, su cargo y sus papeles.",
    bloques: [
      { img: "personal-ficha", alt: "Ficha del funcionario", pasos: [
        { t: "Arriba está el resumen: asistencia, llegadas tardías, incidencias y reconocimientos.", marca: "Llegadas tardías" },
        { t: "Las pestañas separan cada tema.", d: "Datos y contrato, Asistencia, Incidencias, Desempeño, Vacaciones, Documentos e Historial." },
        { t: "En Datos y contrato están sus datos personales, el tipo de contrato, la fecha de ingreso y el cupo de vacaciones." },
        { t: "A la derecha, Información del cargo muestra su área, cargo, supervisor y modalidad.", marca: "Información del cargo" },
        { t: "Tocá Editar para completar lo que falta.", marca: "Editar" },
      ] },
      { img: "personal-editar", alt: "Editar los datos del cargo", pasos: [
        { t: "Poné el código de empleado y el cargo." },
        { t: "Elegí el área, la modalidad y quién es su supervisor." },
        { t: "Indicá cuántos días de vacaciones le corresponden por año.", d: "Ese número es el cupo que se usa en la pestaña Vacaciones." },
        { t: "Tocá Guardar." },
      ], ojo: "El nombre, el correo, el teléfono y el salario no se cambian acá: se editan desde Usuarios y accesos." },
      { img: "personal-ficha", alt: "Documentos del funcionario", pasos: [
        { t: "Tocá Subir documento para guardar un papel de la persona.", d: "Por ejemplo el contrato firmado, la cédula o un certificado.", marca: "Subir documento" },
        { t: "En la pestaña Documentos está la lista completa de lo subido.", marca: "Documentos" },
        { t: "La pestaña Historial junta en una línea de tiempo todo lo que se fue cargando.", marca: "Historial" },
      ] },
    ],
  },
  {
    id: "personal-asistencia", grupo: "Personal", ruta: "/personal", titulo: "Registrar la asistencia",
    resumen: "Marcar cada jornada: presente, llegada tardía, ausencia o permiso.",
    bloques: [
      { img: "personal-asistencia", alt: "Pestaña Asistencia", pasos: [
        { t: "Abrí la ficha del funcionario y entrá a la pestaña Asistencia." },
        { t: "Elegí el mes que querés mirar." },
        { t: "Los cuadros resumen el mes: porcentaje de asistencia, presentes, tardes, ausentes y justificadas.", marca: "% asistencia" },
        { t: "Tocá Registrar para cargar una jornada.", marca: "Registrar" },
      ] },
      { img: "personal-asistencia-nueva", alt: "Registrar una jornada", pasos: [
        { t: "Elegí la fecha." },
        { t: "Elegí el estado de ese día.", d: "Presente, llegada tardía, ausente o con permiso." },
        { t: "Si querés, anotá la hora de entrada y de salida." },
        { t: "Podés agregar una observación." },
        { t: "Tocá Registrar." },
      ], consejo: "Si te equivocaste de mes, cambiá el mes arriba: la lista muestra solo las marcas de ese período." },
    ],
  },
  {
    id: "personal-incidencias", grupo: "Personal", ruta: "/personal", titulo: "Registrar una incidencia o un reconocimiento",
    resumen: "Dejar asentadas llegadas tardías, ausencias, amonestaciones, suspensiones y reconocimientos.",
    bloques: [
      { img: "personal-incidencias", alt: "Pestaña Incidencias", pasos: [
        { t: "Abrí la ficha del funcionario y entrá a la pestaña Incidencias." },
        { t: "Filtrá por tipo, por estado o por período.", d: "De entrada muestra los últimos 12 meses.", marca: "Período" },
        { t: "Tocá Registrar para cargar una nueva.", marca: "Registrar" },
      ] },
      { img: "personal-incidencia-nueva", alt: "Registrar una incidencia", pasos: [
        { t: "Elegí el tipo.", d: "Llegada tardía, ausencia, amonestación, suspensión o reconocimiento." },
        { t: "Elegí la fecha." },
        { t: "Elegí el estado." },
        { t: "Escribí qué pasó, con el detalle que haga falta.", d: "Por ejemplo: Ingreso a las 08:27 (27 min de atraso). Sin descripción no deja registrar." },
        { t: "Tocá Registrar." },
      ], consejo: "Los reconocimientos también van acá. Sirven para que lo bueno quede tan anotado como lo malo." },
    ],
  },
  {
    id: "personal-desempeno", grupo: "Personal", ruta: "/personal", titulo: "Cargar una evaluación de desempeño",
    resumen: "Puntuar a la persona por competencias en cada período.",
    bloques: [
      { img: "personal-desempeno", alt: "Pestaña Desempeño", pasos: [
        { t: "Abrí la ficha del funcionario y entrá a la pestaña Desempeño." },
        { t: "Tocá Nueva evaluación.", marca: "Nueva evaluación" },
      ] },
      { img: "personal-evaluacion-nueva", alt: "Nueva evaluación de desempeño", pasos: [
        { t: "Escribí el período.", d: "Por ejemplo: 2º semestre 2026." },
        { t: "Puntuá cada competencia tocando las estrellas, de 1 a 5.", d: "Vienen cargadas Responsabilidad, Trabajo en equipo, Calidad y Proactividad." },
        { t: "Con Agregar competencia sumás otra; con el tacho la quitás." },
        { t: "Escribí las fortalezas, lo que tiene que mejorar y un comentario general." },
        { t: "Abajo ves el promedio. Tocá Guardar." },
      ] },
    ],
  },
  {
    id: "personal-vacaciones", grupo: "Personal", ruta: "/personal", titulo: "Cargar vacaciones y permisos",
    resumen: "Pedir días, ver cuántos le quedan y seguir la aprobación.",
    bloques: [
      { img: "personal-vacaciones", alt: "Pestaña Vacaciones", pasos: [
        { t: "Abrí la ficha del funcionario y entrá a la pestaña Vacaciones." },
        { t: "Arriba ves el cupo del año, los días aprobados, los gozados y los disponibles.", marca: "Disponibles" },
        { t: "Tocá Nueva solicitud.", marca: "Nueva solicitud" },
      ] },
      { img: "personal-vacacion-nueva", alt: "Nueva solicitud de vacaciones", pasos: [
        { t: "Elegí el tipo.", d: "Vacaciones, permiso o licencia." },
        { t: "Elegí desde y hasta qué día.", d: "Los días se cuentan solos, por días hábiles de lunes a viernes." },
        { t: "Si querés, escribí el motivo." },
        { t: "Tocá Solicitar." },
      ], consejo: "El cupo anual se define en Datos y contrato, con el botón Editar." },
    ],
  },

  // ── Administración ────────────────────────────────────────────────────────────────────
  {
    id: "planes", grupo: "Administración", ruta: "/planes", titulo: "Crear y mantener los planes",
    resumen: "El catálogo de planes y servicios que se le cobran a los clientes.",
    bloques: [
      { img: "planes", alt: "Lista de planes", pasos: [
        { t: "Arriba ves cuántos planes hay, cuántos activos y el total mensual estimado." },
        { t: "Buscá por nombre, código o descripción.", marca: "Buscar por nombre, código, descripción…" },
        { t: "Filtrá por estado o por periodicidad.", marca: "Todas las periodicidades" },
        { t: "Cada renglón muestra el código, el tipo, el precio, cada cuánto se cobra y sus límites.", marca: "Periodicidad" },
        { t: "Al final del renglón podés verlo, editarlo, desactivarlo o eliminarlo." },
        { t: "Tocá Nuevo plan para crear uno.", marca: "Nuevo plan" },
      ] },
      { img: "plan-nuevo", alt: "Nuevo plan", pasos: [
        { t: "Escribí el nombre del plan.", marca: "Nombre del plan *" },
        { t: "Agregá una descripción breve.", marca: "Descripción" },
        { t: "Elegí el tipo de servicio.", d: "Define en qué equipo cae el servicio en Cobranzas y cómo se clasifica el ingreso.", marca: "Tipo de servicio *" },
        { t: "Poné el precio, la moneda y cada cuánto se cobra.", marca: "Precio *" },
      ] },
      { img: "plan-nuevo-2", alt: "Límites del plan", pasos: [
        { t: "Si el plan tiene tope de usuarios, clientes o facturas, cargalo.", d: "Dejándolo en blanco queda ilimitado." },
        { t: "Tocá Guardar plan." },
      ] },
      { img: "plan-ver", alt: "Detalle de un plan", pasos: [
        { t: "Con Ver se abre el detalle del plan, con su precio y sus límites.", marca: "Límites del plan" },
        { t: "Editar cambia sus datos.", marca: "Editar" },
        { t: "Desactivar lo saca de la lista para elegir, sin borrarlo.", marca: "Desactivar" },
      ], ojo: "Eliminar es definitivo. Si el plan ya se usó con algún cliente, conviene desactivarlo en vez de eliminarlo." },
    ],
  },
  {
    id: "configuracion", grupo: "Administración", ruta: "/configuracion", titulo: "El centro de configuración",
    resumen: "Dónde se cambia cada ajuste general del sistema.",
    bloques: [
      { img: "config", alt: "Configuración Global", pasos: [
        { t: "Cada tarjeta es un tema. Tocá Editar para entrar." },
        { t: "Facturación: numeración, condiciones de pago y facturación electrónica.", marca: "Facturación" },
        { t: "Políticas del sistema: descuentos máximos, retención de clientes y límites.", marca: "Políticas del sistema" },
        { t: "Preferencias: moneda, zona horaria, idioma y formato de fecha.", marca: "Preferencias" },
        { t: "Apariencia: el color del sistema para vos.", d: "Es personal: los demás no lo ven.", marca: "Apariencia" },
        { t: "Métricas: las metas comerciales y financieras de los tableros.", marca: "Métricas" },
        { t: "Comisiones: la política base y las escalas por monto.", marca: "Comisiones" },
      ] },
      { img: "config-2", alt: "Más tarjetas de configuración", pasos: [
        { t: "Ayuda en línea: los procesos y políticas que el equipo consulta desde Ayuda." },
        { t: "Tipificaciones: las familias, estados y sub-estados que se usan al tipificar un cliente.", marca: "Tipificaciones" },
        { t: "Plan de Cuentas: las cuentas contables.", marca: "Plan de Cuentas" },
        { t: "Bancos: los bancos que aparecen al registrar un cobro por transferencia.", marca: "Bancos" },
        { t: "Organigrama: los cargos de la empresa y quién reporta a quién.", marca: "Organigrama" },
      ] },
      { img: "config-3", alt: "Configuración del omnicanal y los tableros", pasos: [
        { t: "Más abajo están las vistas del inicio y la configuración de los tableros." },
        { t: "Las tarjetas de Omnicanal manejan los canales, las colas, los flujos, los equipos y los horarios de atención." },
      ], ojo: "Estos ajustes cambian el sistema para todos. Si no estás seguro de un cambio, consultá antes de guardar." },
    ],
  },
  {
    id: "config-facturacion", grupo: "Administración", ruta: "/configuracion/facturacion", titulo: "Configurar la facturación",
    resumen: "Cómo se factura, con qué numeración y con qué condiciones de pago.",
    bloques: [
      { img: "config-facturacion", alt: "Modo de facturación", pasos: [
        { t: "Elegí el modo de facturación.", marca: "Modo de facturación" },
        { t: "Sin factura fiscal: solo registra ventas internas.", marca: "Sin factura fiscal" },
        { t: "Facturación electrónica SIFEN: emite los documentos electrónicos ante la SET.", marca: "Facturación electrónica SIFEN" },
        { t: "Autoimpresor: factura impresa con timbrado autorizado.", marca: "Autoimpresor / factura impresa" },
        { t: "Elegí cómo se imprime por defecto.", d: "PDF A4 para impresoras comunes.", marca: "Tipo de impresión por defecto" },
        { t: "Con Configurar SIFEN se cargan el timbrado, el certificado y el ambiente.", marca: "Configurar SIFEN" },
      ] },
      { img: "config-facturacion-2", alt: "Numeración y condiciones de pago", pasos: [
        { t: "Este interruptor suma el perfil tributario en la ficha de cada cliente.", marca: "Activar gestión tributaria de clientes" },
        { t: "Poné el prefijo de las facturas y desde qué número arrancan.", d: "Abajo ves una vista previa de cómo queda.", marca: "Prefijo de factura" },
        { t: "Indicá a cuántos días vencen las facturas a crédito que no tienen plazo propio.", marca: "Días de vencimiento por defecto" },
        { t: "Indicá el interés mensual que se aplica a lo vencido.", marca: "Interés moratorio" },
      ] },
      { img: "config-facturacion-3", alt: "Guardar la configuración", pasos: [
        { t: "El resumen de abajo muestra cómo queda todo." },
        { t: "Tocá Guardar configuración." },
      ], ojo: "Los cambios se aplican enseguida en todo el sistema. Cambiar el modo de facturación o la numeración afecta a las próximas facturas de todos." },
    ],
  },
  {
    id: "equipos-supervision", grupo: "Administración", ruta: "/configuracion/omnicanal-equipos", titulo: "Definir qué supervisor ve a qué agentes",
    resumen: "Armar los equipos del chat: cada supervisor con sus agentes.",
    bloques: [
      { img: "equipos-supervision", alt: "Equipos y supervisión omnicanal", pasos: [
        { t: "Elegí el supervisor.", d: "Solo aparecen los usuarios con nivel Supervisor." },
        { t: "Elegí el agente que va a tener a cargo.", d: "Solo aparecen los usuarios con nivel Usuario que ya están en alguna cola." },
        { t: "Tocá Asignar agente al supervisor.", marca: "Asignar agente al supervisor" },
        { t: "Abajo queda el equipo de cada supervisor. Con Quitar sacás a un agente.", marca: "Equipo por supervisor" },
      ], consejo: "El supervisor ve las conversaciones, el historial y el monitoreo solo de los agentes que tiene asignados acá." },
      { img: "equipos-supervision", alt: "Colas y enrutamiento", pasos: [
        { t: "Si un agente no aparece en la lista, todavía no está en ninguna cola.", d: "Se lo agrega desde Colas y enrutamiento.", marca: "Colas y enrutamiento" },
      ] },
    ],
  },

  // ── Equipo ────────────────────────────────────────────────────────────────────────────
  {
    id: "usuario-nuevo", grupo: "Equipo", ruta: "/usuarios", titulo: "Crear un usuario",
    resumen: "Darle acceso al sistema a alguien del equipo.",
    bloques: [
      { img: "usuarios", alt: "Lista de usuarios", pasos: [
        { t: "Tocá Nuevo usuario.", marca: "Nuevo usuario" },
      ] },
      { img: "usuario-nuevo", alt: "Formulario para crear un usuario", pasos: [
        { t: "Escribí el nombre completo.", marca: "Ej: JUAN PÉREZ" },
        { t: "Escribí su correo.", d: "Con ese correo va a entrar al sistema.", marca: "usuario@empresa.com" },
        { t: "Más abajo, elegí el nivel de acceso.", d: "Usuario, Supervisor o Administrador.", marca: "Nivel de acceso" },
        { t: "Al final, poné una contraseña de al menos 6 caracteres y tocá Guardar usuario." },
      ], ojo: "Administrador ve y puede cambiar todo. Dalo solo a quien de verdad lo necesita." },
    ],
  },
  {
    id: "usuario-editar", grupo: "Equipo", ruta: "/usuarios", titulo: "Cambiar los accesos de un usuario",
    resumen: "Cambiar su nivel, sus marcas, su contraseña, o darlo de baja.",
    bloques: [
      { img: "usuarios", alt: "Lista de usuarios", pasos: [
        { t: "Buscá a la persona.", marca: "Buscar por nombre, email, teléfono o rol…" },
        { t: "Al final de su renglón, tocá Ver para mirar sus datos o Editar para cambiarlos." },
      ] },
      { img: "usuario-ver", alt: "Detalle del usuario", pasos: [
        { t: "Ves sus datos personales y laborales.", marca: "Datos personales" },
        { t: "Con Editar pasás a cambiarlos.", marca: "Editar" },
        { t: "Dar de baja le corta el acceso al sistema.", marca: "Dar de baja" },
      ], ojo: "Dar de baja a alguien le impide entrar. Hacelo cuando la persona deja de trabajar en la empresa." },
      { img: "usuario-accesos", alt: "Accesos del sistema", pasos: [
        { t: "Elegí el nivel de acceso.", d: "Usuario, Supervisor o Administrador.", marca: "Nivel de acceso" },
        { t: "Elegí su área.", marca: "Área" },
        { t: "Es QA: lo habilita para el control de calidad." },
        { t: "Es técnico: aparece para elegirlo como técnico de un proyecto." },
        { t: "Es project manager: aparece para elegirlo como PM." },
        { t: "Avisarle de todas las entregas: recibe un aviso cada vez que se entrega un proyecto." },
      ] },
      { img: "usuario-accesos-2", alt: "Contraseña y omnicanal", pasos: [
        { t: "Para cambiarle la contraseña, escribila dos veces y tocá Actualizar contraseña.", d: "Mínimo 6 caracteres." },
        { t: "Tildá Habilitar como agente omnicanal si va a atender chats." },
        { t: "Tocá Guardar cambios." },
      ] },
    ],
  },
  {
    id: "organigrama", grupo: "Equipo", ruta: "/organigrama", titulo: "Ver el organigrama",
    resumen: "Quién ocupa cada cargo y a quién reporta.",
    bloques: [
      { img: "organigrama", alt: "Organigrama de la empresa", pasos: [
        { t: "Cada tarjeta es un cargo, con la persona que lo ocupa." },
        { t: "Las líneas muestran a quién reporta cada uno." },
        { t: "Si no entra en la pantalla, corré el dibujo hacia los costados." },
      ], consejo: "Los cargos se cargan y se ordenan desde Administración, Configuración, tarjeta Organigrama." },
    ],
  },
  {
    id: "guardias", grupo: "Equipo", ruta: "/dashboard/guardias", titulo: "Cargar las guardias",
    resumen: "Quién queda de turno cada semana.",
    bloques: [
      { img: "guardias", alt: "Guardias de la semana", pasos: [
        { t: "Cada bloque es una semana.", marca: "Guardias de la semana" },
        { t: "Elegí el PM de guardia, el soporte principal y el suplente." },
        { t: "Si hace falta, dejá una nota para el equipo.", d: "Por ejemplo: feriado el viernes." },
        { t: "Tocá Guardar en esa semana.", marca: "Guardar" },
      ], consejo: "Todo el equipo ve quién está de guardia con el botón Guardias, arriba a la derecha." },
    ],
  },
  {
    id: "chat-interno", grupo: "Equipo", ruta: "/dashboard/chat-interno", titulo: "Hablar con el equipo por el chat interno",
    resumen: "Mensajes directos y grupos entre compañeros, sin salir del sistema.",
    bloques: [
      { img: "chat-interno", alt: "Chat interno", pasos: [
        { t: "A la izquierda están tus conversaciones. Tocá una para abrirla." },
        { t: "Buscá a una persona o una conversación por nombre.", marca: "Buscar persona o conversación" },
        { t: "Con el + armás un grupo.", marca: "Nuevo grupo" },
        { t: "Escribí abajo. Con @ mencionás a alguien.", marca: "Escribí @ para mencionar a alguien" },
        { t: "Al lado tenés el clip para adjuntar, los emojis y el micrófono para un audio.", marca: "Adjuntar" },
      ] },
      { img: "chat-interno", alt: "Herramientas del chat interno", pasos: [
        { t: "La lupa busca dentro de la conversación.", marca: "Buscar mensajes" },
        { t: "La estrella muestra los mensajes que destacaste.", marca: "Mensajes destacados" },
        { t: "El último botón abre los archivos y links que se mandaron en ese chat.", marca: "Archivos y enlaces del chat" },
      ], consejo: "Lo que tiene que ver con un cliente o un proyecto conviene dejarlo en los comentarios del proyecto o del ticket: ahí lo ve el que lo tome después." },
    ],
  },
];
