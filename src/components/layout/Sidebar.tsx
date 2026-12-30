"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Users,
  FileText,
  Settings,
  ShieldCheck,
  Headphones,
  UserCog,
  Building2,
  ChevronDown,
  ChevronRight,
  Star,
  Handshake,
  ChevronsLeft,
  ChevronsRight,
  Wallet,
  Coins,
  WalletCards,
  IdCard,
  Headset,
  LayoutGrid,
  Search,
  Receipt,
  Banknote,
  Megaphone,
  Ticket,
  SendHorizontal,
  MessageCircle,
  History,
  Activity,
  Gauge,
  MessagesSquare,
  ScrollText,
  ListChecks,
  FolderKanban,
  Factory,
  Percent,
  Tags,
  CalendarDays,
  BarChart3,
  HandCoins,
  ServerCog,
  Network,
  Briefcase,
  Landmark,
  LifeBuoy,
  Bot,
  ClipboardList,
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import { getCurrentUser } from "@/lib/auth";
import { isBootstrapSuperAdminEmail } from "@/lib/auth/super-admin-bootstrap-email";
import { puedeEntrarAlPanelControl } from "@/lib/infra/acceso-panel-control";
import { supabase } from "@/lib/supabase";
import type { ModuloEmpresa } from "@/lib/empresas/actions";
import { favDeRuta, toggleFavorito, useFavoritos } from "@/lib/favorites";
import { canAccessSidebarSlug } from "@/lib/modulos/route-slug-map";
import { useBoot } from "@/components/BootContext";
import { hrefFamilia, publicarMenuVisible, type FamiliaMenu } from "@/lib/menu/menu-visible-store";
import { MODULO_QUE_HABILITA, puedeVerPropuestas } from "@/lib/propuestas/acceso";
import { useChatNoLeidos } from "@/lib/chat-interno/no-leidos-store";

const RUTA_CHAT_INTERNO = "/dashboard/chat-interno";

