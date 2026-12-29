-- Bot de IA de Atención al Cliente (cola "atencion al cliente").
-- Aditivo e idempotente. El bot queda APAGADO (activo = false) hasta que alguien lo prenda.
--
--  · atc_bot_config: una fila por empresa. activo, cola, si sólo atiende fuera de horario e
--    instrucciones extra. Sólo la toca el servidor (service role).
--  · chat_conversations.atc_bot_atiende: true mientras el bot lleva la conversación. Lo apaga
--    el bot al pasar a un asesor, el asesor con "Tomar conversación", o cuando un asesor escribe.
--  · chat_conversations.atc_bot_pidio_asesor_at: cuándo el bot pidió un asesor (para el aviso).

create table if not exists neura.atc_bot_config (
  empresa_id uuid primary key,
  activo boolean not null default false,
  queue_id uuid,
  solo_fuera_de_horario boolean not null default false,
  instrucciones text,
  usuario_bot_id uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
revoke all on neura.atc_bot_config from anon, authenticated, public;
grant select, insert, update on neura.atc_bot_config to service_role;

alter table neura.chat_conversations add column if not exists atc_bot_atiende boolean not null default false;
alter table neura.chat_conversations add column if not exists atc_bot_pidio_asesor_at timestamptz;
create index if not exists chat_conversations_atc_bot_idx
  on neura.chat_conversations (empresa_id) where atc_bot_atiende;

insert into neura.atc_bot_config (empresa_id, activo, queue_id, usuario_bot_id)
values ('9fd29108-4b0f-4faf-9eee-c509f6227d47', false,
        '22c277ed-1250-4269-849c-772907128284', '178f9d2b-1da7-4b9c-b0de-43f066edad6d')
on conflict (empresa_id) do nothing;

notify pgrst, 'reload schema';

-- Quienes reciben siempre el aviso de "necesita un asesor" (Juliana Contreras).
alter table neura.atc_bot_config add column if not exists avisar_tambien uuid[] not null default '{}';
update neura.atc_bot_config set avisar_tambien = array['84b2e1ba-8794-4f08-8b72-0bff414711fd'::uuid]
  where empresa_id = '9fd29108-4b0f-4faf-9eee-c509f6227d47' and avisar_tambien = '{}';
notify pgrst, 'reload schema';
