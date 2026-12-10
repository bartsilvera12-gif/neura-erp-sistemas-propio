/**
 * Categorías del catálogo web (Neura Market).
 *
 * Lista fija (mismo set que hoy define `data.js` del sitio), expuesta como
 * constantes TS para que los dropdowns del ERP y el Market lean exactamente
 * las mismas opciones. Si mañana se hace dinámica, mover a tabla.
 *
 * `id` = slug que se persiste en `productos.categoria_web` /
 * `productos.subcategoria_web` y que consume el front del Market.
 */

export interface CategoriaWeb {
  id: string;
  name: string;
  subs: { id: string; name: string }[];
}

export const CATEGORIAS_WEB: CategoriaWeb[] = [
  {
    id: "electrodomesticos",
    name: "Electrodomésticos",
    subs: [
      { id: "cocina", name: "Cocina" },
      { id: "hogar", name: "Hogar" },
      { id: "electrodomesticos-varios", name: "Otros de Electrodomésticos" },
      { id: "belleza", name: "Belleza" },
      { id: "climatizacion-residencial", name: "Climatización Residencial" },
    ],
  },
  {
    id: "informatica",
    name: "Informática",
    subs: [
      { id: "placa-madre", name: "Placa Madre" },
      { id: "placa-de-video", name: "Placa de Video" },
      { id: "notebooks", name: "Notebooks" },
      { id: "informatica-varios", name: "Otros de Informática" },
      { id: "cooler-para-pc", name: "Cooler para PC" },
      { id: "ssd", name: "SSD" },
      { id: "pendrives", name: "Pendrives" },
      { id: "aio-computadoras-y-mini-computadoras", name: "AIO, Computadoras y Mini Computadoras" },
      { id: "memoria-ram", name: "Memoria RAM" },
      { id: "upsno-break", name: "UPS/No Break" },
      { id: "fuente-de-alimentacion", name: "Fuente de Alimentación" },
      { id: "gabinete", name: "Gabinete" },
      { id: "memoria-micro-sd", name: "Memoria micro SD" },
      { id: "nasalmacenamiento-en-red", name: "NAS/Almacenamiento en Red" },
      { id: "pasta-termica", name: "Pasta Termica" },
      { id: "cpuprocesador", name: "CPU/Procesador" },
      { id: "memoria-ram-para-notebook", name: "Memoria RAM para Notebook" },
      { id: "monitores", name: "Monitores" },
      { id: "software", name: "Software" },
      { id: "mineria", name: "Mineria" },
      { id: "monitores-signage", name: "Monitores Signage" },
    ],
  },
  {
    id: "gamer",
    name: "Gamer",
    subs: [
      { id: "placa-madre-gamer", name: "Placa Madre Gamer" },
      { id: "notebook-gamer", name: "Notebook Gamer" },
      { id: "monitores-gamer", name: "Monitores Gamer" },
      { id: "gabinete-gamer", name: "Gabinete Gamer" },
      { id: "memoria-ram-gamer", name: "Memoria RAM Gamer" },
    ],
  },
  {
    id: "entretenimiento",
    name: "Entretenimiento",
    subs: [
      { id: "televisores", name: "Televisores" },
      { id: "proyectores", name: "Proyectores" },
      { id: "parlantes", name: "Parlantes" },
      { id: "barra-de-sonido", name: "Barra de Sonido" },
      { id: "pantalla-para-proyector", name: "Pantalla para proyector" },
    ],
  },
  {
    id: "accesorios",
    name: "Accesorios",
    subs: [
      { id: "mouse-pad", name: "Mouse pad" },
      { id: "fundas-para-notebooks", name: "Fundas para notebooks" },
      { id: "bolsos", name: "Bolsos" },
      { id: "mochilas", name: "Mochilas" },
      { id: "auriculares", name: "Auriculares" },
      { id: "soporte-para-monitor", name: "Soporte para Monitor" },
      { id: "soporte-para-tv", name: "Soporte para TV" },
      { id: "mouse-wireless", name: "Mouse Wireless" },
      { id: "mouse-usb", name: "Mouse USB" },
      { id: "combo-teclado-y-mouse", name: "Combo Teclado y Mouse" },
      { id: "teclados-wireless", name: "Teclados Wireless" },
      { id: "teclados-usb", name: "Teclados Usb" },
      { id: "cargadores", name: "Cargadores" },
      { id: "maletas", name: "Maletas" },
      { id: "cables-y-conectores", name: "Cables y Conectores" },
      { id: "soporte-para-proyector", name: "Soporte para Proyector" },
    ],
  },
  {
    id: "oficina",
    name: "Oficina",
    subs: [
      { id: "impresora-a-tinta", name: "Impresora a Tinta" },
      { id: "toners", name: "Toners" },
      { id: "tintas", name: "Tintas" },
      { id: "escritorio-papeleria", name: "Escritorio & Papelería" },
      { id: "oficina-varios", name: "Otros de Oficina" },
      { id: "cintas", name: "Cintas" },
    ],
  },
  {
    id: "pdv",
    name: "Punto de venta",
    subs: [
      { id: "impresoras-de-ticket", name: "Impresoras de Ticket" },
      { id: "lectores", name: "Lectores" },
      { id: "miscelaneo", name: "Misceláneo" },
      { id: "impresoras-de-etiqueta", name: "Impresoras de Etiqueta" },
      { id: "cinta-ribbon", name: "Cinta Ribbon" },
      { id: "papel-termico-pdv", name: "Papel Térmico PDV" },
      { id: "pos", name: "POS" },
      { id: "caja-de-dinero", name: "Caja de Dinero" },
    ],
  },
  {
    id: "network",
    name: "Redes",
    subs: [
      { id: "cableado-estructurado-utp", name: "Cableado Estructurado - UTP" },
      { id: "router-wifi", name: "Router WiFi" },
      { id: "seguridad-industrial", name: "Seguridad industrial" },
      { id: "fibra-optica", name: "Fibra Óptica" },
      { id: "herramienta", name: "Herramienta" },
      { id: "network-varios", name: "Otros de Redes" },
      { id: "switch", name: "Switch" },
    ],
  },
  { id: "tablets", name: "Tablets", subs: [{ id: "tablets", name: "Tablets" }] },
  {
    id: "relojes-inteligentes",
    name: "Relojes inteligentes",
    subs: [{ id: "relojes-inteligentes", name: "Relojes inteligentes" }],
  },
  {
    id: "herramientas",
    name: "Herramientas",
    subs: [{ id: "kit-de-herramientas", name: "Kit de Herramientas" }],
  },
  {
    id: "deporte-aire-libre",
    name: "Deporte y aire libre",
    subs: [
      { id: "conservadoras", name: "Conservadoras" },
      { id: "botellas", name: "Botellas" },
      { id: "mochilas-y-bolsos-termicos", name: "Mochilas y Bolsos Termicos" },
      { id: "vasos", name: "Vasos" },
    ],
  },
  {
    id: "combos",
    name: "Combos",
    subs: [
      { id: "combos-regalo", name: "Combos Regalo" },
      { id: "combo-mayorista", name: "Combo Mayorista" },
    ],
  },
];

export function findCategoriaWeb(id: string | null | undefined): CategoriaWeb | null {
  if (!id) return null;
  return CATEGORIAS_WEB.find((c) => c.id === id) ?? null;
}

export function listSubcategoriasWeb(catId: string | null | undefined): CategoriaWeb["subs"] {
  return findCategoriaWeb(catId)?.subs ?? [];
}
