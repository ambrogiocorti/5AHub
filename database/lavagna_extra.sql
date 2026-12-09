-- 5AHub Lavagna — registro errori e appunti in PDF.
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

-- Ultimi errori:
-- select at, device, app, view, kind, message from private.hub_board_errors order by at desc limit 50;
