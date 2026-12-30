-- Bot de ATC: aviso al cliente cuando su ticket pasa a Resuelto, y cierre/reapertura
-- según lo que conteste. Una fila por ticket avisado (también evita avisar dos veces).
create table if not exists neura.atc_bot_ticket_avisos (
  ticket_id uuid primary key references neura.soporte_tickets(id) on delete cascade,
  empresa_id uuid not null,
  conversation_id uuid not null,
  numero integer,
  avisado_at timestamptz not null default now(),
  enviado boolean not null default false,
  resultado text check (resultado in ('confirmado', 'con_problema', 'sin_respuesta')),
  resultado_at timestamptz
);
create index if not exists atc_bot_ticket_avisos_conv_pend
  on neura.atc_bot_ticket_avisos (conversation_id) where resultado is null;
alter table neura.atc_bot_ticket_avisos enable row level security;
grant select, insert, update, delete on neura.atc_bot_ticket_avisos to service_role;
notify pgrst, 'reload schema';
