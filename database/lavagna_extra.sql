-- 5AHub Lavagna — registro errori, appunti in PDF e proiezione senza cavi.
-- Incolla tutto in Supabase → SQL Editor → Run. Si può eseguire più volte senza danni.
-- Richiede lavagna_sync.sql (codice lavagna) già installato.

create schema if not exists private;

-- 1) REGISTRO ERRORI ---------------------------------------------------------
-- La lavagna invia qui errori, blocchi e crash (modello, versione Android, schermata, ora).
-- Per leggerli: Table Editor → schema «private» → hub_board_errors (oppure la query in fondo).
create table if not exists private.hub_board_errors (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  device text,
  app text,
  view text,
  kind text,
  message text,
  detail text
);
create index if not exists hub_board_errors_at on private.hub_board_errors (at desc);
revoke all on private.hub_board_errors from public, anon, authenticated;

-- Scrittura pubblica ma limitata: max 10 voci per chiamata, testi accorciati,
-- max 400 voci all'ora in tutto; le voci più vecchie di 60 giorni vengono cancellate.
create or replace function public.hub_board_log(p_entries jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e jsonb; n int := 0;
begin
  if jsonb_typeof(p_entries) <> 'array' then return jsonb_build_object('ok', false); end if;
  if (select count(*) from private.hub_board_errors where at > now() - interval '1 hour') >= 400 then
    return jsonb_build_object('ok', false, 'error', 'limite');
  end if;
  for e in select * from jsonb_array_elements(p_entries) limit 10 loop
    insert into private.hub_board_errors (device, app, view, kind, message, detail)
    values (left(e->>'device', 120), left(e->>'app', 40), left(e->>'view', 40), left(e->>'kind', 40),
            left(e->>'message', 500), left(e->>'detail', 2000));
    n := n + 1;
  end loop;
  delete from private.hub_board_errors where at < now() - interval '60 days';
  return jsonb_build_object('ok', true, 'saved', n);
end $$;
revoke all on function public.hub_board_log(jsonb) from public;
grant execute on function public.hub_board_log(jsonb) to anon, authenticated;

-- Lettura dalle Impostazioni della lavagna (serve il codice lavagna).
create or replace function public.hub_board_errors_list(p_pin text, p_limit int default 60) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err text;
begin
  err := private.hub_board_pin_error(p_pin);
  if err is not null then return jsonb_build_object('ok', false, 'error', err); end if;
  return jsonb_build_object('ok', true,
    'total', (select count(*) from private.hub_board_errors),
    'items', coalesce((select jsonb_agg(to_jsonb(e) order by e.at desc) from (
      select id, at, device, app, view, kind, message, detail from private.hub_board_errors
      order by at desc limit least(greatest(coalesce(p_limit, 60), 1), 200)) e), '[]'::jsonb));
end $$;

create or replace function public.hub_board_errors_clear(p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err text; n int;
begin
  err := private.hub_board_pin_error(p_pin);
  if err is not null then return jsonb_build_object('ok', false, 'error', err); end if;
  delete from private.hub_board_errors where true;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;
revoke all on function public.hub_board_errors_list(text, int) from public;
revoke all on function public.hub_board_errors_clear(text) from public;
grant execute on function public.hub_board_errors_list(text, int) to anon, authenticated;
grant execute on function public.hub_board_errors_clear(text) to anon, authenticated;

-- 2) APPUNTI IN PDF ----------------------------------------------------------
-- Cartella pubblica «appunti»: chi ha il link (QR sulla lavagna) scarica il PDF.
-- Caricare è possibile solo dalla funzione «lavagna-appunti», che controlla il codice lavagna.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('appunti', 'appunti', true, 26214400, array['application/pdf'])
on conflict (id) do update set public = true, file_size_limit = 26214400, allowed_mime_types = array['application/pdf'];

-- Controllo del codice per la funzione (solo service_role, non esposto alla pagina).
create or replace function public.hub_board_pin_ok(p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare err text;
begin
  err := private.hub_board_pin_error(p_pin);
  return jsonb_build_object('ok', err is null, 'error', err);
end $$;
revoke all on function public.hub_board_pin_ok(text) from public, anon, authenticated;
grant execute on function public.hub_board_pin_ok(text) to service_role;

-- 3) PROIEZIONE SENZA CAVI (relay TURN di Cloudflare) -------------------------
-- La funzione lavagna-appunti rilascia credenziali temporanee per il relay solo se
-- non se ne sono già date 150 nell'ultima ora (protezione dall'abuso del traffico gratuito).
create table if not exists private.hub_ice_issued (at timestamptz not null default now());
revoke all on private.hub_ice_issued from public, anon, authenticated;
create or replace function public.hub_ice_issue() returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from private.hub_ice_issued where at > now() - interval '1 hour') >= 150 then return false; end if;
  insert into private.hub_ice_issued default values;
  delete from private.hub_ice_issued where at < now() - interval '1 day';
  return true;
end $$;
revoke all on function public.hub_ice_issue() from public, anon, authenticated;
grant execute on function public.hub_ice_issue() to service_role;

-- Ultimi errori:
-- select at, device, app, view, kind, message from private.hub_board_errors order by at desc limit 50;
