-- =============================================================================
-- SALDO A FAVOR DE CLIENTES.
-- SOLO schema `neura`. Idempotente. No borra ni altera datos existentes.
--
-- Al anular una factura que ya tiene pagos, el pago puede quedar como saldo a
-- favor del cliente (en vez de revertirlo en Conciliación). Ese saldo se aplica
-- después a otras facturas, por el total o por una parte.
--   saldos_favor              → un crédito por pago de origen (con su origen).
--   saldos_favor_aplicaciones → cada aplicación de un crédito a una factura.
--   pagos.saldo_favor_id      → el pago que nace al aplicar apunta a su crédito.
-- Tablas solo-API (el servidor entra por conexión directa): RLS sin políticas.
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS neura.saldos_favor (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id         uuid NOT NULL REFERENCES neura.empresas(id) ON DELETE CASCADE,
  cliente_id         uuid NOT NULL REFERENCES neura.clientes(id) ON DELETE RESTRICT,
  monto              numeric NOT NULL CHECK (monto > 0),
  saldo              numeric NOT NULL CHECK (saldo >= 0),
  moneda             text NOT NULL DEFAULT 'GS' CHECK (moneda IN ('GS','USD')),
  -- true = la plata está en la cuenta contable de Anticipos de Clientes.
  -- false = el pago de origen nunca tuvo asiento (no hay nada que mover al aplicar).
  en_anticipos       boolean NOT NULL DEFAULT false,
  factura_origen_id  uuid REFERENCES neura.facturas(id) ON DELETE SET NULL,
  pago_origen_id     uuid REFERENCES neura.pagos(id) ON DELETE SET NULL,
  cobro_pendiente_id uuid REFERENCES neura.cobros_pendientes(id) ON DELETE SET NULL,
  metodo_pago        text,
  fecha_pago         date,
  referencia         text,
  banco_origen       text,
  titular            text,
  motivo             text,
  created_by         uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT saldos_favor_saldo_tope CHECK (saldo <= monto)
);

-- Un pago genera un solo crédito (evita duplicar si se reintenta).
CREATE UNIQUE INDEX IF NOT EXISTS uq_saldos_favor_pago_origen
  ON neura.saldos_favor (pago_origen_id) WHERE pago_origen_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_saldos_favor_cliente
  ON neura.saldos_favor (empresa_id, cliente_id, created_at);
CREATE INDEX IF NOT EXISTS ix_saldos_favor_disponible
  ON neura.saldos_favor (empresa_id, cliente_id) WHERE saldo > 0;

CREATE TABLE IF NOT EXISTS neura.saldos_favor_aplicaciones (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id          uuid NOT NULL REFERENCES neura.empresas(id) ON DELETE CASCADE,
  saldo_favor_id      uuid NOT NULL REFERENCES neura.saldos_favor(id) ON DELETE RESTRICT,
  factura_id          uuid NOT NULL REFERENCES neura.facturas(id) ON DELETE RESTRICT,
  pago_id             uuid REFERENCES neura.pagos(id) ON DELETE SET NULL,
  monto               numeric NOT NULL CHECK (monto > 0),
  fecha               date NOT NULL DEFAULT current_date,
  automatica          boolean NOT NULL DEFAULT false,
  asiento_contable_id uuid REFERENCES neura.asientos_contables(id) ON DELETE SET NULL,
  created_by          uuid,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_saldos_favor_apl_saldo ON neura.saldos_favor_aplicaciones (saldo_favor_id);
CREATE INDEX IF NOT EXISTS ix_saldos_favor_apl_factura ON neura.saldos_favor_aplicaciones (empresa_id, factura_id);

-- El pago que nace al aplicar un saldo a favor apunta al crédito del que salió.
ALTER TABLE neura.pagos
  ADD COLUMN IF NOT EXISTS saldo_favor_id uuid REFERENCES neura.saldos_favor(id) ON DELETE SET NULL;

-- Nuevo método de pago: saldo_favor (superconjunto del CHECK actual).
ALTER TABLE neura.pagos DROP CONSTRAINT IF EXISTS pagos_metodo_pago_check;
ALTER TABLE neura.pagos
  ADD CONSTRAINT pagos_metodo_pago_check
  CHECK (metodo_pago IN ('efectivo','transferencia','cheque','tarjeta','otro','saldo_favor'));

-- RLS sin políticas + permisos explícitos (las tablas nuevas nacen sin ACL).
ALTER TABLE neura.saldos_favor ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.saldos_favor_aplicaciones ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON neura.saldos_favor, neura.saldos_favor_aplicaciones FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON neura.saldos_favor, neura.saldos_favor_aplicaciones TO service_role;

DROP TRIGGER IF EXISTS tr_saldos_favor_updated ON neura.saldos_favor;
CREATE TRIGGER tr_saldos_favor_updated BEFORE UPDATE ON neura.saldos_favor
  FOR EACH ROW EXECUTE FUNCTION neura.set_updated_at();

DO $$
DECLARE v_t int; v_c int;
BEGIN
  SELECT count(*) INTO v_t FROM information_schema.tables
   WHERE table_schema='neura' AND table_name IN ('saldos_favor','saldos_favor_aplicaciones');
  SELECT count(*) INTO v_c FROM information_schema.columns
   WHERE table_schema='neura' AND table_name='pagos' AND column_name='saldo_favor_id';
  RAISE NOTICE 'saldos_favor: tablas=% pagos.saldo_favor_id=%', v_t, v_c;
END $$;

COMMIT;
