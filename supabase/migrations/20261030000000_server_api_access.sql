begin;

-- Public storefront filters may display only categories that have a published product.
grant select on table public.categories to anon, authenticated;

create policy categories_read_published
  on public.categories for select to anon, authenticated
  using (
    exists (
      select 1
      from public.products as product
      where product.category = categories.name
        and product.is_published
    )
  );

-- Admin API can advance fulfillment only. Payment and order totals remain immutable
-- through the browser/API session role.
grant update (fulfillment_status) on table public.orders to authenticated;

create policy orders_admin_update_fulfillment
  on public.orders for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create table public.cart_items (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  quantity integer not null check (quantity between 1 and 99),
  updated_at timestamptz not null default now(),
  primary key (user_id, product_id)
);

create index cart_items_owner_updated_idx on public.cart_items (user_id, updated_at desc);
alter table public.cart_items enable row level security;
revoke all on table public.cart_items from public, anon, authenticated;
grant select, insert, update, delete on table public.cart_items to authenticated;

create policy cart_items_read_own
  on public.cart_items for select to authenticated
  using (user_id = (select auth.uid()));
create policy cart_items_insert_own
  on public.cart_items for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.products as product
      where product.id = cart_items.product_id
        and product.is_published
    )
  );
create policy cart_items_update_own
  on public.cart_items for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.products as product
      where product.id = cart_items.product_id
        and product.is_published
    )
  );
create policy cart_items_delete_own
  on public.cart_items for delete to authenticated
  using (user_id = (select auth.uid()));

commit;
