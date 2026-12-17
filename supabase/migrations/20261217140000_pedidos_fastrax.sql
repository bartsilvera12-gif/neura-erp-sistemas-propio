-- Tracking de pedidos del Market enviados a Fastrax (DropShipping).
-- Cada fila refleja el estado de UN pedido del Market en el pipeline con Fastrax.

create table if not exists neura_market.nm_pedidos_fastrax (
  id                 bigint generated always as identity primary key,
  nm_pedido_id       bigint not null references neura_market.nm_pedidos(id) on delete cascade,
  fastrax_pedido_id  bigint,                       -- `pdc` devuelto por op 12 (null si fallo)
  estado             text not null default 'pendiente',
    -- 'pendiente'  → todavia no se envio
    -- 'enviado'    → op 12 OK, fastrax tiene el pedido
    -- 'facturado'  → op 15 OK (confirmado en Fastrax, se va a despachar)
    -- 'error'      → fallo al enviar (ver ultimo_error)
    -- 'cancelado'  → op 16 OK (borrado en Fastrax)
  sit_fastrax        int,                          -- ultimo estado devuelto por op 13 (1..9)
  intentos           int not null default 0,
  ultimo_error       text,
  ultima_respuesta   jsonb,
  enviado_at         timestamptz,
  facturado_at       timestamptz,
  creado             timestamptz not null default now(),
  actualizado        timestamptz not null default now(),
  unique (nm_pedido_id)
);

create index if not exists nm_pedidos_fastrax_estado_idx
  on neura_market.nm_pedidos_fastrax (estado);
create index if not exists nm_pedidos_fastrax_pdc_idx
  on neura_market.nm_pedidos_fastrax (fastrax_pedido_id);

comment on table neura_market.nm_pedidos_fastrax is
  'Tracking de pedidos del Market enviados a la API DropShipping de Fastrax.';