/** El número rojo de mensajes sin leer del chat interno (nada si no hay). */
function ChatNoLeidosPastilla({ className = "" }: { className?: string }) {
  const n = useChatNoLeidos();
  if (n <= 0) return null;
  return (
    <span
      aria-label={`${n} mensajes sin leer`}
      className={`inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 px-1.5 text-[11px] font-bold leading-none text-white shadow-[0_0_0_2px_rgba(0,0,0,0.12)] ${className}`}
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

/** Punto rojo sobre el ícono, para el menú angosto (sin lugar para el número). */
function ChatNoLeidosPunto() {
  const n = useChatNoLeidos();
  if (n <= 0) return null;
  return (
    <span
      aria-label={`${n} mensajes sin leer`}
      className="absolute right-3 top-2 h-2.5 w-2.5 rounded-full bg-rose-600 ring-2 ring-[color:var(--zentra-sidebar)]"
    />
  );
}

type MenuItem = {
  key: string;
  slug: string;
  label: string;
  href: string;
  /** `strokeWidth` para poder afinar el trazo, como el menú de 2.0. */
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  children?: { label: string; href: string; exactMatch?: boolean }[];
  showWhen?: string;
};

function menuChildPathActive(path: string, childHref: string, exactMatch?: boolean): boolean {
  if (path === childHref) return true;
  if (exactMatch) return false;
  // Pedidos vive en Comercial aunque su ruta cuelgue de /ventas: que no marque también Finanzas.
  if (childHref === "/ventas" && (path.startsWith("/ventas/pedidos") || path.startsWith("/ventas/presupuestos"))) return false;
  return path.startsWith(`${childHref}/`);
}

/** Normaliza texto para búsqueda en el menú (sin acentos, minúsculas). */
function normalizeMenuSearch(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

function menuItemMatchesQuery(item: MenuItem, queryRaw: string): boolean {
  const q = normalizeMenuSearch(queryRaw);
  if (!q) return true;
  if (normalizeMenuSearch(item.label).includes(q)) return true;
  return item.children?.some((c) => normalizeMenuSearch(c.label).includes(q)) ?? false;
}

function menuSearchTextMatches(texto: string, queryRaw: string): boolean {
  const q = normalizeMenuSearch(queryRaw);
  return !q || normalizeMenuSearch(texto).includes(q);
}

function adminEmpresasMatchesQuery(queryRaw: string): boolean {
  const q = normalizeMenuSearch(queryRaw);
  if (!q) return true;
  const label = normalizeMenuSearch("Admin Empresas");
  return label.includes(q) || normalizeMenuSearch("empresas").includes(q);
}

const MENU_STRUCTURE: MenuItem[] = [
  { key: "dashboard", slug: "dashboard", label: "Dashboard", href: "/", icon: LayoutGrid },
  { key: "reportes", slug: "reportes", label: "Reportes", href: "/reportes", icon: BarChart3 },
  {
    key: "conversaciones",
    slug: "conversaciones",
    label: "Conversaciones",
    href: "/dashboard/conversaciones",
    icon: MessagesSquare,
    children: [
      { label: "Conversaciones", href: "/dashboard/conversaciones", exactMatch: true },
      { label: "Nora", href: "/dashboard/conversaciones/bot-atc", exactMatch: true },
      { label: "Configuración de Nora", href: "/dashboard/conversaciones/bot-atc/configuracion", exactMatch: true },
    ],
  },
  {
    key: "historial-omnicanal",
    slug: "historial-omnicanal",
    label: "Historial omnicanal",
    href: "/dashboard/historial-omnicanal",
    icon: History,
  },
  {
    key: "conversaciones-finalizadas",
    slug: "conversaciones-finalizadas",
    label: "Finalizadas",
    href: "/dashboard/conversaciones-finalizadas",
    icon: ListChecks,
  },
  {
    key: "monitoreo",
    slug: "monitoreo",
    label: "Monitoreo",
    href: "/dashboard/monitoreo",
    icon: Activity,
  },
  { key: "ventas", slug: "ventas", label: "Caja", href: "/caja/nueva", icon: Wallet, children: [
    { label: "Vender", href: "/caja/nueva" },
    { label: "Turnos y arqueo", href: "/caja/turnos" },
    { label: "Órdenes de venta", href: "/caja" },
    { label: "Deliverys", href: "/ventas/deliverys" },
    { label: "Factura manual", href: "/ventas" },
  ]},
  { key: "inventario", slug: "inventario", label: "Inventario", href: "/inventario", icon: Package, children: [
    { label: "Productos", href: "/inventario" },
    { label: "Movimientos", href: "/inventario/movimientos" },
    { label: "Ajustes y pérdidas", href: "/inventario/ajustes" },
    { label: "Traslados", href: "/inventario/traslados" },
    { label: "Depósitos", href: "/inventario/depositos" },
    { label: "Categorías", href: "/inventario/categorias" },
  ]},
  { key: "clientes", slug: "clientes", label: "Clientes", href: "/clientes", icon: Users },
  // Bandeja de pedidos (web + sistema): se muestra en Comercial, pero conserva el permiso de Ventas.
  // La key es la de `favDeRuta` para que siga marcada a quien ya la tenía en Favoritos.
  // Presupuestos de venta: el paso (opcional) anterior al pedido. Mismo permiso que Ventas.
  { key: favDeRuta("/ventas/presupuestos"), slug: "ventas", label: "Presupuestos", href: "/ventas/presupuestos", icon: FileText },
  { key: favDeRuta("/ventas/pedidos"), slug: "ventas", label: "Pedidos", href: "/ventas/pedidos", icon: ClipboardList },
  { key: "pedidos", slug: "pedidos", label: "Pedidos de venta", href: "/pedidos", icon: ClipboardList },
  // Usa el permiso de Ventas: "pedidos_web" no existe como módulo en la base y así no lo veía nadie.
  { key: "pedidos_web", slug: "ventas", label: "Pedidos web", href: "/pedidos-web", icon: ShoppingCart },
  {
    key: "compras",
    slug: "compras",
    label: "Compras",
    href: "/compras",
    icon: WalletCards,
    children: [
      // 2-en-1 estilo Ferretería/Zentra: Compras y Órdenes de compra son pestañas de /compras.
      { label: "Compras", href: "/compras" },
      { label: "Pagos a proveedores", href: "/compras/pagos" },
      { label: "Proveedores", href: "/proveedores" },
    ],
  },
  { key: "gastos", slug: "gastos", label: "Gastos", href: "/gastos", icon: Receipt },
  { key: "pagos", slug: "pagos", label: "Pagos", href: "/pagos", icon: Banknote },
  { key: "cobranzas", slug: "cobranzas", label: "Cobranzas", href: "/cobranzas", icon: Coins },
  { key: "comisiones", slug: "comisiones", label: "Comisiones", href: "/comisiones", icon: Percent },
  {
    key: "notas_credito",
    slug: "notas_credito",
    label: "Notas de crédito",
    href: "/notas-credito",
    icon: ScrollText,
  },
  { key: "personal", slug: "personal", label: "Gestión de Personal", href: "/personal", icon: IdCard },
  { key: "usuarios", slug: "usuarios", label: "Usuarios y accesos", href: "/usuarios", icon: UserCog },
  {
    // Soporte: la visibilidad la da el módulo, pero el permiso real es de rol
    // (`puedeUsarSoporte`) y lo vuelven a verificar el layout y cada API.
    key: "soporte",
    slug: "soporte",
    label: "Soporte",
    href: "/dashboard/soporte/tickets",
    icon: Headset,
    children: [
      { label: "Dashboard", href: "/dashboard/soporte", exactMatch: true },
      { label: "Tickets", href: "/dashboard/soporte/tickets", exactMatch: true },
      { label: "Neurita", href: "/dashboard/soporte/neurita", exactMatch: true },
      { label: "Configuración", href: "/dashboard/soporte/configuracion" },
    ],
  },
  {
    key: "guardias",
    slug: "guardias",
    label: "Guardias",
    href: "/dashboard/guardias",
    icon: ShieldCheck,
  },
  {
    key: "configuracion",
    slug: "configuracion",
    label: "Configuración",
    href: "/configuracion",
    icon: Settings,
    children: [
      { label: "Facturación", href: "/configuracion/facturacion" },
      { label: "Equipos y supervisión", href: "/configuracion/omnicanal-equipos" },
      { label: "Roles del flujo de compra", href: "/compras/roles" },
    ],
  },
  { key: "organigrama", slug: "organigrama", label: "Organigrama", href: "/organigrama", icon: Network },
  { key: "planes", slug: "planes", label: "Planes", href: "/planes", icon: FileText },
  { key: "gestion-clientes", slug: "gestion-clientes", label: "Gestión Clientes", href: "/gestion-clientes", icon: Users },
  { key: "crm", slug: "crm", label: "CRM Funnel", href: "/crm", icon: Handshake },
  // Propuestas: no es un módulo de empresa; lo ve quien tiene CRM Funnel (ver lib/propuestas/acceso).
  { key: "propuestas", slug: "propuestas", label: "Propuestas", href: "/propuestas", icon: ScrollText },
  { key: "marketing", slug: "marketing", label: "Marketing Legacy", href: "/marketing", icon: Megaphone },
  { key: "marketing_ops", slug: "marketing_ops", label: "Marketing Ops", href: "/dashboard/marketing-ops", icon: Megaphone },
  {
    key: "campanas",
    slug: "campanas",
    label: "Campañas",
    href: "/dashboard/campanas",
    icon: SendHorizontal,
  },
  {
    // Chat interno del equipo. Módulo RESTRINGIDO: en prueba, sólo para quien
    // tenga la concesión explícita en `usuario_modulos`.
    key: "chat_interno",
    slug: "chat_interno",
    label: "Chat interno",
    href: "/dashboard/chat-interno",
    icon: MessageCircle,
  },
  {
    // Tableros: módulo RESTRINGIDO (ver `lib/modulos/modulos-restringidos.ts`).
    // Sólo lo ve quien tenga una fila explícita en `usuario_modulos`, ni siquiera
    // los otros administradores de la empresa. Esconder el ítem no es el
    // permiso: el gate real lo aplican el resolver de módulos y la API.
    key: "tableros",
    slug: "tableros",
    label: "Tableros",
    href: "/dashboard/tableros",
    icon: Gauge,
  },
  {
    key: "proyectos",
    slug: "proyectos",
    label: "Proyectos",
    href: "/dashboard/proyectos",
    icon: FolderKanban,
  },
  {
    // Reporte gerencial de producción. Reusa el permiso del módulo Proyectos (slug),
    // key propia y única. El gate fino (gerencia/admin) lo aplica la API.
    key: "produccion",
    slug: "proyectos",
    label: "Producción",
    href: "/dashboard/produccion",
    icon: Factory,
  },
  {
    key: "agenda",
    slug: "agenda",
    label: "Agenda",
    href: "/dashboard/agenda",
    icon: CalendarDays,
  },
  {
    key: "sorteos",
    slug: "sorteos",
    label: "Sorteos",
    href: "/sorteos",
    icon: Ticket,
    children: [{ label: "Tickets / Comprobantes", href: "/sorteos/tickets", exactMatch: true }],
  },
  {
    key: "etiquetas",
    slug: "etiquetas",
    label: "Etiquetas",
    href: "/dashboard/etiquetas",
    icon: Tags,
  },
  {
    key: "qa_center",
    slug: "qa_center",
    label: "QA Center",
    href: "/dashboard/qa-center",
    icon: ShieldCheck,
    children: [
      { label: "Proyectos", href: "/dashboard/qa-center", exactMatch: true },
      { label: "Resultados", href: "/dashboard/qa-center/resultados" },
      { label: "Historial", href: "/dashboard/qa-center/historial" },
      { label: "Entregados", href: "/dashboard/qa-center/entregados" },
    ],
  },
  {
    // Panel de Control: NO se rige por módulos de empresa. Se muestra sólo a
    // los correos de `acceso-panel-control` — ni siquiera a los otros super
    // admins (ver `esItemVisible` más abajo). El permiso real lo aplican la
    // página y `/api/infra-health` en el servidor.
    key: "panel_control",
    slug: "panel_control",
    label: "Panel de Control",
    href: "/dashboard/panel-control",
    icon: ServerCog,
  },
];

/**
 * Agrupamiento VISUAL del menú por familias. Solo reordena el render: no cambia
 * slugs, rutas, permisos ni `MENU_STRUCTURE`. Cada entrada referencia `MenuItem.key`
 * de ítems que YA existen en esta instancia. Cualquier ítem accesible no listado
 * acá cae automáticamente en la familia "Otros" (red de seguridad: nada se oculta).
 */
/**
 * Soporte: PM, QA y Desarrollo no ven Dashboard ni Configuración. Se consulta
 * una vez por sesión de la pestaña; el permiso real lo vuelve a decidir cada API.
 */
let accesoSoporte: Promise<{ dashboard: boolean; configuracion: boolean } | null> | null = null;
function useOcultosSoporte(activo: boolean): Set<string> {
  const [ocultos, setOcultos] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    accesoSoporte ??= fetchWithSupabaseSession("/api/soporte/acceso", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { success?: boolean; data?: { dashboard: boolean; configuracion: boolean } }) => (j?.success && j.data ? j.data : null))
      .catch(() => null);
    void accesoSoporte.then((a) => {
      if (!vivo || !a) return;
      const s = new Set<string>();
      if (!a.dashboard) s.add("/dashboard/soporte");
      if (!a.configuracion) s.add("/dashboard/soporte/configuracion");
      setOcultos(s);
    });
    return () => {
      vivo = false;
    };
  }, [activo]);
  return ocultos;
}

