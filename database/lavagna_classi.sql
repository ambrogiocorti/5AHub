-- 5AHub Lavagna — PIÙ CLASSI nello stesso database.
-- Ogni classe ha un codice (es. 4b), un nome e il suo codice lavagna; i dati della lavagna
-- (orario, campanelle, studenti, video, tema, calendario…) sono separati per classe.
-- La 5A diventa la classe «5a» e mantiene dati e codice lavagna attuali.
-- Il CODICE AMMINISTRATORE apre tutte le classi e permette di crearle dalle Impostazioni.
--
-- PRIMA DI ESEGUIRE: scegli il tuo codice amministratore e scrivilo QUI SOTTO al posto di
-- CAMBIA-CODICE-AMMINISTRATORE (solo in questa riga). Lungo e diverso dal codice della 5A.
-- Se lo lasci così, non viene impostato (puoi rieseguire il file in seguito).
-- Richiede lavagna_sync.sql e lavagna_extra.sql già eseguiti. Si può rieseguire.

do $$
declare
  admin_code text := 'CAMBIA-CODICE-AMMINISTRATORE';   -- ← il tuo codice amministratore
begin
  create table if not exists private.hub_admin (
    id boolean primary key default true check (id),
    pin_hash text not null,
    updated_at timestamptz not null default now()
  );
  revoke all on private.hub_admin from public, anon, authenticated;
  if admin_code <> 'CAMBIA-CODICE-AMMINISTRATORE' and length(admin_code) >= 6 then
    insert into private.hub_admin (id, pin_hash) values (true, extensions.crypt(admin_code, extensions.gen_salt('bf')))
    on conflict (id) do update set pin_hash = excluded.pin_hash, updated_at = now();
  end if;
end $$;

-- 1) CLASSI -------------------------------------------------------------------
create table if not exists private.hub_classes (
  id text primary key check (id ~ '^[a-z0-9-]{1,20}$'),
  name text not null check (length(name) between 1 and 40),
  pin_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
revoke all on private.hub_classes from public, anon, authenticated;
-- La 5A con il codice lavagna di sempre.
insert into private.hub_classes (id, name, pin_hash)
select '5a', '5A', pin_hash from private.hub_board_secret where id
on conflict (id) do nothing;

-- 2) STATO DELLA LAVAGNA PER CLASSE --------------------------------------------
alter table private.hub_board_state add column if not exists class text not null default '5a';
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'hub_board_state_pkey'
             and conrelid = 'private.hub_board_state'::regclass and array_length(conkey, 1) = 1) then
    alter table private.hub_board_state drop constraint hub_board_state_pkey;
    alter table private.hub_board_state add constraint hub_board_state_pkey primary key (class, key);
  end if;
end $$;
alter table private.hub_board_failures add column if not exists class text;
alter table private.hub_board_errors add column if not exists class text;

-- 3) CONTROLLO DEI CODICI ------------------------------------------------------
-- Restituisce null se il codice va bene (codice amministratore oppure codice della classe).
create or replace function private.hub_is_admin(p_pin text) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (select 1 from private.hub_admin a where a.id and coalesce(p_pin, '') <> ''
                 and length(p_pin) <= 200 and extensions.crypt(p_pin, a.pin_hash) = a.pin_hash);
$$;
create or replace function private.hub_class_error(p_pin text, p_class text) returns text
language plpgsql security definer set search_path = '' as $$
declare h text; c text := lower(coalesce(p_class, '5a'));
begin
  if (select count(*) from private.hub_board_failures
      where at > now() - interval '15 minutes' and coalesce(class, '5a') = c) >= 20 then
    return 'Troppi tentativi: riprova tra 15 minuti';
  end if;
  select pin_hash into h from private.hub_classes where id = c;
  if h is null then return 'Classe «' || c || '» non trovata'; end if;
  if private.hub_is_admin(p_pin) then return null; end if;
  if coalesce(p_pin, '') = '' or length(p_pin) > 200 or extensions.crypt(p_pin, h) <> h then
    insert into private.hub_board_failures (class) values (c);
    delete from private.hub_board_failures where at < now() - interval '1 day';
    return 'Codice lavagna errato';
  end if;
  return null;
end $$;
-- Compatibilità con le funzioni già installate (registro errori, appunti): codice della 5A.
create or replace function private.hub_board_pin_error(p_pin text) returns text
language sql security definer set search_path = '' as $$ select private.hub_class_error(p_pin, '5a'); $$;
revoke all on function private.hub_is_admin(text), private.hub_class_error(text, text), private.hub_board_pin_error(text) from public, anon, authenticated;

