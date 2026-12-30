/**
 * Contenedor único (arriba a la derecha) para los avisos emergentes de Directorio:
 * gastos y compras por aprobar se apilan en la misma columna, sin taparse.
 */
const ID = "neura-avisos-directorio";

export function contenedorAvisosDirectorio(): HTMLElement {
  let el = document.getElementById(ID);
  if (!el) {
    el = document.createElement("div");
    el.id = ID;
    el.className = "pointer-events-none fixed right-3 top-[76px] z-[115] flex max-h-[calc(100vh-90px)] w-[min(19rem,calc(100vw-1.5rem))] flex-col gap-2 overflow-y-auto";
    document.body.appendChild(el);
  }
  return el;
}