-- A single table with row level security, so the shared supabase workflow has
-- a migration, a pgTAP test and an integration test to run.
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null
);

alter table public.notes enable row level security;

create policy "owners read their notes" on public.notes
  for select to authenticated using (owner = (select auth.uid()));

create policy "owners write their notes" on public.notes
  for insert to authenticated with check (owner = (select auth.uid()));

create policy "owners update their notes" on public.notes
  for update to authenticated
  using (owner = (select auth.uid()))
  with check (owner = (select auth.uid()));

create policy "owners delete their notes" on public.notes
  for delete to authenticated using (owner = (select auth.uid()));

grant select, insert, update, delete on public.notes to authenticated;
