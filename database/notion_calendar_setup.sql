-- 5AHub - Notion "Calendario Scuola" -> Google Calendar, un calendario pubblico colorato per materia.
-- PREREQUISITI:
--   1. database/notification_setup.sql e database/push_realtime_setup.sql già eseguiti
--      (servono hub_push_events, hub_push_state e il segreto Vault hub_notify_token).
--   2. Edge Function notion-calendar pubblicata (workflow .github/workflows/deploy-notion-calendar.yml).
-- Non elimina dati esistenti. Si può rieseguire.

-- Calendari per materia creati dalla funzione. Gli ID sono pubblici (calendari pubblici),
-- quindi il sito li legge con la chiave publishable per colorare il calendario incorporato.
create table if not exists public.hub_calendar_sources (
  subject text primary key,
  calendar_id text not null unique,
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default now()
);
alter table public.hub_calendar_sources enable row level security;
revoke all on public.hub_calendar_sources from anon, authenticated;
grant select on public.hub_calendar_sources to anon, authenticated;
grant all on public.hub_calendar_sources to service_role;
drop policy if exists hub_calendar_sources_read on public.hub_calendar_sources;
create policy hub_calendar_sources_read on public.hub_calendar_sources for select to anon, authenticated using (true);

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Ogni minuto: stesso token Vault di hub-notifications, URL derivato da hub_notify_endpoint.
select cron.unschedule('5ahub-notion-calendar') where exists (select 1 from cron.job where jobname='5ahub-notion-calendar');
select cron.schedule(
 '5ahub-notion-calendar',
 '* * * * *',
 $job$
 select net.http_post(
   url := replace((select decrypted_secret from vault.decrypted_secrets where name='hub_notify_endpoint' limit 1),
                  '/hub-notifications', '/notion-calendar'),
   headers := jsonb_build_object('Content-Type','application/json',
       'x-5ahub-secret',(select decrypted_secret from vault.decrypted_secrets where name='hub_notify_token' limit 1)),
   body := '{}'::jsonb,
   timeout_milliseconds := 30000
 );
 $job$
);

-- Verifiche:
-- select jobname,schedule,active from cron.job where jobname='5ahub-notion-calendar';
-- select * from public.hub_calendar_sources order by subject;
-- select status_code, left(content,300) from net._http_response order by created desc limit 5;