type IconoMenu = React.ComponentType<{ className?: string; strokeWidth?: number }>;

/**
 * El menú lateral muestra UN renglón por familia (como el ERP 2.0): cada renglón
 * abre su portada (`/panel/<id>`) con una tarjeta por pantalla. "Inicio" no tiene
 * portada: entra directo al Dashboard.
 */
/**
 * Pantallas de adentro con ícono propio cuando van a Favoritos. Sin esto heredan el del módulo
 * (Neurita salía con el auricular de Soporte); Neurita lleva su robot, el mismo de su avatar.
 */
const ICONO_DE_RUTA: Record<string, IconoMenu> = {
  "/dashboard/soporte/neurita": Bot,
};

const MENU_FAMILIES: { id: string; title: string; icon: IconoMenu; itemKeys: string[] }[] = [
  { id: "inicio", title: "Inicio", icon: LayoutGrid, itemKeys: ["dashboard"] },
  {
    id: "comercial",
    title: "Comercial",
    icon: Briefcase,
    itemKeys: ["clientes", favDeRuta("/ventas/presupuestos"), favDeRuta("/ventas/pedidos"), "pedidos", "pedidos_web", "crm", "gestion-clientes", "propuestas", "comisiones", "planes", "agenda", "proyectos", "qa_center", "tableros"],
  },
  {
    id: "finanzas",
    title: "Finanzas",
    icon: Landmark,
    itemKeys: ["ventas", "cobranzas", "pagos", "gastos", "compras", "notas_credito", "reportes"],
  },
  { id: "operaciones", title: "Operaciones", icon: Package, itemKeys: ["inventario", "produccion"] },
  {
    id: "omnicanal",
    title: "Omnicanal",
    icon: MessagesSquare,
    itemKeys: [
      "conversaciones",
      "conversaciones-finalizadas",
      "monitoreo",
      "historial-omnicanal",
      "campanas",
      "etiquetas",
      "chat_interno",
    ],
  },
  { id: "soporte", title: "Soporte", icon: LifeBuoy, itemKeys: ["soporte"] },
  { id: "rrhh", title: "RRHH", icon: IdCard, itemKeys: ["personal", "usuarios", "guardias", "organigrama"] },
  {
    id: "marketing",
    title: "Marketing",
    icon: Megaphone,
    itemKeys: ["marketing", "marketing_ops", "sorteos"],
  },
  { id: "administracion", title: "Administración", icon: Settings, itemKeys: ["configuracion", "panel_control"] },
];

/**
 * Las pantallas de un ítem para su portada: un ítem con submenú aporta una
 * tarjeta por hijo (más la del propio ítem si su ruta no es la de ningún hijo).
 */
function pantallasDeItem(item: MenuItem, ocultos: Set<string>): { label: string; href: string; fav: string }[] {
  if (!item.children?.length) return [{ label: item.label, href: item.href, fav: item.key }];
  // QA Center se muestra como UNA sola tarjeta en la portada aunque tenga
  // sub-pantallas (Resultados, Historial, Entregados). La navegación entre
  // ellas vive en el nav horizontal del propio QA Center, no en la portada
  // de Comercial. Así evitamos tener 4 tarjetas iguales para QA.
  if (item.key === "qa_center") return [{ label: item.label, href: item.href, fav: item.key }];
  const hijos = item.children
    .filter((c) => !ocultos.has(c.href))
    .map((c) => ({ label: c.label, href: c.href, fav: favDeRuta(c.href) }));
  const propia = item.children.some((c) => c.href === item.href)
    ? []
    : [{ label: item.label, href: item.href, fav: item.key }];
  return [...propia, ...hijos];
}

/**
 * ¿Se muestra este ítem? Para todos vale el permiso de módulo; "Panel de
 * Control" es la excepción: no es un módulo de empresa, lo ven los
 * administradores del ERP, los desarrolladores y los correos habilitados a mano. Esconder el ítem no
 * es el permiso — la página y la API lo vuelven a comprobar en el servidor.
 */
function esItemVisible(
  item: MenuItem,
  access: (slug: string) => boolean,
  email: string | null,
  rol: string | null,
  esTecnico: boolean,
  esSuperAdmin: boolean
): boolean {
  if (item.key === "panel_control") {
    return esSuperAdmin || puedeEntrarAlPanelControl(email, rol, esTecnico);
  }
  if (item.key === "propuestas") return puedeVerPropuestas(email) || access(MODULO_QUE_HABILITA);
  // QA Center es herramienta interna de Neura: siempre visible en el
  // sidebar (sin gate por módulo ni rol). El acceso real lo aplica el
  // server con `resolveQaAccess` en `/dashboard/qa-center/*` y devuelve
  // 404 si no corresponde. Así el creador del QA puede programarlo sin
  // depender de qué rol/módulo tenga cargado en la empresa.
  if (item.key === "qa_center") return true;
  return access(item.slug);
}

