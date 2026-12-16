-- December 16: Mailgun's receipts in one quick database call each, so a big send can't overwhelm the app.
-- "Delivered" receipts are no longer stored one by one (that was 1 per person, all at once): "sent" minus
-- "didn't get it" is the delivered count.

create or replace function public.record_email_event(p_broadcast uuid, p_contact uuid, p_event text, p_url text, p_at timestamptz, p_mg text, p_reason text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.email_events (broadcast_id, contact_id, event, url, at, mg_id)
  values (p_broadcast, p_contact, p_event, p_url, p_at, p_mg) on conflict (mg_id) do nothing;
  if not found then return false; end if;
  if p_event = 'opened' then
    if p_broadcast is not null then update public.email_sends set opened_at = p_at where broadcast_id = p_broadcast and contact_id = p_contact and opened_at is null; end if;
    update public.contacts set last_open_at = p_at where id = p_contact and (last_open_at is null or last_open_at < p_at);
  elsif p_event = 'clicked' then
    if p_broadcast is not null then update public.email_sends set clicked_at = p_at, opened_at = coalesce(opened_at, p_at) where broadcast_id = p_broadcast and contact_id = p_contact and clicked_at is null; end if;
    update public.contacts set last_click_at = p_at where id = p_contact and (last_click_at is null or last_click_at < p_at);
  elsif p_event = 'bounced' and p_broadcast is not null then
    update public.email_sends set status = 'failed', failed_reason = left(coalesce(p_reason, 'bounced'), 200) where broadcast_id = p_broadcast and contact_id = p_contact;
  end if;
  return true;
end $$;
revoke execute on function public.record_email_event(uuid, uuid, text, text, timestamptz, text, text) from public, anon, authenticated;

create or replace function public.broadcast_stats() returns json language sql stable security invoker set search_path = public as $$
  select coalesce(json_object_agg(broadcast_id, s), '{}') from (
    select broadcast_id, json_build_object(
      'sent', count(*) filter (where status in ('sent', 'delivered', 'failed')),
      'delivered', count(*) filter (where status in ('sent', 'delivered')),
      'failed', count(*) filter (where status = 'failed'),
      'opened', count(*) filter (where opened_at is not null),
      'clicked', count(*) filter (where clicked_at is not null)) s
    from public.email_sends group by broadcast_id) x $$;
grant execute on function public.broadcast_stats() to authenticated;
revoke execute on function public.broadcast_stats() from public, anon;
