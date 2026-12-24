"use client";

import { useEffect, useState } from "react";
import { tieneAppCompleta } from "@/lib/auth/app-completa";
import { supabase } from "@/lib/supabase";

/**
 * ¿Esta sesión ve la app completa? Exige las dos cosas: el correo habilitado y estar dentro
 * de la APK. `null` mientras no se sabe, para no mostrar un "no tenés acceso" de paso.
 */
export function useAppCompleta(): { appCompleta: boolean | null; email: string | null } {
  const [estado, setEstado] = useState<{ appCompleta: boolean | null; email: string | null }>({
    appCompleta: null,
    email: null,
  });

  useEffect(() => {
    let activo = true;
    void (async () => {
      let appCompleta = false;
      let email: string | null = null;
      try {
        const { data } = await supabase.auth.getSession();
        email = data.session?.user.email ?? null;
        if (tieneAppCompleta(email)) {
          const { Capacitor } = await import("@capacitor/core");
          appCompleta = Capacitor.isNativePlatform();
        }
      } catch {
        /* sin sesión o sin capa nativa: la app de siempre */
      }
      if (activo) setEstado({ appCompleta, email });
    })();
    return () => {
      activo = false;
    };
  }, []);

  return estado;
}
