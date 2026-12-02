# Consumo atómico de autorizaciones y operaciones externas

**Fase 5.1.1** · aclaración exigida por auditoría.

## Lo que la base de datos garantiza (y lo que NO)

Las migraciones de Fase 5.1.1 agregan dos constraints que impiden
re-utilización trivial de autorizaciones:

1. **`UNIQUE` sobre `neura.soporte_authorization_consumptions.assertion_id`**
   Dos `INSERT` consecutivos con el mismo `assertion_id` fallan con
   `23505 — unique_violation`. Esto elimina la **carrera trivial** (dos
   requests simultáneos que intentan consumir la misma firma).

2. **`PK` compuesta sobre `neura.soporte_request_dedupe`**
   Una `(empresa_id, actor_usuario_id, method, endpoint, client_request_id)`
   repetida con `payload_hash` distinto puede detectarse a nivel app y
   rechazarse. El CHECK de PK sola previene duplicar fila.

## Lo que la base de datos **NO** garantiza por sí sola

Un `UNIQUE` evita duplicar filas pero NO garantiza que la **acción externa**
(ej: emitir un deploy, mover dinero, mandar un email) ocurra exactamente
una vez. Si el `INSERT` de consumption persiste y la acción externa falla
después, se contó un consumo sin efecto; si la acción externa se completa
pero el `INSERT` falla (crash entre pasos), se ejecuta la acción sin
quedar consumida.

**La atomicidad E2E es responsabilidad de la aplicación**, no de la DB.

## Contrato que implementará el handler (cuando se autorice I8-I15)

Cada endpoint protegido por assertion debe:

```ts
await supabaseAdmin.rpc("begin_tx");  // o usar createServiceRoleClient().rpc("...")
try {
  // 1. Verificar firma HMAC de la assertion (en memoria, no toca DB).
  const sig = verifyAssertion(SOPORTE_ASSERTION_HMAC_KEY, assertion);
  if (!sig.ok) throw new DeniedError("bad_signature");

  // 2. Insertar consumption con el UNIQUE. Si ya fue consumida → 23505.
  const { error: e1 } = await supabaseAdmin
    .from("soporte_authorization_consumptions")
    .insert({ assertion_id: assertion.id, consumed_by: usuario_autorizante_id,
              result: "success" });
  if (e1?.code === "23505") throw new DeniedError("already_consumed");
  if (e1) throw e1;

  // 3. Ejecutar la acción privilegiada REAL (deploy, cambio de estado,
  //    comando, etc.). Si la acción es ATÓMICA en DB (ej. UPDATE del
  //    ticket), basta con incluirla en la misma TX.
  await ejecutarAccion(assertion.action, assertion.scope);

  // 4. Commit.
  await supabaseAdmin.rpc("commit");
} catch (err) {
  await supabaseAdmin.rpc("rollback");
  // Si falló la acción externa, actualizar la consumption a result='failure'
  // EN OTRA TX corta. La idempotencia posterior del mismo assertion_id la
  // cubre el UNIQUE: no se puede re-ejecutar.
  await supabaseAdmin
    .from("soporte_authorization_consumptions")
    .update({ result: "failure", outcome_detail: { error: String(err?.message) } })
    .eq("assertion_id", assertion.id);
  throw err;
}
```

**Importante**: cuando la acción es puramente dentro de la DB (p.ej.
`PATCH /tickets/[id]` con `estado=cerrado`), el `UPDATE` del ticket va
dentro de la misma transacción del `INSERT consumption` — atomicidad
garantizada por Postgres.

## Operaciones externas que requieren reconciliación

Para acciones cuyo efecto vive FUERA de nuestra DB (deploy, push a repo,
cambio en Coolify, email, llamada a API externa), el contrato se complica:

| Pattern | Garantía | Desventaja |
|---|---|---|
| **Outbox** — `INSERT consumption(result='pending')` + encolamiento. Un worker lee la cola, ejecuta la acción externa, actualiza `result='success\|failure'` | Atomicidad DB-side; la acción externa se reintentaría si el worker cae | Latencia (1 round-trip extra) |
| **Compensación** — ejecutar primero la acción externa, luego INSERT consumption. Si el INSERT falla, intentar `revertir()` la acción externa | Latencia menor | Requiere que la acción externa sea reversible (no siempre lo es) |
| **Idempotencia externa** — la acción externa acepta un `idempotency_key = assertion.id` y el provider dedupea al recibir el mismo key. El INSERT consumption puede ir después | Simple | Depende de que el provider externo soporte idempotencia (GitHub sí, Coolify no) |

Para **Fase 5.1.1 esta decisión queda documentada pero NO implementada**: las
operaciones privilegiadas que requerirían este patrón (publicar a `main`,
cambiar variables de Coolify, correr comandos SSH) son parte de I8-I15 y
N1-N10, **no autorizadas** hasta la próxima fase.

## Observabilidad mínima recomendada

Cuando se habiliten I8-I15:
- Alerta si `consumptions.result='pending'` > 5 minutos (worker caído).
- Dashboard de consumptions por día / acción / resultado.
- Alerta sobre `23505` repetidos en `soporte_request_dedupe` → posible
  retry agresivo de un cliente (no es ataque; sí es señal de bug).
- Rate-limit de `authorization-assertions POST` por `usuario_autorizante_id`
  (default sugerido: 10/min) para mitigar firma masiva automática.

## Estado actual en la rama feature/atencion-ia-security

- ✅ **Estructura de datos** preparada (migraciones .sql versionadas).
- ✅ **Fail-closed en identidad** (ver `agent-identity.ts`).
- ✅ **UNIQUE y PK compuesta** definidos.
- ⚠️ **Verificación transaccional** sólo garantizada por DB en el camino
  simple (UPDATE dentro del mismo COMMIT). Para operaciones externas se
  requiere implementar outbox / compensación / idempotencia-externa —
  parte de I8-I15.
- ⚠️ **Nada corrido contra DB real**. Los tests de UNIQUE / PK verifican
  la lógica aplicativa con mocks; **no reemplazan tests contra PostgreSQL
  real**, que quedan pendientes.
