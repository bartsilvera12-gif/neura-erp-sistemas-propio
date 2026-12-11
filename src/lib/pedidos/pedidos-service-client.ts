import {
  getUserAndEmpresa,
  type UsuarioConEmpresa,
} from "@/lib/middleware/auth";
import { createTenantPgChatSupabaseShim } from "@/lib/chat/tenant-pg-chat-supabase-shim";
import {
  createServiceRoleClientForEmpresa,
  fetchDataSchemaForEmpresaId,
} from "@/lib/supabase/empresa-data-schema";
import { getChatPostgresPool } from "@/lib/supabase/chat-pg-pool";
import { useChatPgForTenantSchema } from "@/lib/supabase/chat-data-schema";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import type { AppSupabaseClient } from "@/lib/supabase/schema";

const LOG = "[pedidos-service-client]";

/**
 * Service role contra el schema de datos de la empresa para Pedidos de venta.
 *
 * Tablas: `pedidos_venta`, `pedidos_venta_items`, `pedidos_venta_numero_seq`,
 * `clientes`, `usuarios`, `productos`, `facturas`.
 *
 * - `data_schema` vacío o `zentra_erp` → cliente service role estándar (PostgREST con `db.schema`).
 * - `data_schema = erp_*` no expuesto → shim Postgres directo (mismo pool DIRECT_URL que chat/SIFEN).
 */
export async function getPedidosServiceClientForEmpresa(
  empresaId: string
): Promise<AppSupabaseClient> {
  const schema = await fetchDataSchemaForEmpresaId(empresaId);
  const pool = getChatPostgresPool();

  // Para cualquier schema tenant dedicado (no public / no SUPABASE_APP_SCHEMA) vamos
  // directo por PG: en schemas como `neura` PostgREST hace SELECT pero no persiste
  // los INSERT (GRANT/exposición), igual que el chat interno.
  if (pool && useChatPgForTenantSchema(schema)) {
    const catalog = createServiceRoleClient();
    console.info(LOG, "modo", "postgres_shim", { empresa_id: empresaId, data_schema: schema });
    return createTenantPgChatSupabaseShim({
      pool,
      schema,
      storageDelegate: catalog,
      rpcDelegate: catalog as AppSupabaseClient,
    }) as unknown as AppSupabaseClient;
  }

  if (!pool && useChatPgForTenantSchema(schema)) {
    console.error(LOG, "tenant_sin_pool_postgrest_suele_fallar", {
      empresa_id: empresaId,
      data_schema: schema,
    });
    throw new Error(
      "Falta SUPABASE_DB_URL o DIRECT_URL en el servidor. " +
        "Sin conexión directa a Postgres no se puede operar pedidos en el schema de esta empresa."
    );
  }

  return createServiceRoleClientForEmpresa(empresaId);
}

/** Auth + cliente. Drop-in para `getTenantSupabaseFromAuth` en rutas de pedidos. */
export async function getPedidosSupabaseFromAuth(
  request?: Request | null
): Promise<{ auth: UsuarioConEmpresa; supabase: AppSupabaseClient } | null> {
  const auth = await getUserAndEmpresa(request);
  if (!auth) return null;
  const supabase = await getPedidosServiceClientForEmpresa(auth.empresa_id);
  return { auth, supabase };
}
