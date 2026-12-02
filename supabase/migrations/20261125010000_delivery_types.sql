begin;

drop index if exists public.delivery_locations_name_case_insensitive_idx;
drop index if exists public.delivery_locations_available_sort_idx;

alter table public.delivery_locations
  add column delivery_type text not null default 'motorcycle'
    check (delivery_type in ('motorcycle', 'rifan', 'bus')),
  drop column sort_order,
  drop constraint delivery_locations_name_key;

comment on column public.delivery_locations.delivery_type is
  'Customer-selected delivery method; delivery fees are configured per method and area.';

create unique index delivery_locations_type_name_unique_idx
  on public.delivery_locations (delivery_type, lower(name));
create index delivery_locations_available_type_name_idx
  on public.delivery_locations (is_available, delivery_type, name);

commit;
