-- 5AHub - correzioni del controllo di dicembre 2026. Si può rieseguire, non elimina contenuti.
-- PREREQUISITI: schema.sql e database/notification_setup.sql già eseguiti.
-- Eseguilo una volta nel SQL Editor di Supabase (progetto jpnisxmmhmrfyhicwtbh).

-- 1. Notifiche push: un dispositivo (endpoint) può essere ripreso dalla sessione anonima attuale.
--    Prima, se lo studente cancellava i dati del sito o reinstallava la PWA, la riga restava legata alla
--    sessione vecchia e l'upsert veniva bloccato dalla RLS. Chi conosce endpoint e chiavi del browser
--    è per forza quel browser, quindi può riprenderne la riga.
create or replace function public.hub_claim_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text,
  p_notify_content boolean default null, p_notify_calendar boolean default null)
returns public.hub_push_subscriptions
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); result public.hub_push_subscriptions;
begin
  if uid is null then raise exception 'Serve una sessione attiva'; end if;
  if p_endpoint is null or p_endpoint not like 'https://%' or length(p_endpoint) not between 12 and 2048 then
    raise exception 'Endpoint non valido';
  end if;
  if coalesce(p_p256dh,'')='' or coalesce(p_auth,'')='' then raise exception 'Chiavi del dispositivo mancanti'; end if;
  insert into public.hub_push_subscriptions as s (endpoint,user_id,p256dh,auth_secret,notify_content,notify_calendar,updated_at)
  values (p_endpoint,uid,p_p256dh,p_auth,coalesce(p_notify_content,true),coalesce(p_notify_calendar,true),now())
  on conflict (endpoint) do update set
    user_id=uid, p256dh=excluded.p256dh, auth_secret=excluded.auth_secret,
    notify_content=coalesce(p_notify_content,s.notify_content),
    notify_calendar=coalesce(p_notify_calendar,s.notify_calendar),
    updated_at=now()
  returning * into result;
  return result;
end $$;
revoke all on function public.hub_claim_push_subscription(text,text,text,boolean,boolean) from public, anon;
grant execute on function public.hub_claim_push_subscription(text,text,text,boolean,boolean) to authenticated;

-- 3. Storage: al massimo 20 file ogni 24 ore per sessione, come per i materiali.
--    (Non ferma chi crea sessioni nuove: per quello serve un CAPTCHA, vedi README.)
create or replace function private.hub_recent_uploads() returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from storage.objects o
   where o.bucket_id='hub-materials' and o.owner_id=(select auth.uid())::text
     and o.created_at>now()-interval '24 hours';
$$;
revoke all on function private.hub_recent_uploads() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.hub_recent_uploads() to authenticated;
drop policy if exists "hub_author_upload_files" on storage.objects;
create policy "hub_author_upload_files" on storage.objects
  for insert to authenticated
  with check(bucket_id='hub-materials' and owner_id=(select auth.uid())::text
  and (storage.foldername(name))[1]=(select auth.uid())::text
  and (select private.hub_recent_uploads()) < 20);

-- 5. Materie della Maturità allineate ai nomi di Notion.
update public.hub_materials set subject='English' where subject='Inglese';
update public.hub_materials set subject='T.P.S.I.' where subject='TPSI';

-- Verifiche:
-- select proname from pg_proc where proname='hub_claim_push_subscription';
-- select subject,count(*) from public.hub_materials group by 1 order by 1;