-- 4) LETTURA E SALVATAGGIO (con classe; senza classe = 5A) ---------------------
drop function if exists public.hub_board_load(text);
drop function if exists public.hub_board_save(text, jsonb);
create or replace function public.hub_board_load(p_pin text, p_class text default '5a') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err text; c text := lower(coalesce(p_class, '5a'));
begin
  err := private.hub_class_error(p_pin, c);
  if err is not null then return jsonb_build_object('ok', false, 'error', err); end if;
  return jsonb_build_object('ok', true, 'class', c,
    'name', (select name from private.hub_classes where id = c),
    'admin', private.hub_is_admin(p_pin),
    'state', coalesce((select jsonb_object_agg(key, jsonb_build_object('value', value, 'at', updated_at))
                       from private.hub_board_state where class = c), '{}'::jsonb));
end $$;
create or replace function public.hub_board_save(p_pin text, p_state jsonb, p_class text default '5a') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  err text; k text; v jsonb; c text := lower(coalesce(p_class, '5a'));
  allowed text[] := array['students','bells','timetable','schedule_version','countdowns','bg',
                          'drawn','history','absent','exam','last_groups','group_mode','group_n','profile'];
begin
  err := private.hub_class_error(p_pin, c);
  if err is not null then return jsonb_build_object('ok', false, 'error', err); end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object' or octet_length(p_state::text) > 200000 then
    return jsonb_build_object('ok', false, 'error', 'Dati non validi');
  end if;
  for k, v in select e.key, e.value from jsonb_each(p_state) as e loop
    if k = any(allowed) then
      insert into private.hub_board_state as s (class, key, value, updated_at) values (c, k, v, now())
      on conflict (class, key) do update set value = excluded.value, updated_at = now();
    end if;
  end loop;
  return jsonb_build_object('ok', true, 'at', now());
end $$;
revoke all on function public.hub_board_load(text, text), public.hub_board_save(text, jsonb, text) from public;
grant execute on function public.hub_board_load(text, text), public.hub_board_save(text, jsonb, text) to anon, authenticated;

-- Per le funzioni del server (appunti, video): controllo codice + classe.
drop function if exists public.hub_board_pin_ok(text);
create or replace function public.hub_board_pin_ok(p_pin text, p_class text default '5a') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err text;
begin
  err := private.hub_class_error(p_pin, p_class);
  return jsonb_build_object('ok', err is null, 'error', err);
end $$;
revoke all on function public.hub_board_pin_ok(text, text) from public, anon, authenticated;
grant execute on function public.hub_board_pin_ok(text, text) to service_role;

-- 5) REGISTRO ERRORI PER CLASSE --------------------------------------------------
-- Amministratore: tutte le classi. Codice di una classe: solo quella classe.
create or replace function public.hub_board_log(p_entries jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e jsonb; n int := 0;
begin
  if jsonb_typeof(p_entries) <> 'array' then return jsonb_build_object('ok', false); end if;
  if (select count(*) from private.hub_board_errors where at > now() - interval '1 hour') >= 400 then
    return jsonb_build_object('ok', false, 'error', 'limite');
  end if;
  for e in select * from jsonb_array_elements(p_entries) limit 10 loop
    insert into private.hub_board_errors (device, app, view, kind, message, detail, class)
    values (left(e->>'device', 120), left(e->>'app', 40), left(e->>'view', 40), left(e->>'kind', 40),
            left(e->>'message', 500), left(e->>'detail', 2000), left(lower(e->>'class'), 20));
    n := n + 1;
  end loop;
  delete from private.hub_board_errors where at < now() - interval '60 days';
  return jsonb_build_object('ok', true, 'saved', n);
end $$;
drop function if exists public.hub_board_errors_list(text, int);
drop function if exists public.hub_board_errors_clear(text);
create or replace function public.hub_board_errors_list(p_pin text, p_limit int default 60, p_class text default '5a') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err text; adm boolean := private.hub_is_admin(p_pin); c text := lower(coalesce(p_class, '5a'));
begin
  if not adm then
    err := private.hub_class_error(p_pin, c);
    if err is not null then return jsonb_build_object('ok', false, 'error', err); end if;
  end if;
  return jsonb_build_object('ok', true, 'admin', adm,
    'total', (select count(*) from private.hub_board_errors where adm or coalesce(class, '5a') = c),
    'items', coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
      select id, at, device, app, view, kind, message, detail, class from private.hub_board_errors
      where adm or coalesce(class, '5a') = c
      order by at desc limit least(greatest(coalesce(p_limit, 60), 1), 200)) x), '[]'::jsonb));
