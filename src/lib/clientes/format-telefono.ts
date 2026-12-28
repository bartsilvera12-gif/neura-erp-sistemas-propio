/**
 * Formatea el teléfono de un cliente mientras se escribe.
 *
 *  · Paraguay (lo habitual): deja `+595 9xx-xxx-xxx`. Acepta 0981…, 981…, 595981… y +595 981….
 *  · Exterior: si empieza con "+" y otro código de país, o son más de 10 dígitos que no empiezan
 *    con 595, se guarda como `+<dígitos>` completo, sin recortar ni anteponer 595.
 *
 * Vacío ⇒ cadena vacía (no guarda basura). Se usa en el alta y en la edición de clientes.
 */
export function formatTelefonoPy(input: string): string {
  const crudo = (input || "").trim();
  const conMas = crudo.startsWith("+");
  let digits = crudo.replace(/\D/g, "");
  if (!digits) return conMas ? "+" : "";

  // Todavía está escribiendo el código de país (+, +5, +59, +595): no tocar.
  if (conMas && "595".startsWith(digits)) return `+${digits}`;

  const exterior = conMas ? !digits.startsWith("595") : digits.length > 10 && !digits.startsWith("595");
  if (exterior) return `+${digits.slice(0, 15)}`;

  if (digits.startsWith("595")) digits = digits.slice(3);
  if (digits.startsWith("0")) digits = digits.slice(1);
  digits = digits.slice(0, 9);
  if (!digits) return conMas ? "+595" : "";
  const g = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 9)].filter(Boolean);
  return `+595 ${g.join("-")}`;
}