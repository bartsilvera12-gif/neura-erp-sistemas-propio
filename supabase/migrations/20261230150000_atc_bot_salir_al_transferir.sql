-- Bot de ATC: si la conversación pasa a otra cola (ej: la transfieren a comercial) o la toma un
-- asesor a mano, deja de estar en modo bot y queda con el asesor.
create or replace function neura.atc_bot_salir_si_cambia()
returns trigger language plpgsql as $$
begin
  if new.atc_bot_atiende and (
       (new.queue_id is distinct from old.queue_id
        and not exists (select 1 from neura.atc_bot_config c where c.empresa_id = new.empresa_id and c.queue_id = new.queue_id))
     ) then
    new.atc_bot_atiende := false;
  end if;
  return new;
end $$;

drop trigger if exists trg_atc_bot_salir_si_cambia on neura.chat_conversations;
create trigger trg_atc_bot_salir_si_cambia
  before update of queue_id on neura.chat_conversations
  for each row execute function neura.atc_bot_salir_si_cambia();

-- Las que ya quedaron colgadas en modo bot fuera de la cola de ATC.
update neura.chat_conversations v set atc_bot_atiende = false
 where v.atc_bot_atiende
   and not exists (select 1 from neura.atc_bot_config c where c.empresa_id = v.empresa_id and c.queue_id = v.queue_id);
