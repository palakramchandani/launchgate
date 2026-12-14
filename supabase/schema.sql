-- Run once in the Supabase SQL editor. Safe to run again.
create table if not exists public.guides (
  slug text primary key,
  guide jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.runs (
  id bigint generated always as identity primary key,
  slug text not null,
  ip_hash text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
-- At most one generation in flight per app.
create unique index if not exists runs_one_in_flight on public.runs (slug) where finished_at is null;
create index if not exists runs_recent on public.runs (started_at);

-- No policies: only the server's secret key can read or write.
alter table public.guides enable row level security;
alter table public.runs enable row level security;
grant select, insert, update, delete on public.guides, public.runs to service_role;

-- Checks the limits and reserves a run in one step, so parallel requests cannot slip past.
create or replace function public.claim_run(p_slug text, p_ip text, p_per_ip int, p_per_day int)
returns json language plpgsql set search_path = public as $$
declare new_id bigint;
begin
  perform pg_advisory_xact_lock(hashtext('claim_run'));
  -- A run that never finished (the server was stopped) must not block the app for ever.
  update runs set finished_at = now() where finished_at is null and started_at < now() - interval '6 minutes';
  if exists (select 1 from runs where slug = p_slug and finished_at is null) then
    return json_build_object('result', 'busy');
  end if;
  if (select count(*) from runs where ip_hash = p_ip and started_at > now() - interval '1 day') >= p_per_ip then
    return json_build_object('result', 'ip_limit');
  end if;
  if (select count(*) from runs where started_at > now() - interval '1 day') >= p_per_day then
    return json_build_object('result', 'day_limit');
  end if;
  insert into runs (slug, ip_hash) values (p_slug, p_ip) returning id into new_id;
  return json_build_object('result', 'ok', 'id', new_id);
end $$;
revoke all on function public.claim_run(text, text, int, int) from public, anon, authenticated;
grant execute on function public.claim_run(text, text, int, int) to service_role;
