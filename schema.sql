-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- One row per signed-in user. Row-level security makes sure people can only touch their own row.

create table if not exists public.planner_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.planner_data enable row level security;

create policy "read own"   on public.planner_data for select using (auth.uid() = user_id);
create policy "insert own" on public.planner_data for insert with check (auth.uid() = user_id);
create policy "update own" on public.planner_data for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "delete own" on public.planner_data for delete using (auth.uid() = user_id);