end $$;
create or replace function public.hub_board_errors_clear(p_pin text, p_class text default '5a') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err text; adm boolean := private.hub_is_admin(p_pin); c text := lower(coalesce(p_class, '5a')); n int;
begin
  if not adm then
    err := private.hub_class_error(p_pin, c);
    if err is not null then return jsonb_build_object('ok', false, 'error', err); end if;
  end if;
  delete from private.hub_board_errors where adm or coalesce(class, '5a') = c;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;
revoke all on function public.hub_board_errors_list(text, int, text), public.hub_board_errors_clear(text, text) from public;
grant execute on function public.hub_board_errors_list(text, int, text), public.hub_board_errors_clear(text, text) to anon, authenticated;

-- 6) GESTIONE CLASSI (solo codice amministratore) -----------------------------------
create or replace function public.hub_admin_classes(p_admin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.hub_is_admin(p_admin) then
    insert into private.hub_board_failures (class) values ('admin');
    return jsonb_build_object('ok', false, 'error', 'Codice amministratore errato');
  end if;
  return jsonb_build_object('ok', true, 'items', coalesce((select jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'created_at', c.created_at,
      'last_update', (select max(s.updated_at) from private.hub_board_state s where s.class = c.id))
      order by c.id) from private.hub_classes c), '[]'::jsonb));
end $$;
-- Crea o aggiorna una classe. p_pin vuoto = lascia il codice lavagna attuale.
create or replace function public.hub_admin_class_save(p_admin text, p_id text, p_name text, p_pin text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c text := lower(trim(coalesce(p_id, '')));
begin
  if not private.hub_is_admin(p_admin) then return jsonb_build_object('ok', false, 'error', 'Codice amministratore errato'); end if;
  if c !~ '^[a-z0-9-]{1,20}$' then return jsonb_build_object('ok', false, 'error', 'Codice classe: solo lettere minuscole, numeri e trattino (es. 4b-inf)'); end if;
  if length(trim(coalesce(p_name, ''))) not between 1 and 40 then return jsonb_build_object('ok', false, 'error', 'Nome classe mancante'); end if;
  if coalesce(p_pin, '') <> '' and length(p_pin) < 4 then return jsonb_build_object('ok', false, 'error', 'Codice lavagna troppo corto (almeno 4 caratteri)'); end if;
  if not exists (select 1 from private.hub_classes where id = c) and coalesce(p_pin, '') = '' then
    return jsonb_build_object('ok', false, 'error', 'Per una classe nuova serve il codice lavagna');
  end if;
  insert into private.hub_classes (id, name, pin_hash)
  values (c, trim(p_name), extensions.crypt(p_pin, extensions.gen_salt('bf')))
  on conflict (id) do update set name = excluded.name,
    pin_hash = case when coalesce(p_pin, '') = '' then private.hub_classes.pin_hash else excluded.pin_hash end,
    updated_at = now();
  if c = '5a' and coalesce(p_pin, '') <> '' then
    update private.hub_board_secret set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf')), updated_at = now() where id;
  end if;
  return jsonb_build_object('ok', true, 'id', c);
end $$;
create or replace function public.hub_admin_class_delete(p_admin text, p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c text := lower(coalesce(p_id, ''));
begin
  if not private.hub_is_admin(p_admin) then return jsonb_build_object('ok', false, 'error', 'Codice amministratore errato'); end if;
  if c = '5a' then return jsonb_build_object('ok', false, 'error', 'La 5A non si può eliminare'); end if;
  delete from private.hub_board_state where class = c;
  delete from private.hub_classes where id = c;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.hub_admin_classes(text), public.hub_admin_class_save(text, text, text, text), public.hub_admin_class_delete(text, text) from public;
grant execute on function public.hub_admin_classes(text), public.hub_admin_class_save(text, text, text, text), public.hub_admin_class_delete(text, text) to anon, authenticated;

-- 7) VIDEO DI SFONDO CARICATI DALLE CLASSI ------------------------------------------
-- Cartella pubblica «sfondi»: ogni classe carica il suo video (max 50 MB) dalle Impostazioni,
-- tramite la funzione lavagna-appunti che controlla il codice lavagna.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sfondi', 'sfondi', true, 52428800, array['video/mp4', 'video/webm'])
on conflict (id) do update set public = true, file_size_limit = 52428800, allowed_mime_types = array['video/mp4', 'video/webm'];

-- Classi esistenti:  select id, name, created_at from private.hub_classes order by id;
