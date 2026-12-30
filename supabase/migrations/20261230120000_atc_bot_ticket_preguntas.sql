-- Bot de ATC: preguntas de desarrollo (ticket en "Falta información") que el bot le pasa al
-- cliente, y su respuesta. Una fila por comentario-pregunta (si llegan preguntas nuevas, se vuelve a preguntar).
create table if not exists neura.atc_bot_ticket_preguntas (
  comentario_id uuid primary key references neura.soporte_ticket_comentarios(id) on delete cascade,
  ticket_id uuid not null references neura.soporte_tickets(id) on delete cascade,
  empresa_id uuid not null,
  conversation_id uuid not null,
  numero integer,
  preguntado_at timestamptz not null default now(),
  enviado boolean not null default false,
  respondido_at timestamptz,
  respuesta text
);
create index if not exists atc_bot_ticket_preguntas_conv_pend
  on neura.atc_bot_ticket_preguntas (conversation_id) where respondido_at is null;
alter table neura.atc_bot_ticket_preguntas enable row level security;
grant select, insert, update, delete on neura.atc_bot_ticket_preguntas to service_role;
notify pgrst, 'reload schema';