function modulosSyntheticFromMenu(): ModuloEmpresa[] {
  // Panel de Control queda afuera: no es un módulo de empresa y su visibilidad
  // no depende de ser super admin, sino del correo habilitado.
  return MENU_STRUCTURE.filter((item) => item.key !== "panel_control" && item.key !== "propuestas").map((item) => ({
    id: item.slug,
    nombre: item.label,
    slug: item.slug,
  }));
}

function NavItem({
  item,
  itemId,
  isActive,
  isFavorito,
  onToggleFavorito,
  hasAccess,
  collapsed,
  expanded,
  onToggleExpand,
}: {
  item: MenuItem;
  itemId: string;
  isActive: boolean;
  isFavorito: boolean;
  onToggleFavorito: (id: string) => void;
  hasAccess: boolean;
  collapsed: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
}) {
  const Icon = item.icon;
  const p = usePathname() ?? "";
  const ocultosSoporte = useOcultosSoporte(item.key === "soporte" && hasAccess);

  if (!hasAccess) return null;

  const hijos = item.children?.filter((c) => !ocultosSoporte.has(c.href));
  const childActive = hijos?.some((c) => menuChildPathActive(p, c.href, c.exactMatch));

  if (item.children) {
    const active = isActive || !!childActive;
    return (
      <div className="space-y-0.5">
        <div
          className={`group/parent relative flex items-center gap-0.5 rounded-xl text-[15px] transition-all ${
            active
              ? "bg-white/[0.10] text-white"
              : "text-slate-300 hover:bg-white/[0.05] hover:text-white"
          }`}
        >

          <Link
            href={item.href}
            className={`flex min-w-0 flex-1 items-center gap-3.5 px-3 py-3 ${active ? "font-semibold" : "font-medium"}`}
            title={item.label}
          >
            <Icon
              strokeWidth={1.75}
              className={`h-5 w-5 shrink-0 transition-colors ${
                active ? "text-white" : "text-slate-400 group-hover/parent:text-slate-200"
              }`}
            />
            {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
          </Link>
          {!collapsed && (
            <>
              <button
                type="button"
                onClick={() => onToggleFavorito(itemId)}
                className={`shrink-0 rounded-md p-1 transition-colors ${
                  isFavorito
                    ? "text-[rgb(var(--estrella-rgb))]"
                    : "text-slate-500 opacity-0 hover:text-[rgb(var(--estrella-rgb))] group-hover/parent:opacity-100"
                }`}
                aria-label="Favorito"
              >
                <Star className={`h-3.5 w-3.5 ${isFavorito ? "fill-current" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => onToggleExpand()}
                className="mr-1.5 shrink-0 rounded-md p-1 text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-[#7DCFD2]"
                aria-expanded={expanded}
                aria-label={expanded ? "Contraer submenú" : "Expandir submenú"}
              >
                {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
            </>
          )}
        </div>
        <AnimatePresence>
          {expanded && !collapsed && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="overflow-hidden"
            >
              <div className="relative ml-6 mt-1 space-y-0.5 border-l border-white/[0.08] pl-3">
                {(hijos ?? []).map((c) => {
                  const childActive2 = menuChildPathActive(p, c.href, c.exactMatch);
                  return (
                    <Link
                      key={c.href}
                      href={c.href}
                      className={`relative block rounded-lg px-3 py-1.5 text-[13px] transition-all ${
                        childActive2
                          ? "bg-[#7DCFD2]/14 font-medium text-white"
                          : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"
                      }`}
                    >
                      {childActive2 ? (
                        <span
                          aria-hidden="true"
                          className="absolute -left-[13px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#7DCFD2] shadow-[0_0_10px_rgba(125,207,210,0.8)]"
                        />
                      ) : null}
                      {c.label}
                    </Link>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <Link
      href={item.href}
      className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all ${
        isActive
          ? "bg-gradient-to-r from-[#7DCFD2]/22 via-[#7DCFD2]/12 to-transparent font-semibold text-white"
          : "font-medium text-slate-300 hover:bg-white/[0.04] hover:text-white"
      }`}
      title={item.label}
    >
      {isActive ? (
        <span
          aria-hidden="true"
          className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-[#7DCFD2] shadow-[0_0_12px_rgba(125,207,210,0.7)]"
        />
      ) : null}
      <Icon
        className={`h-[18px] w-[18px] shrink-0 transition-colors ${
          isActive ? "text-[#7DCFD2]" : "text-slate-400 group-hover:text-slate-200"
        }`}
      />
      {collapsed && item.href === RUTA_CHAT_INTERNO ? <ChatNoLeidosPunto /> : null}
      {!collapsed && (
        <>
          <span className="flex-1 truncate">{item.label}</span>
          {item.href === RUTA_CHAT_INTERNO ? <ChatNoLeidosPastilla className="" /> : null}
          <button
            type="button"
            onClick={(e) => { e.preventDefault(); onToggleFavorito(itemId); }}
            className={`rounded-md p-1 transition-all ${
              isFavorito
                ? "text-[rgb(var(--estrella-rgb))] opacity-100"
                : "text-slate-500 opacity-0 hover:text-[rgb(var(--estrella-rgb))] group-hover:opacity-100"
            }`}
            aria-label="Favorito"
          >
            <Star className={`h-3.5 w-3.5 ${isFavorito ? "fill-current" : ""}`} />
          </button>
        </>
      )}
    </Link>
  );
}

type SidebarProps = {
  /** En mobile (<md) el sidebar está oculto por defecto y se abre como sheet desde la izquierda.
   *  En desktop (>=md) este prop se ignora — el sidebar siempre está visible en el flujo normal. */
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
};

export default function Sidebar({ mobileOpen = false, onCloseMobile }: SidebarProps = {}) {
  const pathname = usePathname();
  const [modulos, setModulos] = useState<ModuloEmpresa[]>([]);
  const favoritos = useFavoritos();
  /** Mensajes sin leer del chat interno: con alguno, el chat sube arriba de todo. */
  const noLeidosChat = useChatNoLeidos();
  const [collapsed, setCollapsed] = useState(false);
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({
    inventario: true,
    sorteos: true,
    compras: true,
    qa_center: true,
  });
  /** Familias colapsadas (solo visual). Ausente = expandida. */
  const [collapsedFamilies, setCollapsedFamilies] = useState<Record<string, boolean>>({});
  const [cargando, setCargando] = useState(true);
  const [esSuperAdmin, setEsSuperAdmin] = useState(false);
  /** Correo y rol de la sesión: sólo los usa el ítem "Panel de Control". */
  const [emailSesion, setEmailSesion] = useState<string | null>(null);
  const [rolSesion, setRolSesion] = useState<string | null>(null);
  const [esTecnicoSesion, setEsTecnicoSesion] = useState(false);
  /** Filtro visual del menú (no altera permisos ni rutas). */
  const [menuSearchQuery, setMenuSearchQuery] = useState("");
  const { setSidebarReady } = useBoot();

  /** Sincroniza el estado de carga del menú con el BootContext: cuando el
   * Sidebar vuelve a cargar (p. ej. al recuperar foco de la pestaña), el
   * AuthGuard muestra el ZentraLoader hasta que termine. */
  useEffect(() => {
    setSidebarReady(!cargando);
  }, [cargando, setSidebarReady]);


  /**
   * Cargamos el menú una sola vez al montar. Para los eventos posteriores de
   * Supabase auth aplicamos dos filtros:
   *  - Ignoramos `TOKEN_REFRESHED` e `INITIAL_SESSION` (cuando el JWT se
   *    refresca al volver a la pestaña no hay nada nuevo que recargar).
   *  - Para `SIGNED_IN`, `SIGNED_OUT` y `USER_UPDATED` recargamos el menú
   *    en modo silencioso (sin volver a mostrar el loader) si ya cargamos
   *    al menos una vez. Así el sidebar se mantiene visible mientras se
   *    actualiza en background.
   */
  const hasLoadedOnceRef = useRef(false);
  useEffect(() => {
    let cancelled = false;

    async function cargarMenuDesdeSesion(session: Session | null, silent: boolean) {
      try {
        if (!silent) setCargando(true);
        if (cancelled) return;
        if (!session?.user) {
          setModulos([]);
          setEsSuperAdmin(false);
          setEmailSesion(null);
          setRolSesion(null);
          setEsTecnicoSesion(false);
          return;
        }
        setEmailSesion(session.user.email ?? null);

        const res = await fetchWithSupabaseSession("/api/empresas/module-access", {
          cache: "no-store",
        });
        if (cancelled) return;

        let superA = false;
        let modList: ModuloEmpresa[] = [];
        const bootstrapSuper = isBootstrapSuperAdminEmail(session.user.email ?? null);

        if (res.ok) {
          const body = (await res.json()) as {
            superAdmin?: boolean;
            modulos?: ModuloEmpresa[];
          };
          superA = !!body.superAdmin || bootstrapSuper;
          modList = Array.isArray(body.modulos) ? body.modulos : [];
        } else {
          superA = bootstrapSuper;
        }

        if (!superA) {
          try {
            const cu = await getCurrentUser();
            setRolSesion(cu?.rol ?? null);
            setEsTecnicoSesion(cu?.es_tecnico === true);
            if ((cu?.rol ?? "").trim() === "super_admin") {
              superA = true;
              const mr = await fetchWithSupabaseSession("/api/admin/modulos", { cache: "no-store" });
              if (mr.ok) {
                const raw = (await mr.json()) as { id?: string; nombre?: string; slug?: string }[];
                if (Array.isArray(raw) && raw.length > 0) {
                  modList = raw.map((m) => ({
                    id: m.id ?? "",
                    nombre: m.nombre ?? "",
                    slug: m.slug ?? "",
                  }));
                }
              }
            }
          } catch {
            /* getCurrentUser puede fallar si RLS; el servidor ya intentó */
          }
        }

        if (superA && modList.length === 0) {
          modList = modulosSyntheticFromMenu();
        }

        if (cancelled) return;
        setEsSuperAdmin(superA);
        setModulos(modList);
      } catch {
        if (!cancelled) {
          setModulos([]);
          setEsSuperAdmin(false);
        }
      } finally {
        if (!cancelled) {
          hasLoadedOnceRef.current = true;
          if (!silent) setCargando(false);
        }
      }
    }

    void supabase.auth.getSession().then(({ data: { session } }) => {
      if (!cancelled) void cargarMenuDesdeSesion(session, false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      // Eventos silenciosos de Supabase: no hay cambios en el usuario ni sus módulos.
      // Si recargamos acá, el loader full-screen reaparece cada vez que el usuario
      // vuelve a la pestaña (Supabase refresca el JWT en background).
      if (event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION") return;
      // Cambios reales (login/logout/perfil): refrescamos. Si ya hicimos la carga
      // inicial, lo hacemos en modo silencioso para que el menú se mantenga visible.
      void cargarMenuDesdeSesion(session, hasLoadedOnceRef.current);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  const handleToggleFavorito = (id: string) => {
    toggleFavorito(id);
  };

  const modulosSlugs = new Set(modulos.map((m) => m.slug));
  const hasAccess = (slug: string) =>
    slug === "panel_control"
      ? esSuperAdmin || puedeEntrarAlPanelControl(emailSesion, rolSesion, esTecnicoSesion)
      : slug === "propuestas"
        ? puedeVerPropuestas(emailSesion) || canAccessSidebarSlug(MODULO_QUE_HABILITA, modulosSlugs, esSuperAdmin)
        : canAccessSidebarSlug(slug, modulosSlugs, esSuperAdmin);

  const isActive = (slug: string, href: string) => {
    const p = pathname ?? "";
    if (slug === "dashboard") return p === "/";
    return p === href || p.startsWith(href + "/");
  };

  const toggleExpand = (menuKey: string) => {
    setExpandedItems((prev) => ({ ...prev, [menuKey]: !prev[menuKey] }));
  };

  /**
   * Identidad del favorito: SIEMPRE `item.key`, nunca `item.slug`.
   *
   * Varios ítems del menú comparten `slug` a propósito porque reusan el
   * permiso de otro módulo (p. ej. Producción usa el slug "proyectos" — ver
   * el comentario en MENU_STRUCTURE). Antes el favorito se guardaba con el id
   * del módulo resuelto por slug, así que marcar uno de los dos marcaba los
   * dos: para el localStorage eran el mismo id. `key` es única por ítem del
   * menú y no se comparte nunca.
   */
  const favoritosItemsFiltered = useMemo(() => {
    const slugs = new Set(modulos.map((m) => m.slug));
    const access = (slug: string) => canAccessSidebarSlug(slug, slugs, esSuperAdmin);
    return MENU_STRUCTURE.filter(
      (item) =>
        // Un favorito guardado por ruta que es la del propio ítem (ej. Conversaciones) muestra el ítem entero, con su submenú.
        (favoritos.includes(item.key) || favoritos.includes(favDeRuta(item.href))) &&
        esItemVisible(item, access, emailSesion, rolSesion, esTecnicoSesion, esSuperAdmin) &&
        menuItemMatchesQuery(item, menuSearchQuery)
    );
  }, [favoritos, menuSearchQuery, modulos, esSuperAdmin, emailSesion, rolSesion, esTecnicoSesion]);

  const mainItemsFiltered = useMemo(() => {
    const slugs = new Set(modulos.map((m) => m.slug));
    const access = (slug: string) => canAccessSidebarSlug(slug, slugs, esSuperAdmin);
    return MENU_STRUCTURE.filter(
      (item) =>
        !favoritos.includes(item.key) &&
        esItemVisible(item, access, emailSesion, rolSesion, esTecnicoSesion, esSuperAdmin) &&
        menuItemMatchesQuery(item, menuSearchQuery)
    );
  }, [favoritos, menuSearchQuery, modulos, esSuperAdmin, emailSesion, rolSesion, esTecnicoSesion]);

  /** Agrupa `mainItemsFiltered` por familia (preservando acceso/búsqueda/favoritos ya aplicados). */
  const familiesToRender = useMemo(() => {
    const byKey = new Map(mainItemsFiltered.map((it) => [it.key, it]));
    const assigned = new Set<string>();
    const fams = MENU_FAMILIES.map((fam) => {
      const items = fam.itemKeys
        .map((k) => byKey.get(k))
        .filter((x): x is MenuItem => Boolean(x));
      items.forEach((it) => assigned.add(it.key));
      return { id: fam.id, title: fam.title, items };
    });
    const otros = mainItemsFiltered.filter((it) => !assigned.has(it.key));
    if (otros.length > 0) fams.push({ id: "otros", title: "Otros", items: otros });
    return fams.filter((f) => f.items.length > 0);
  }, [mainItemsFiltered]);

  /**
   * Todo lo que la sesión puede ver, por familia, SIN el filtro de búsqueda ni
   * el de favoritos: son los renglones del menú corto y las tarjetas de las
   * portadas (un favorito sigue teniendo su tarjeta en la portada).
   */
  const ocultosSoporteMenu = useOcultosSoporte(!cargando && canAccessSidebarSlug("soporte", modulosSlugs, esSuperAdmin));
  const familiasVisibles = useMemo(() => {
    const slugs = new Set(modulos.map((m) => m.slug));
    const access = (slug: string) => canAccessSidebarSlug(slug, slugs, esSuperAdmin);
    const visibles = MENU_STRUCTURE.filter((item) =>
      esItemVisible(item, access, emailSesion, rolSesion, esTecnicoSesion, esSuperAdmin)
    );
    const byKey = new Map(visibles.map((it) => [it.key, it]));
    const assigned = new Set<string>();
    const fams: { id: string; title: string; icon: IconoMenu; items: MenuItem[] }[] = MENU_FAMILIES.map((fam) => {
      const items = fam.itemKeys.map((k) => byKey.get(k)).filter((x): x is MenuItem => Boolean(x));
      items.forEach((it) => assigned.add(it.key));
      return { id: fam.id, title: fam.title, icon: fam.icon, items };
    });
    const otros = visibles.filter((it) => !assigned.has(it.key));
    if (otros.length > 0) fams.push({ id: "otros", title: "Otros", icon: LayoutGrid, items: otros });
    return fams.filter((f) => f.items.length > 0);
  }, [modulos, esSuperAdmin, emailSesion, rolSesion, esTecnicoSesion]);

  useEffect(() => {
    const familias: FamiliaMenu[] = familiasVisibles.map((f) => ({
      id: f.id,
      title: f.title,
      pantallas: f.items.flatMap((it) => pantallasDeItem(it, ocultosSoporteMenu)),
    }));
    publicarMenuVisible({ cargando, familias });
  }, [familiasVisibles, ocultosSoporteMenu, cargando]);

  /**
   * Pantallas de adentro marcadas como favoritas (Tickets, Neurita…): van en
   * "Favoritos" como un renglón directo, con el ícono de su ítem.
   */
  const subFavoritos = useMemo(() => {
    const vistos = new Set<string>();
    return familiasVisibles.flatMap((f) =>
      f.items.flatMap((it) =>
        (it.children ?? [])
          .filter((c) => !ocultosSoporteMenu.has(c.href) && c.href !== it.href)
          .map((c) => ({ id: favDeRuta(c.href), label: c.label, href: c.href, exactMatch: c.exactMatch, padre: it.label, icon: ICONO_DE_RUTA[c.href] ?? it.icon }))
          .filter((c) => {
            if (!favoritos.includes(c.id) || vistos.has(c.id)) return false;
            if (!menuSearchTextMatches(`${c.label} ${c.padre}`, menuSearchQuery)) return false;
            vistos.add(c.id);
            return true;
          })
      )
    );
  }, [familiasVisibles, ocultosSoporteMenu, favoritos, menuSearchQuery]);
  const hayFavoritos = favoritosItemsFiltered.length > 0 || subFavoritos.length > 0;

  /**
   * Adónde lleva el renglón de una familia. Con una sola pantalla habilitada no
   * tiene sentido una portada de una tarjeta: el renglón lleva directo a ella y
   * toma su nombre (p. ej. un asesor que de Finanzas solo ve Cobranzas).
   */
  const destinoFamilia = (fam: { id: string; title: string; items: MenuItem[] }) => {
    if (fam.id === "inicio") return { href: "/", label: fam.title };
    const pantallas = fam.items.flatMap((it) => pantallasDeItem(it, ocultosSoporteMenu));
    if (pantallas.length === 1) return { href: pantallas[0].href, label: pantallas[0].label };
    return { href: hrefFamilia(fam.id), label: fam.title };
  };

  /** ¿Está el usuario en la portada de la familia o en alguna de sus pantallas? */
  const familiaActiva = (fam: { id: string; items: MenuItem[] }) => {
    const p = pathname ?? "";
    if (fam.id === "inicio") return p === "/";
    if (p === hrefFamilia(fam.id)) return true;
    return fam.items.some(
      (it) =>
        isActive(it.slug, it.href) || !!it.children?.some((c) => menuChildPathActive(p, c.href, c.exactMatch))
    );
  };

  const toggleFamily = (id: string) =>
    setCollapsedFamilies((prev) => ({ ...prev, [id]: !prev[id] }));

  const anyMenuVisible =
    hayFavoritos ||
    mainItemsFiltered.length > 0 ||
    (esSuperAdmin && adminEmpresasMatchesQuery(menuSearchQuery));

  const showMenuNoResults =
    !cargando && normalizeMenuSearch(menuSearchQuery).length > 0 && !anyMenuVisible;

  useEffect(() => {
    const q = menuSearchQuery.trim();
    if (!q) return;
    const n = normalizeMenuSearch(q);
    setExpandedItems((prev) => {
      const next = { ...prev };
      for (const item of MENU_STRUCTURE) {
        if (item.children?.some((c) => normalizeMenuSearch(c.label).includes(n))) {
          next[item.key] = true;
        }
      }
      return next;
    });
  }, [menuSearchQuery]);

  return (
    <motion.aside
      id="neura-sidebar"
      initial={false}
      animate={{ width: collapsed ? 72 : 236 }}
      transition={{ duration: 0.2 }}
      data-mobile-open={mobileOpen ? "true" : "false"}
      className={`
        flex h-svh min-h-0 shrink-0 flex-col border-r border-[color:var(--zentra-sidebar-border)] bg-[#224E55]
        max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:!w-[280px]
        max-md:shadow-2xl max-md:transition-transform max-md:duration-200 max-md:ease-out
        ${mobileOpen ? "max-md:translate-x-0" : "max-md:-translate-x-full"}
      `}
    >
      {/* Logo oficial ZENTRA (blanco sobre azul marca).
          Cerrado NO se achica el logo: a 44 px la palabra ZENTRA queda ilegible y la Z se
          ve como una manchita. Se esconde y el botón de abrir ocupa el lugar, centrado. */}
      <div
        className={`relative flex shrink-0 items-center border-b border-[color:var(--zentra-sidebar-border)] bg-[#285C62] ${
          collapsed ? "h-16 justify-center gap-1 px-1" : "h-28 justify-center px-3"
        }`}
      >
        {collapsed ? null : (
        <Link href="/" className="flex items-center justify-center overflow-hidden" aria-label="Inicio">
          <div
            className="relative flex h-16 w-[180px] items-center justify-center"
          >
            <Image
              src="/brand/zentra-logo-official.png"
              alt="ZENTRA"
              width={400}
              height={220}
              sizes="200px"
              className="h-full w-full object-contain object-center"
              priority
            />
          </div>
        </Link>
        )}
        {/* Toggle colapsar (solo desktop): en mobile el sidebar es un sheet que se cierra
            con el backdrop o cambio de ruta, no tiene estado intermedio. */}
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className={`hidden shrink-0 rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-white md:inline-flex ${collapsed ? "p-1" : "absolute right-3 top-3 p-1.5"}`}
          aria-label={collapsed ? "Expandir sidebar" : "Colapsar sidebar"}
        >
          {/* Los chevrones dobles de 2.0, en vez del ícono de panel: el mismo gesto,
              dibujado como una flecha que señala hacia dónde se va el menú. */}
          {collapsed ? <ChevronsRight className="h-[18px] w-[18px]" /> : <ChevronsLeft className="h-[18px] w-[18px]" />}
        </button>
        {/* En mobile, botón de cerrar el sheet. */}
        <button
          type="button"
          onClick={() => onCloseMobile?.()}
          className="absolute right-2 top-3 flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white md:hidden"
          aria-label="Cerrar menú"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-5 w-5">
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      </div>

      {!collapsed && (
        <div className="shrink-0 px-3 pt-3">
          <label htmlFor="sidebar-menu-search" className="sr-only">
            Buscar en el menú
          </label>
          <div className="group relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 transition-colors group-focus-within:text-[#7DCFD2]"
              aria-hidden
            />
            <input
              id="sidebar-menu-search"
              autoComplete="off"
              enterKeyHint="search"
              placeholder="Buscar en el menú…"
              value={menuSearchQuery}
              onChange={(e) => setMenuSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-white/[0.08] bg-black/20 py-2.5 pl-9 pr-9 text-base text-white outline-none transition-[border-color,background-color] placeholder:text-slate-500 focus:border-[#7DCFD2]/40 focus:bg-black/30 md:py-2 md:text-[13px]"
            />
            {/* El atajo a la vista, como en 2.0: si no se muestra, nadie lo descubre. */}
            {menuSearchQuery ? (
              <button
                type="button"
                onClick={() => setMenuSearchQuery("")}
                aria-label="Limpiar búsqueda"
                className="absolute right-1 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition-colors hover:text-white"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden>
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            ) : (
              <span
                aria-hidden
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-white/10 px-1.5 py-0.5 text-[11px] text-slate-500"
              >
                /
              </span>
            )}
          </div>
        </div>
      )}

      <nav
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-y-contain px-2.5 py-3 [scrollbar-width:thin] [scrollbar-color:rgba(125,207,210,0.30)_transparent]"
      >
        {showMenuNoResults ? (
          <p className="px-2 py-6 text-center text-xs text-slate-400">Sin resultados</p>
        ) : null}

        {/* Chat interno con mensajes sin leer: si no está en favoritos, sube
            arriba de todo para que se vea. Se va solo cuando se leen. */}
        {(() => {
          const itemChat = MENU_STRUCTURE.find((i) => i.key === "chat_interno");
          if (
            !itemChat ||
            noLeidosChat <= 0 ||
            favoritos.includes(itemChat.key) ||
            !hasAccess(itemChat.slug) ||
            normalizeMenuSearch(menuSearchQuery).length > 0
          ) {
            return null;
          }
          return (
            <div className={collapsed ? "mb-2" : "mb-4"}>
              <NavItem
                item={itemChat}
                itemId={itemChat.key}
                isActive={isActive(itemChat.slug, itemChat.href)}
                isFavorito={false}
                onToggleFavorito={handleToggleFavorito}
                hasAccess
                collapsed={collapsed}
                expanded={false}
                onToggleExpand={() => {}}
              />
            </div>
          );
        })()}

        {/* Favoritos */}
        {hayFavoritos && !collapsed && (
          <div className="mb-5">
            <div className="mb-2 flex items-center gap-2 px-3">
              <Star className="h-3 w-3 fill-current text-[rgb(var(--estrella-rgb))]" />
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                Favoritos
              </p>
              <span className="h-px flex-1 bg-gradient-to-r from-white/[0.08] to-transparent" />
            </div>
            <div className="space-y-0.5">
              {favoritosItemsFiltered.map((item) => (
                <NavItem
                  key={item.key}
                  item={item}
                  itemId={item.key}
                  isActive={isActive(item.slug, item.href)}
                  isFavorito={true}
                  onToggleFavorito={() => handleToggleFavorito(favoritos.includes(item.key) ? item.key : favDeRuta(item.href))}
                  hasAccess={hasAccess(item.slug)}
                  collapsed={collapsed}
                  expanded={expandedItems[item.key] ?? false}
                  onToggleExpand={() => toggleExpand(item.key)}
                />
              ))}
              {subFavoritos.map((c) => {
                const Icono = c.icon;
                const activa = menuChildPathActive(pathname ?? "", c.href, c.exactMatch);
                return (
                  <Link
                    key={c.id}
                    href={c.href}
                    title={`${c.padre} · ${c.label}`}
                    className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all ${
                      activa
                        ? "bg-gradient-to-r from-[#7DCFD2]/22 via-[#7DCFD2]/12 to-transparent font-semibold text-white"
                        : "font-medium text-slate-300 hover:bg-white/[0.04] hover:text-white"
                    }`}
                  >
                    {activa ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-[#7DCFD2] shadow-[0_0_12px_rgba(125,207,210,0.7)]"
                      />
                    ) : null}
                    <Icono
                      className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                        activa ? "text-[#7DCFD2]" : "text-slate-400 group-hover:text-slate-200"
                      }`}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {c.label}
                      {c.padre !== c.label ? <span className="ml-1.5 text-[11px] font-normal text-slate-500">{c.padre}</span> : null}
                    </span>
                    {c.href === RUTA_CHAT_INTERNO ? <ChatNoLeidosPastilla className="" /> : null}
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); handleToggleFavorito(c.id); }}
                      className="rounded-md p-1 text-[rgb(var(--estrella-rgb))] transition-all hover:opacity-80"
                      aria-label={`Quitar ${c.label} de favoritos`}
                    >
                      <Star className="h-3.5 w-3.5 fill-current" />
                    </button>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* Menú principal por familias (solo agrupamiento visual) */}
        {cargando ? (
          <div className="space-y-1 px-3 py-2">
            <div className="h-8 animate-pulse rounded-lg bg-white/[0.04]" />
            <div className="h-8 animate-pulse rounded-lg bg-white/[0.04]" />
            <div className="h-8 animate-pulse rounded-lg bg-white/[0.04]" />
          </div>
        ) : collapsed ? (
          /* Modo icono (72px): un ícono por familia. */
          <div className="space-y-0.5">
            {familiasVisibles.map((fam) => {
              const Icono = fam.icon;
              const activa = familiaActiva(fam);
              return (
                <Link
                  key={fam.id}
                  href={destinoFamilia(fam).href}
                  title={destinoFamilia(fam).label}
                  aria-label={destinoFamilia(fam).label}
                  className={`relative flex items-center justify-center rounded-xl py-3 transition-all ${
                    activa ? "bg-white/[0.10] text-white" : "text-slate-400 hover:bg-white/[0.05] hover:text-white"
                  }`}
                >
                  <Icono strokeWidth={1.75} className="h-5 w-5 shrink-0" />
                  {fam.items.some((it) => it.href === RUTA_CHAT_INTERNO) ? <ChatNoLeidosPunto /> : null}
                </Link>
              );
            })}
          </div>
        ) : normalizeMenuSearch(menuSearchQuery).length === 0 ? (
          /* Menú corto: un renglón por familia; cada uno abre su portada. */
          <div className="space-y-0.5">
            {hayFavoritos ? (
              <div className="mb-2 flex items-center gap-2 px-3">
                <span className="h-1 w-1 shrink-0 rounded-full bg-[#7DCFD2]" />
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">Menú</p>
                <span className="h-px flex-1 bg-gradient-to-r from-white/[0.08] to-transparent" />
              </div>
            ) : null}
            {familiasVisibles.map((fam) => {
              // Familia con un solo ítem CON hijos (ej. QA → QA Center con
              // subpáginas): no la mostramos como renglón-portada que rebota a
              // /panel/<id>; renderizamos el NavItem directo con sus hijos.
              if (fam.items.length === 1 && (fam.items[0].children?.length ?? 0) > 0) {
                const soloItem = fam.items[0];
                return (
                  <NavItem
                    key={fam.id}
                    item={soloItem}
                    itemId={soloItem.key}
                    isActive={isActive(soloItem.slug, soloItem.href)}
                    isFavorito={favoritos.includes(soloItem.key)}
                    onToggleFavorito={handleToggleFavorito}
                    hasAccess={hasAccess(soloItem.slug)}
                    collapsed={collapsed}
                    expanded={expandedItems[soloItem.key] ?? true}
                    onToggleExpand={() => toggleExpand(soloItem.key)}
                  />
                );
              }
              const Icono = fam.icon;
              const activa = familiaActiva(fam);
              const destino = destinoFamilia(fam);
              return (
                <Link
                  key={fam.id}
                  href={destino.href}
                  title={destino.label}
                  className={`group/fam flex items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-all ${
                    activa
                      ? "bg-white/[0.10] font-semibold text-white"
                      : "font-medium text-slate-300 hover:bg-white/[0.05] hover:text-white"
                  }`}
                >
                  <Icono
                    strokeWidth={1.75}
                    className={`h-[18px] w-[18px] shrink-0 transition-colors ${
                      activa ? "text-white" : "text-slate-400 group-hover/fam:text-slate-200"
                    }`}
                  />
                  <span className="flex-1 truncate">{destino.label}</span>
                  {fam.items.some((it) => it.href === RUTA_CHAT_INTERNO) ? <ChatNoLeidosPastilla className="" /> : null}
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="space-y-4">
            {familiesToRender.map((fam) => {
              const searching = normalizeMenuSearch(menuSearchQuery).length > 0;
              const open = searching || !collapsedFamilies[fam.id];
              return (
                <div key={fam.id} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => toggleFamily(fam.id)}
                    className="group/fam mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 transition-colors hover:bg-white/[0.05]"
                    aria-expanded={open}
                    title={open ? `Colapsar ${fam.title}` : `Expandir ${fam.title}`}
                  >
                    <span className="h-1 w-1 shrink-0 rounded-full bg-[#7DCFD2]" />
                    <span className="text-[13px] font-bold uppercase tracking-[0.1em] text-slate-300 transition-colors group-hover/fam:text-white">
                      {fam.title}
                    </span>
                    <span className="h-px flex-1 bg-gradient-to-r from-white/[0.08] to-transparent" />
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-300 transition-colors group-hover/fam:bg-white/10 group-hover/fam:text-white">
                      {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                    </span>
                  </button>
                  {open && (
                    <div className="space-y-0.5">
                      {fam.items.map((item) => (
                        <NavItem
                          key={item.key}
                          item={item}
                          itemId={item.key}
                          isActive={isActive(item.slug, item.href)}
                          isFavorito={favoritos.includes(item.key)}
                          onToggleFavorito={handleToggleFavorito}
                          hasAccess={hasAccess(item.slug)}
                          collapsed={collapsed}
                          expanded={expandedItems[item.key] ?? false}
                          onToggleExpand={() => toggleExpand(item.key)}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Admin */}
        {esSuperAdmin && adminEmpresasMatchesQuery(menuSearchQuery) && (
          <div className="mt-6 border-t border-[color:var(--zentra-sidebar-border)] pt-4">
            {!collapsed && (
              <div className="mb-2 flex items-center gap-2 px-3">
                <span className="h-1 w-1 rounded-full bg-amber-400" />
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                  Admin
                </p>
                <span className="h-px flex-1 bg-gradient-to-r from-white/[0.08] to-transparent" />
              </div>
            )}
            <Link
              href="/admin/empresas"
              className={`relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all ${
                (pathname ?? "").startsWith("/admin/empresas")
                  ? "bg-gradient-to-r from-amber-400/15 via-amber-400/8 to-transparent font-semibold text-amber-100"
                  : "font-medium text-amber-300/90 hover:bg-white/[0.04] hover:text-amber-200"
              }`}
              title="Admin Empresas"
            >
              {(pathname ?? "").startsWith("/admin/empresas") ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.6)]"
                />
              ) : null}
              <Building2 className="h-[18px] w-[18px] shrink-0" />
              {!collapsed && <span className="truncate">Admin Empresas</span>}
            </Link>
          </div>
        )}
      </nav>
    </motion.aside>
  );
}
