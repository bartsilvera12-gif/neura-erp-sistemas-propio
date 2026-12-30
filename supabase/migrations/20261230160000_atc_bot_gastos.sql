-- Bot de ATC: lo que gasta en el modelo de IA, una fila por llamada.
create table if not exists neura.atc_bot_gastos (
  id bigserial primary key,
  empresa_id uuid not null,
  fecha date not null default (now() at time zone 'America/Asuncion')::date,
  tipo text not null,
  modelo text,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  usd numeric(12,6) not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists atc_bot_gastos_empresa_fecha on neura.atc_bot_gastos (empresa_id, fecha);
alter table neura.atc_bot_gastos enable row level security;
grant select, insert on neura.atc_bot_gastos to service_role;
grant usage, select on sequence neura.atc_bot_gastos_id_seq to service_role;
