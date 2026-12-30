-- Our Budget: Apple Watch workouts. Run once (SQL Editor → New query → Run), after setup.sql.
-- This only ADDS new tables. It never touches public.records, where your budget lives.

-- One private link per person. A link can only add a workout; it can't read anything.
create table if not exists public.watch_links (
  token      text primary key check (length(token) between 32 and 100),
  household  text not null check (length(household) >= 32),
  member     text not null check (length(member) <= 100)
);
-- Workouts waiting for the app. The app encrypts each one, then deletes it from here.
create table if not exists public.watch_inbox (
  id         uuid primary key default gen_random_uuid(),
  household  text not null,
  member     text not null,
  at         timestamptz not null default now(),
  minutes    text check (length(minutes) <= 40),
  kcal       text check (length(kcal) <= 40),
  kind       text check (length(kind) <= 60)
);
create index if not exists watch_inbox_household on public.watch_inbox (household, at);

alter table public.watch_links enable row level security;
alter table public.watch_inbox enable row level security;
drop policy if exists watch_links_all on public.watch_links;
create policy watch_links_all on public.watch_links for all to anon
  using (household = public.request_household()) with check (household = public.request_household());
drop policy if exists watch_inbox_read on public.watch_inbox;
create policy watch_inbox_read on public.watch_inbox for select to anon using (household = public.request_household());
drop policy if exists watch_inbox_delete on public.watch_inbox;
create policy watch_inbox_delete on public.watch_inbox for delete to anon using (household = public.request_household());

revoke all on public.watch_links, public.watch_inbox from anon, authenticated;
grant select, insert, delete on public.watch_links to anon;
grant select, delete on public.watch_inbox to anon;

-- Called by the Edge Function when a Shortcut opens a link.
create or replace function public.log_watch_workout(p_token text, p_minutes text, p_kcal text, p_kind text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare l public.watch_links;
begin
  select * into l from public.watch_links where token = p_token;
  if not found then return false; end if;
  -- A stuck Shortcut can't fill the database.
  if (select count(*) from public.watch_inbox i where i.household = l.household and i.member = l.member) < 200 then
    insert into public.watch_inbox (household, member, minutes, kcal, kind)
    values (l.household, l.member, nullif(left(p_minutes, 40), ''), nullif(left(p_kcal, 40), ''), nullif(left(p_kind, 60), ''));
  end if;
  return true;
end $$;
revoke all on function public.log_watch_workout(text, text, text, text) from public, anon, authenticated;
grant execute on function public.log_watch_workout(text, text, text, text) to service_role;
