-- 5AHub Lavagna — LAVAGNE CONFIGURATE DALL'AMMINISTRATORE.
-- Una lavagna nuova si configura una sola volta con il codice amministratore: sceglie (o crea)
-- la classe e riceve una CHIAVE SUA, valida solo per quella classe. Il codice amministratore non
-- resta sulla lavagna. Dal pannello riservato (gestione.html) si vedono e si scollegano le lavagne.
-- Richiede lavagna_classi.sql già eseguito. Si può rieseguire.

create table if not exists private.hub_board_devices (
  id uuid primary key default gen_random_uuid(),
  class text not null references private.hub_classes(id) on delete cascade,
  token_hash text not null unique,              -- sha256 della chiave (la chiave non è salvata)
  label text not null default 'Lavagna',
  created_at timestamptz not null default now(),
  last_seen timestamptz
);
revoke all on private.hub_board_devices from public, anon, authenticated;

-- Codice valido per la classe: amministratore, chiave di una lavagna di quella classe,
-- oppure il codice lavagna della classe (come prima, per le lavagne della 5A già collegate).
create or replace function private.hub_class_error(p_pin text, p_class text) returns text
language plpgsql security definer set search_path = '' as $$
declare h text; c text := lower(coalesce(p_class, '5a')); dev uuid;
begin
  if (select count(*) from private.hub_board_failures
      where at > now() - interval '15 minutes' and coalesce(class, '5a') = c) >= 20 then
    return 'Troppi tentativi: riprova tra 15 minuti';
  end if;
  select pin_hash into h from private.hub_classes where id = c;
  if h is null then return 'Classe non trovata'; end if;
  if coalesce(p_pin, '') = '' or length(p_pin) > 200 then return 'Codice lavagna mancante'; end if;
  if p_pin like 'lv1.%' then
    select id into dev from private.hub_board_devices
    where class = c and token_hash = encode(extensions.digest(p_pin, 'sha256'), 'hex');
    if dev is not null then
      update private.hub_board_devices set last_seen = now() where id = dev and (last_seen is null or last_seen < now() - interval '10 minutes');
      return null;
    end if;
  elsif private.hub_is_admin(p_pin) or extensions.crypt(p_pin, h) = h then
    return null;
  end if;
  insert into private.hub_board_failures (class) values (c);
  delete from private.hub_board_failures where at < now() - interval '1 day';
  return case when p_pin like 'lv1.%' then 'Questa lavagna è stata scollegata: va configurata di nuovo' else 'Codice lavagna errato' end;
end $$;
revoke all on function private.hub_class_error(text, text) from public, anon, authenticated;

-- Configurazione di una lavagna (codice amministratore): restituisce la chiave della lavagna.
create or replace function public.hub_admin_device_register(p_admin text, p_class text, p_label text default 'Lavagna') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c text := lower(coalesce(p_class, '')); tok text;
begin
  if not private.hub_is_admin(p_admin) then
    insert into private.hub_board_failures (class) values ('admin');
    return jsonb_build_object('ok', false, 'error', 'Codice amministratore errato');
  end if;
  if not exists (select 1 from private.hub_classes where id = c) then return jsonb_build_object('ok', false, 'error', 'Classe non trovata'); end if;
  tok := 'lv1.' || translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');
  insert into private.hub_board_devices (class, token_hash, label)
  values (c, encode(extensions.digest(tok, 'sha256'), 'hex'), left(coalesce(nullif(trim(p_label), ''), 'Lavagna'), 60));
  return jsonb_build_object('ok', true, 'token', tok, 'class', c, 'name', (select name from private.hub_classes where id = c));
end $$;

create or replace function public.hub_admin_devices(p_admin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.hub_is_admin(p_admin) then return jsonb_build_object('ok', false, 'error', 'Codice amministratore errato'); end if;
  return jsonb_build_object('ok', true, 'items', coalesce((select jsonb_agg(jsonb_build_object(
    'id', d.id, 'class', d.class, 'label', d.label, 'created_at', d.created_at, 'last_seen', d.last_seen) order by d.class, d.created_at)
    from private.hub_board_devices d), '[]'::jsonb));
end $$;

create or replace function public.hub_admin_device_revoke(p_admin text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.hub_is_admin(p_admin) then return jsonb_build_object('ok', false, 'error', 'Codice amministratore errato'); end if;
  delete from private.hub_board_devices where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.hub_admin_device_register(text, text, text), public.hub_admin_devices(text), public.hub_admin_device_revoke(text, uuid) from public;
grant execute on function public.hub_admin_device_register(text, text, text), public.hub_admin_devices(text), public.hub_admin_device_revoke(text, uuid) to anon, authenticated;

-- Le lavagne non ricevono mai l'elenco delle classi né sanno di essere «amministratore».
create or replace function public.hub_board_load(p_pin text, p_class text default '5a') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err text; c text := lower(coalesce(p_class, '5a'));
begin
  err := private.hub_class_error(p_pin, c);
  if err is not null then return jsonb_build_object('ok', false, 'error', err); end if;
  return jsonb_build_object('ok', true, 'class', c,
    'name', (select name from private.hub_classes where id = c),
    'state', coalesce((select jsonb_object_agg(key, jsonb_build_object('value', value, 'at', updated_at))
                       from private.hub_board_state where class = c), '{}'::jsonb));
end $$;

-- Lavagne collegate:  select class, label, created_at, last_seen from private.hub_board_devices order by class;
