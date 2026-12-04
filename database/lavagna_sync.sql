-- 5AHub - Lavagna: le stesse impostazioni su tutti i dispositivi (lavagna, telefoni, PC).
-- Si sincronizzano: studenti, campanelle, orario, conti alla rovescia, video di sfondo,
-- giro delle interrogazioni (estratti, storico, assenti), gruppi e modalità verifica.
--
-- PROTEZIONE: i dati stanno nello schema privato e si leggono/scrivono solo con il
-- CODICE LAVAGNA (salvato cifrato con bcrypt). Dopo 20 codici errati in 15 minuti
-- le richieste vengono bloccate per 15 minuti.
--
-- COME SI USA:
--   1. Sostituisci CAMBIA-QUESTO-CODICE (in fondo) con un codice di almeno 8 caratteri.
--   2. Incolla tutto nel SQL Editor di Supabase ed esegui. Si può rieseguire.
--   3. NON salvare nel repository questo file con il codice vero.
--   4. Sulla lavagna: Impostazioni → Sincronizzazione → inserisci il codice.
-- Per cambiare codice riesegui solo l'ultima istruzione (insert ... on conflict).

create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;

create table if not exists private.hub_board_state (
  key text primary key check (key ~ '^[a-z_]{1,40}$'),
  value jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists private.hub_board_secret (
  id boolean primary key default true check (id),
  pin_hash text not null,
  updated_at timestamptz not null default now()
);
create table if not exists private.hub_board_failures (
  at timestamptz not null default now()
);
revoke all on private.hub_board_state, private.hub_board_secret, private.hub_board_failures from public, anon, authenticated;

-- Restituisce null se il codice è giusto, altrimenti il messaggio d'errore.
-- (Non usa raise: così il tentativo sbagliato resta registrato.)
create or replace function private.hub_board_pin_error(p_pin text) returns text
language plpgsql security definer set search_path = '' as $$
declare h text;
begin
  if (select count(*) from private.hub_board_failures where at > now() - interval '15 minutes') >= 20 then
    return 'Troppi tentativi: riprova tra 15 minuti';
  end if;
  select pin_hash into h from private.hub_board_secret where id;
  if h is null then
    return 'Codice lavagna non ancora impostato nel database';
  end if;
  if coalesce(p_pin, '') = '' or length(p_pin) > 200 or extensions.crypt(p_pin, h) <> h then
    insert into private.hub_board_failures default values;
    delete from private.hub_board_failures where at < now() - interval '1 day';
    return 'Codice lavagna errato';
  end if;
  return null;
end $$;

create or replace function public.hub_board_load(p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err text;
begin
  err := private.hub_board_pin_error(p_pin);
  if err is not null then
    return jsonb_build_object('ok', false, 'error', err);
  end if;
  return jsonb_build_object('ok', true, 'state', coalesce(
    (select jsonb_object_agg(key, jsonb_build_object('value', value, 'at', updated_at)) from private.hub_board_state),
    '{}'::jsonb));
end $$;

create or replace function public.hub_board_save(p_pin text, p_state jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  err text; k text; v jsonb;
  allowed text[] := array['students','bells','timetable','schedule_version','countdowns','bg',
                          'drawn','history','absent','exam','last_groups','group_mode','group_n'];
begin
  err := private.hub_board_pin_error(p_pin);
  if err is not null then
    return jsonb_build_object('ok', false, 'error', err);
  end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object' or octet_length(p_state::text) > 200000 then
    return jsonb_build_object('ok', false, 'error', 'Dati non validi');
  end if;
  for k, v in select e.key, e.value from jsonb_each(p_state) as e loop
    if k = any(allowed) then
      insert into private.hub_board_state as s (key, value, updated_at) values (k, v, now())
      on conflict (key) do update set value = excluded.value, updated_at = now();
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'at', now());
end $$;

revoke all on function private.hub_board_pin_error(text) from public, anon, authenticated;
revoke all on function public.hub_board_load(text) from public;
revoke all on function public.hub_board_save(text, jsonb) from public;
grant execute on function public.hub_board_load(text) to anon, authenticated;
grant execute on function public.hub_board_save(text, jsonb) to anon, authenticated;

-- Codice lavagna (almeno 8 caratteri). Cambialo prima di eseguire!
insert into private.hub_board_secret (id, pin_hash)
values (true, extensions.crypt('CAMBIA-QUESTO-CODICE', extensions.gen_salt('bf')))
on conflict (id) do update set pin_hash = excluded.pin_hash, updated_at = now();

-- Verifiche (facoltative):
-- select public.hub_board_load('il-tuo-codice');
-- select key, updated_at from private.hub_board_state order by key;
