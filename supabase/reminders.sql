-- Our Budget: daily reminder. Run once (SQL Editor → New query → Run), after setup.sql.
-- This only ADDS new tables and functions. It never touches public.records, where your budget lives.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net;

-- One row per phone that turned the reminder on. No names, no spending, just where and when to notify.
create table if not exists public.reminders (
  household  text        not null check (length(household) >= 32),
  device     text        not null check (length(device) between 8 and 100),
  -- Only real push services, so this can't be used to send requests anywhere else.
  endpoint   text        not null check (length(endpoint) < 2000 and endpoint ~
    '^https://([a-z0-9-]+\.)*(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'),
  tz         text        not null check (timezone(tz, timestamptz '2000-01-01 00:00+00') is not null),
  remind_at  time        not null default '21:00',
  last_sent  date,
  created_at timestamptz not null default now(),
  primary key (household, device)
);

alter table public.reminders enable row level security;
drop policy if exists reminders_all on public.reminders;
create policy reminders_all on public.reminders for all to anon
  using (household = public.request_household())
  with check (household = public.request_household());
revoke all on public.reminders from anon, authenticated;
grant select, insert, update, delete on public.reminders to anon;
grant select, insert, update, delete on public.reminders to service_role;

-- The sender's signing key. The function creates it by itself; phones can't read this table.
create table if not exists public.reminder_key (
  id          int   primary key default 1 check (id = 1),
  public_key  text  not null,
  private_jwk jsonb not null
);
alter table public.reminder_key enable row level security;
revoke all on public.reminder_key from anon, authenticated;
grant select, insert on public.reminder_key to service_role;

-- Phones whose reminder time has just passed in their own time zone (within the last hour)
-- and that haven't been reminded today. Marks them as sent in the same step, so nobody gets two.
create or replace function public.claim_due_reminders()
returns table (household text, device text, endpoint text)
language sql security definer set search_path = '' as $$
  update public.reminders r
     set last_sent = timezone(r.tz, now())::date
   where r.last_sent is distinct from timezone(r.tz, now())::date
     and timezone(r.tz, now()) >= timezone(r.tz, now())::date + r.remind_at
     and timezone(r.tz, now()) <  timezone(r.tz, now())::date + r.remind_at + interval '1 hour'
  returning r.household, r.device, r.endpoint
$$;
revoke all on function public.claim_due_reminders() from public, anon, authenticated;
grant execute on function public.claim_due_reminders() to service_role;

-- Checks every 5 minutes. The function calls this itself the first time a phone turns reminders on.
create or replace function public.start_reminder_schedule(fn_url text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform cron.schedule('our-budget-reminders', '*/5 * * * *', format(
    $cmd$select net.http_post(url := %L, body := '{"action":"tick"}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 20000)$cmd$, fn_url));
end $$;
revoke all on function public.start_reminder_schedule(text) from public, anon, authenticated;
grant execute on function public.start_reminder_schedule(text) to service_role;
