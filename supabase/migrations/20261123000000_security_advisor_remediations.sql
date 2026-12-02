begin;

-- Public product images remain downloadable by URL, but clients do not need
-- permission to enumerate every object in the bucket.
drop policy if exists product_images_public_read on storage.objects;

-- Keep future public-schema functions private unless a migration grants access
-- to a specific role explicitly.
alter default privileges revoke execute on functions from public;
alter default privileges in schema public revoke execute on functions from anon, authenticated;

-- This helper is not an API. Revoking direct execution does not stop a trigger
-- from invoking its trigger function, if one is attached.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$$;

-- set_default_address only changes the caller's own address. Run as the caller
-- and let the existing ownership RLS policy enforce that boundary.
grant update (is_default) on table public.addresses to authenticated;

create or replace function public.set_default_address(target_address_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.addresses
  set is_default = false
  where user_id = (select auth.uid())
    and is_default
    and (target_address_id is null or id <> target_address_id);

  if target_address_id is not null then
    update public.addresses
    set is_default = true
    where id = target_address_id
      and user_id = (select auth.uid());

    if not found then
      raise exception 'Address not found for the current user';
    end if;
  end if;
end;
$$;
revoke all on function public.set_default_address(uuid) from public, anon, authenticated;
grant execute on function public.set_default_address(uuid) to authenticated;

-- Consolidate policies that applied to the same role and command. The OR
-- behavior is preserved while avoiding repeated policy evaluation.
drop policy if exists categories_admin_read on public.categories;
drop policy if exists categories_read_published on public.categories;
create policy categories_read_published_anon
  on public.categories for select to anon
  using (
    exists (
      select 1
      from public.products as product
      where product.category = categories.name
        and product.is_published
    )
  );
create policy categories_read_authenticated
  on public.categories for select to authenticated
  using (
    (select private.is_admin())
    or exists (
      select 1
      from public.products as product
      where product.category = categories.name
        and product.is_published
    )
  );

drop policy if exists products_read_published on public.products;
drop policy if exists products_admin_read_all on public.products;
create policy products_read_published_anon
  on public.products for select to anon
  using (is_published);
create policy products_read_authenticated
  on public.products for select to authenticated
  using (is_published or (select private.is_admin()));

drop policy if exists orders_read_owner on public.orders;
drop policy if exists orders_admin_read on public.orders;
create policy orders_read_owner_or_admin
  on public.orders for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

drop policy if exists order_items_read_owner on public.order_items;
drop policy if exists order_items_admin_read on public.order_items;
create policy order_items_read_owner_or_admin
  on public.order_items for select to authenticated
  using (
    exists (
      select 1
      from public.orders as parent_order
      where parent_order.id = order_items.order_id
        and (
          parent_order.user_id = (select auth.uid())
          or (select private.is_admin())
        )
    )
  );

drop policy if exists profiles_read_own on public.profiles;
drop policy if exists profiles_admin_read_customers on public.profiles;
create policy profiles_read_own_or_admin_customers
  on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or (
      role = 'customer'::public.app_role
      and (select private.is_admin())
    )
  );

commit;
