-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.trees (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.trees enable row level security;

-- Each person can only see and change their own tree.
drop policy if exists "own select" on public.trees;
drop policy if exists "own insert" on public.trees;
drop policy if exists "own update" on public.trees;
drop policy if exists "own delete" on public.trees;
create policy "own select" on public.trees for select using (auth.uid() = user_id);
create policy "own insert" on public.trees for insert with check (auth.uid() = user_id);
create policy "own update" on public.trees for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own delete" on public.trees for delete using (auth.uid() = user_id);

-- The owner's email always comes from the login system, so nobody can
-- make the reminder job send "owner" mail to someone else's address.
create or replace function public.set_tree_email() returns trigger
language plpgsql security definer set search_path = public, auth as $$
begin
  select email into new.email from auth.users where id = new.user_id;
  return new;
end $$;

drop trigger if exists trees_set_email on public.trees;
create trigger trees_set_email before insert or update on public.trees
  for each row execute function public.set_tree_email();
