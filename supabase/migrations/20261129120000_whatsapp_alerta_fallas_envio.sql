-- Aviso a soporte cuando el bot de WhatsApp de un sistema no logra enviar mensajes (ticket #780).
-- El 29/11 de 08:52 a 09:50 fallaron envíos hacia Meta ("fetch failed") en 6 sistemas y nadie se
-- enteró hasta que los clientes reclamaron. Cada 5 minutos se revisan todos los schemas con bot:
-- con 5 o más `flow_send_failed` en los últimos 10 minutos se avisa por la campanita del ERP a
-- Soporte y Operaciones. Como mucho un aviso por sistema por hora.
--
-- Cada schema tiene además el índice parcial idx_chat_flow_events_send_failed (created_at) WHERE
-- event_type = 'flow_send_failed' (creado con CONCURRENTLY, fuera de esta migración), para que la
-- revisión no recorra toda la tabla.

create table if not exists neura.whatsapp_alertas_envio (
  id bigserial primary key,
  schema_name text not null,
  fallas integer not null,
  created_at timestamptz not null default now()
);
create index if not exists whatsapp_alertas_envio_schema_created
  on neura.whatsapp_alertas_envio (schema_name, created_at desc);

create or replace function neura.whatsapp_alertar_fallas_envio()
returns void
language plpgsql
security definer
set search_path = neura, public
as $$
declare
  c_empresa constant uuid := '9fd29108-4b0f-4faf-9eee-c509f6227d47';
  c_minimo constant integer := 5;
  dest uuid[];
  s text;
  n integer;
  errores text;
begin
  select array_agg(id) into dest
    from neura.usuarios
   where empresa_id = c_empresa
     and estado ilike 'activo'
     and lower(coalesce(area, '')) in ('soporte', 'operaciones');
  if dest is null then
    return;
  end if;

  for s in
    select table_schema from information_schema.tables where table_name = 'chat_flow_events'
  loop
    begin
      execute format(
        'select count(*), string_agg(distinct left(coalesce(payload->>''error_message'', ''?''), 60), '' / '')
           from %I.chat_flow_events
          where event_type = ''flow_send_failed'' and created_at > now() - interval ''10 minutes''', s)
        into n, errores;
    exception when others then
      continue; -- un schema con la tabla distinta no frena la revisión de los demás
    end;

    if n >= c_minimo and not exists (
      select 1 from neura.whatsapp_alertas_envio
       where schema_name = s and created_at > now() - interval '60 minutes'
    ) then
      insert into neura.whatsapp_alertas_envio (schema_name, fallas) values (s, n);
      insert into neura.usuario_notificaciones (empresa_id, usuario_id, tipo, titulo, cuerpo, metadata)
      select c_empresa, u, 'soporte_revision',
             left(format('WhatsApp: %s envíos fallidos en %s', n, s), 200),
             left(format('En los últimos 10 minutos el bot no pudo enviar %s mensajes (%s). Revisar chats trabados y compras sin ticket.', n, coalesce(errores, '?')), 300),
             jsonb_build_object('alerta', 'whatsapp_envio', 'schema', s, 'fallas', n)
        from unnest(dest) as u;
    end if;
  end loop;
end;
$$;

revoke all on function neura.whatsapp_alertar_fallas_envio() from public;

select cron.schedule('whatsapp-alerta-fallas-envio', '*/5 * * * *', 'select neura.whatsapp_alertar_fallas_envio()');
