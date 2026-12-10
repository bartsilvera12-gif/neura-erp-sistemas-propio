"use client";

/**
 * Selectores de ciudad y barrio de Paraguay (catálogo del INE, el mismo de RRHH): primero la ciudad
 * y después solo sus barrios. Se guardan como texto. Si el dato no está en la lista (o ya venía
 * escrito distinto) se escribe a mano.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { apiFetchCache } from "@/erp2/lib/api/cache-cliente";

type Ciudad = { codigo: string; nombre: string; departamento: string };
const OTRO = "__otro";
const TTL = 24 * 60 * 60_000;

function Boton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <button type="button" onClick={onClick} className="mt-1 text-xs font-medium text-teal-700 hover:underline">{children}</button>;
}

export function CamposCiudadBarrio({ ciudad, barrio, onCiudad, onBarrio, claseInput, claseLabel }: {
  ciudad: string;
  barrio: string;
  onCiudad: (v: string) => void;
  onBarrio: (v: string) => void;
  claseInput: string;
  claseLabel: string;
}) {
  const [ciudades, setCiudades] = useState<Ciudad[] | null>(null);
  const [cargados, setCargados] = useState<{ codigo: string; lista: string[] } | null>(null);
  const [ciudadLibre, setCiudadLibre] = useState(false);
  const [barrioLibre, setBarrioLibre] = useState(false);

  useEffect(() => {
    apiFetchCache<Ciudad[]>("/api/geo", { ttlMs: TTL }).then(setCiudades).catch(() => setCiudades([]));
  }, []);

  // Hay ciudades con el mismo nombre en distintos departamentos: esas se guardan con el departamento.
  const opciones = useMemo(() => (ciudades ?? []).map((c, _i, l) => ({
    ...c,
    valor: l.filter((x) => x.nombre === c.nombre).length > 1 ? `${c.nombre} (${c.departamento})` : c.nombre,
  })), [ciudades]);
  const elegida = opciones.find((c) => c.valor.toLowerCase() === ciudad.trim().toLowerCase()) ?? null;
  const codigo = elegida?.codigo ?? null;

  useEffect(() => {
    if (!codigo) return;
    let vivo = true;
    apiFetchCache<string[]>(`/api/geo?ciudad=${codigo}`, { ttlMs: TTL })
      .then((b) => { if (vivo) setCargados({ codigo, lista: b }); })
      .catch(() => { if (vivo) setCargados({ codigo, lista: [] }); });
    return () => { vivo = false; };
  }, [codigo]);

  const barrios = codigo && cargados?.codigo === codigo ? cargados.lista : null;
  const sinCatalogo = ciudades !== null && !elegida && ciudad.trim() !== "";
  const escribeCiudad = ciudadLibre || sinCatalogo || ciudades?.length === 0;
  const barrioElegido = barrios?.find((b) => b.toLowerCase() === barrio.trim().toLowerCase()) ?? null;
  const escribeBarrio = escribeCiudad || barrioLibre || barrios?.length === 0 || (barrios !== null && barrio.trim() !== "" && !barrioElegido);

  return (
    <>
      <div>
        <label className={claseLabel}>Ciudad</label>
        {escribeCiudad ? (
          <>
            <input className={claseInput} value={ciudad} onChange={(e) => onCiudad(e.target.value)} placeholder="Escribí la ciudad" />
            {opciones.length ? <Boton onClick={() => { setCiudadLibre(false); onCiudad(""); onBarrio(""); }}>Elegir de la lista</Boton> : null}
          </>
        ) : (
          <select className={claseInput} disabled={!ciudades} value={elegida?.valor ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              setBarrioLibre(false); onBarrio("");
              if (v === OTRO) { setCiudadLibre(true); onCiudad(""); } else onCiudad(v);
            }}>
            <option value="">{ciudades ? "Elegí la ciudad" : "Cargando…"}</option>
            {opciones.map((c) => (
              <option key={c.codigo} value={c.valor}>{c.nombre === c.departamento ? c.nombre : `${c.nombre} · ${c.departamento}`}</option>
            ))}
            <option value={OTRO}>No está en la lista: escribirla</option>
          </select>
        )}
      </div>
      <div>
        <label className={claseLabel}>Barrio</label>
        {escribeBarrio ? (
          <>
            <input className={claseInput} value={barrio} onChange={(e) => onBarrio(e.target.value)} placeholder="Escribí el barrio" />
            {barrios?.length ? <Boton onClick={() => { setBarrioLibre(false); onBarrio(""); }}>Elegir de la lista</Boton> : null}
          </>
        ) : (
          <select className={claseInput} disabled={!codigo || !barrios} value={barrioElegido ?? ""}
            onChange={(e) => { const v = e.target.value; if (v === OTRO) { setBarrioLibre(true); onBarrio(""); } else onBarrio(v); }}>
            <option value="">{!codigo ? "Primero elegí la ciudad" : barrios ? "Elegí el barrio" : "Cargando…"}</option>
            {(barrios ?? []).map((b) => <option key={b} value={b}>{b}</option>)}
            <option value={OTRO}>No está en la lista: escribirlo</option>
          </select>
        )}
      </div>
    </>
  );
}
