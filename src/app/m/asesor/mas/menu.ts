import { canAccessSidebarSlug } from "@/lib/modulos/route-slug-map";
import { MODULO_QUE_HABILITA, puedeVerPropuestas } from "@/lib/propuestas/acceso";

export type ItemMas = { slug: string; label: string; href: string };
export type FamiliaMas = { titulo: string; items: ItemMas[] };

/** Mismas familias, nombres y permisos que el menú de la web (`Sidebar.tsx`). */
const FAMILIAS: FamiliaMas[] = [
  { titulo: "Inicio", items: [{ slug: "dashboard", label: "Dashboard", href: "/" }] },
  {
    titulo: "Comercial",
    items: [
      { slug: "clientes", label: "Clientes", href: "/clientes" },
      { slug: "ventas", label: "Presupuestos", href: "/ventas/presupuestos" },
      { slug: "ventas", label: "Pedidos", href: "/ventas/pedidos" },
      { slug: "ventas", label: "Seguimiento de ventas", href: "/ventas/seguimiento" },
      { slug: "pedidos", label: "Pedidos de venta", href: "/pedidos" },
      { slug: "ventas", label: "Pedidos web", href: "/pedidos-web" },
      { slug: "crm", label: "CRM Funnel", href: "/crm" },
      { slug: "gestion-clientes", label: "Gestión Clientes", href: "/gestion-clientes" },
      { slug: "propuestas", label: "Propuestas", href: "/propuestas" },
      { slug: "comisiones", label: "Comisiones", href: "/comisiones" },
      { slug: "planes", label: "Planes", href: "/planes" },
      { slug: "agenda", label: "Agenda", href: "/dashboard/agenda" },
      { slug: "proyectos", label: "Proyectos", href: "/dashboard/proyectos" },
      { slug: "qa_center", label: "QA Center", href: "/dashboard/qa-center" },
      { slug: "tableros", label: "Tableros", href: "/dashboard/tableros" },
    ],
  },
  {
    titulo: "Finanzas",
    items: [
      { slug: "ventas", label: "Caja", href: "/caja/nueva" },
      { slug: "ventas", label: "Turnos y arqueo", href: "/caja/turnos" },
      { slug: "ventas", label: "Órdenes de venta", href: "/caja" },
      { slug: "ventas", label: "Deliverys", href: "/ventas/deliverys" },
      { slug: "ventas", label: "Factura manual", href: "/ventas" },
      { slug: "cobranzas", label: "Cobranzas", href: "/cobranzas" },
      { slug: "pagos", label: "Pagos", href: "/pagos" },
      { slug: "gastos", label: "Gastos", href: "/gastos" },
      { slug: "compras", label: "Compras", href: "/compras" },
      { slug: "compras", label: "Pagos a proveedores", href: "/compras/pagos" },
      { slug: "compras", label: "Proveedores", href: "/proveedores" },
      { slug: "notas_credito", label: "Notas de crédito", href: "/notas-credito" },
      { slug: "reportes", label: "Reportes", href: "/reportes" },
    ],
  },
  {
    titulo: "Operaciones",
    items: [
      { slug: "inventario", label: "Inventario", href: "/inventario" },
      { slug: "inventario", label: "Movimientos", href: "/inventario/movimientos" },
      { slug: "inventario", label: "Ajustes y pérdidas", href: "/inventario/ajustes" },
      { slug: "inventario", label: "Traslados", href: "/inventario/traslados" },
      { slug: "inventario", label: "Depósitos", href: "/inventario/depositos" },
      { slug: "inventario", label: "Categorías", href: "/inventario/categorias" },
      { slug: "proyectos", label: "Producción", href: "/dashboard/produccion" },
    ],
  },
  {
    titulo: "Omnicanal",
    items: [
      { slug: "conversaciones", label: "Conversaciones", href: "/dashboard/conversaciones" },
      { slug: "conversaciones-finalizadas", label: "Finalizadas", href: "/dashboard/conversaciones-finalizadas" },
      { slug: "monitoreo", label: "Monitoreo", href: "/dashboard/monitoreo" },
      { slug: "historial-omnicanal", label: "Historial omnicanal", href: "/dashboard/historial-omnicanal" },
      { slug: "campanas", label: "Campañas", href: "/dashboard/campanas" },
      { slug: "etiquetas", label: "Etiquetas", href: "/dashboard/etiquetas" },
      { slug: "chat_interno", label: "Chat interno", href: "/m/asesor/chat-interno" },
    ],
  },
  {
    titulo: "Soporte",
    items: [
      { slug: "soporte", label: "Tickets", href: "/dashboard/soporte/tickets" },
      { slug: "soporte", label: "Neurita", href: "/dashboard/soporte/neurita" },
    ],
  },
  {
    titulo: "RRHH",
    items: [
      { slug: "personal", label: "Gestión de Personal", href: "/personal" },
      { slug: "usuarios", label: "Usuarios y accesos", href: "/usuarios" },
      { slug: "guardias", label: "Guardias", href: "/dashboard/guardias" },
      { slug: "organigrama", label: "Organigrama", href: "/organigrama" },
    ],
  },
  {
    titulo: "Marketing",
    items: [
      { slug: "marketing", label: "Marketing Legacy", href: "/marketing" },
      { slug: "marketing_ops", label: "Marketing Ops", href: "/dashboard/marketing-ops" },
      { slug: "sorteos", label: "Sorteos", href: "/sorteos" },
      { slug: "sorteos", label: "Tickets / Comprobantes", href: "/sorteos/tickets" },
    ],
  },
  { titulo: "Administración", items: [{ slug: "configuracion", label: "Configuración", href: "/configuracion" }] },
];

export function familiasVisibles(slugs: Set<string>, email: string | null): FamiliaMas[] {
  const visible = ({ slug }: ItemMas) => {
    // Igual que en la web: QA Center se muestra siempre y el servidor decide si se entra.
    if (slug === "qa_center") return true;
    if (slug === "propuestas") {
      return puedeVerPropuestas(email) || canAccessSidebarSlug(MODULO_QUE_HABILITA, slugs, false);
    }
    return canAccessSidebarSlug(slug, slugs, false);
  };
  return FAMILIAS.map((f) => ({ ...f, items: f.items.filter(visible) })).filter((f) => f.items.length > 0);
}
