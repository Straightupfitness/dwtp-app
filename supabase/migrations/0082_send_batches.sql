-- December 16: safer broadcast sending. Each batch is claimed in the database first ("sending"), then sent, then
-- marked "sent", so a slow or failed step can never send the same person the email twice.
-- Also: contacts with no email are never queued.

create or replace function public.queue_broadcast(b uuid) returns integer language plpgsql security definer set search_path = public as $$
declare n integer; inc text[]; exc text[];
begin
  select include_tags, exclude_tags into inc, exc from public.email_broadcasts where id = b;
  insert into public.email_sends (broadcast_id, contact_id)
  select b, c.id from public.contacts c
  where c.subscribed and coalesce(c.email, '') <> '' and (cardinality(inc) = 0 or c.tags && inc) and not (c.tags && exc)
  on conflict do nothing;
  select count(*) into n from public.email_sends where broadcast_id = b;
  update public.email_broadcasts set recipients = n where id = b;
  return n;
end $$;
revoke execute on function public.queue_broadcast(uuid) from public, anon, authenticated;

-- Takes the next batch of people still waiting and marks them "sending" (nobody else can take them).
create or replace function public.claim_send_batch(b uuid, n integer)
returns table (contact_id uuid, email text, first_name text, unsub_token text, subscribed boolean)
language sql security definer set search_path = public as $$
  with picked as (
    select s.contact_id from public.email_sends s
    where s.broadcast_id = b and s.status = 'queued'
    order by s.contact_id limit n for update skip locked
  ), upd as (
    update public.email_sends s set status = 'sending' from picked p
    where s.broadcast_id = b and s.contact_id = p.contact_id returning s.contact_id
  )
  select c.id, c.email, c.first_name, c.unsub_token::text, c.subscribed from upd join public.contacts c on c.id = upd.contact_id
$$;
revoke execute on function public.claim_send_batch(uuid, integer) from public, anon, authenticated;

-- Marks a batch: "sent" after Mailgun took it, back to "queued" if Mailgun refused it, or "failed" with a reason.
create or replace function public.set_send_status(b uuid, ids uuid[], st text, reason text default null)
returns integer language sql security definer set search_path = public as $$
  with u as (
    update public.email_sends set status = st, failed_reason = coalesce(reason, failed_reason)
    where broadcast_id = b and contact_id = any(ids) and status in ('sending', 'queued') returning 1
  ) select count(*)::int from u
$$;
revoke execute on function public.set_send_status(uuid, uuid[], text, text) from public, anon, authenticated;
