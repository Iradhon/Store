begin;

create table public.delivery_locations (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  fee_minor bigint not null check (fee_minor between 0 and 1000000000000),
  is_available boolean not null default true,
  sort_order integer not null default 0 check (sort_order between 0 and 100000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint delivery_locations_name_length check (char_length(trim(name)) between 1 and 100)
);

create unique index delivery_locations_name_case_insensitive_idx
  on public.delivery_locations (lower(name));
create index delivery_locations_available_sort_idx
  on public.delivery_locations (is_available, sort_order, name);

create trigger delivery_locations_set_updated_at
  before update on public.delivery_locations
  for each row execute function private.set_updated_at();

alter table public.delivery_locations enable row level security;
revoke all on table public.delivery_locations from public, anon, authenticated;
grant select on table public.delivery_locations to anon, authenticated;
grant insert, update, delete on table public.delivery_locations to authenticated;
grant all on table public.delivery_locations to service_role;

create policy delivery_locations_public_read
  on public.delivery_locations for select to anon
  using (is_available);
create policy delivery_locations_authenticated_read
  on public.delivery_locations for select to authenticated
  using (is_available or (select private.is_admin()));
create policy delivery_locations_admin_insert
  on public.delivery_locations for insert to authenticated
  with check ((select private.is_admin()));
create policy delivery_locations_admin_update
  on public.delivery_locations for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
create policy delivery_locations_admin_delete
  on public.delivery_locations for delete to authenticated
  using ((select private.is_admin()));

insert into public.delivery_locations (name, fee_minor, sort_order) values
  ('Kimironko', 1500, 10),
  ('Remera', 1500, 20),
  ('Kacyiru', 2000, 30),
  ('Nyarutarama', 2000, 40),
  ('Gisozi', 2500, 50),
  ('Kiyovu & City Center (CBD)', 2500, 60),
  ('Kicukiro & Sonatubes', 2500, 70),
  ('Gikondo', 3000, 80),
  ('Kanombe', 3000, 90),
  ('Nyamirambo', 3500, 100)
on conflict do nothing;

commit;
