begin;

alter table public.orders
  add column order_type text not null default 'delivery'
    check (order_type in ('delivery', 'pickup')),
  add column customer_name text not null default '',
  add column customer_phone text not null default '',
  add column delivery_instructions text;

alter table public.orders
  add constraint orders_customer_name_length check (char_length(customer_name) <= 120),
  add constraint orders_customer_phone_length check (char_length(customer_phone) <= 30),
  add constraint orders_delivery_instructions_length check (delivery_instructions is null or char_length(delivery_instructions) <= 500);

update public.orders set order_type = 'pickup' where shipping_method in ('store_pickup', 'pickup');

create table public.payment_attempts (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete restrict,
  provider text not null check (provider in ('mtn', 'airtel')),
  provider_reference uuid not null unique,
  idempotency_key uuid not null,
  request_fingerprint text not null check (request_fingerprint ~ '^[0-9a-f]{64}$'),
  amount_minor bigint not null check (amount_minor between 1 and 1000000000000),
  currency text not null check (currency = 'RWF'),
  status text not null default 'created'
    check (status in ('created', 'pending', 'succeeded', 'failed', 'cancelled')),
  provider_transaction_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint payment_attempts_user_idempotency_unique unique (user_id, idempotency_key)
);

create index payment_attempts_owner_created_idx on public.payment_attempts (user_id, created_at desc);

alter table public.payment_attempts enable row level security;
revoke all on table public.payment_attempts from public, anon, authenticated;
grant select on table public.payment_attempts to service_role;
grant select on table public.orders to service_role;

create or replace function public.create_checkout_order(
  p_user_id uuid,
  p_idempotency_key uuid,
  p_request_fingerprint text,
  p_provider_reference uuid,
  p_payment_provider text,
  p_currency text,
  p_order_type text,
  p_customer_name text,
  p_customer_phone text,
  p_shipping_address jsonb,
  p_delivery_instructions text,
  p_shipping_minor bigint,
  p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.payment_attempts%rowtype;
  v_order_id uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_product_id uuid;
  v_quantity integer;
  v_subtotal bigint := 0;
  v_total bigint;
  v_shipping bigint;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'SERVICE_ROLE_REQUIRED';
  end if;
  if p_user_id is null or p_idempotency_key is null or p_provider_reference is null then
    raise exception using errcode = '22023', message = 'INVALID_CHECKOUT';
  end if;
  if p_currency <> 'RWF' or p_payment_provider not in ('mtn', 'airtel') then
    raise exception using errcode = '22023', message = 'UNSUPPORTED_PAYMENT';
  end if;
  if p_order_type not in ('delivery', 'pickup') or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception using errcode = '22023', message = 'INVALID_CHECKOUT';
  end if;
  if char_length(trim(p_customer_name)) not between 1 and 120 or char_length(trim(p_customer_phone)) not between 7 and 30 then
    raise exception using errcode = '22023', message = 'INVALID_CUSTOMER_DETAILS';
  end if;
  if jsonb_typeof(p_shipping_address) <> 'object' or char_length(coalesce(p_delivery_instructions, '')) > 500 then
    raise exception using errcode = '22023', message = 'INVALID_ADDRESS';
  end if;
  if p_shipping_minor < 0 or (p_order_type = 'pickup' and p_shipping_minor <> 0) then
    raise exception using errcode = '22023', message = 'INVALID_DELIVERY_FEE';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_idempotency_key::text, 0));
  select * into v_existing
    from public.payment_attempts
    where user_id = p_user_id and idempotency_key = p_idempotency_key
    for update;
  if found then
    if v_existing.request_fingerprint <> p_request_fingerprint then
      raise exception using errcode = '23505', message = 'IDEMPOTENCY_KEY_REUSED';
    end if;
    return jsonb_build_object(
      'orderId', v_existing.order_id,
      'paymentReference', v_existing.provider_reference,
      'amountMinor', v_existing.amount_minor,
      'currency', v_existing.currency,
      'status', v_existing.status,
      'reused', true
    );
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_items) as requested(value)
    group by requested.value->>'productId'
    having count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'DUPLICATE_CHECKOUT_ITEM';
  end if;

  for v_item in
    select requested.value
      from jsonb_array_elements(p_items) as requested(value)
      order by requested.value->>'productId'
  loop
    v_product_id := (v_item->>'productId')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity < 1 or v_quantity > 99 then
      raise exception using errcode = '22023', message = 'INVALID_QUANTITY';
    end if;
    select * into v_product
      from public.products
      where id = v_product_id and is_published = true
      for update;
    if not found then
      raise exception using errcode = 'P0001', message = 'PRODUCT_UNAVAILABLE';
    end if;
    if v_product.currency <> p_currency then
      raise exception using errcode = 'P0001', message = 'UNSUPPORTED_PRODUCT_CURRENCY';
    end if;
    if v_product.inventory_quantity < v_quantity then
      raise exception using errcode = 'P0001', message = 'OUT_OF_STOCK';
    end if;
    v_subtotal := v_subtotal + v_product.price_minor * v_quantity;
    if v_subtotal > 1000000000000 then
      raise exception using errcode = '22003', message = 'ORDER_TOTAL_TOO_LARGE';
    end if;
  end loop;

  v_shipping := case when p_order_type = 'pickup' then 0 else p_shipping_minor end;
  v_total := v_subtotal + v_shipping;
  if v_total < 1 or v_total > 1000000000000 then
    raise exception using errcode = '22003', message = 'ORDER_TOTAL_INVALID';
  end if;

  insert into public.orders (
    user_id, shipping_address, shipping_method, currency, subtotal_minor, shipping_minor,
    discount_minor, tax_minor, total_minor, payment_status, fulfillment_status,
    payment_provider, provider_reference, order_type, customer_name, customer_phone, delivery_instructions
  ) values (
    p_user_id, p_shipping_address,
    case when p_order_type = 'pickup' then 'store_pickup' else 'fast_delivery' end,
    p_currency, v_subtotal, v_shipping, 0, 0, v_total, 'pending', 'unfulfilled',
    p_payment_provider, p_provider_reference::text, p_order_type, trim(p_customer_name), trim(p_customer_phone), nullif(trim(p_delivery_instructions), '')
  ) returning id into v_order_id;

  for v_item in
    select requested.value
      from jsonb_array_elements(p_items) as requested(value)
      order by requested.value->>'productId'
  loop
    v_product_id := (v_item->>'productId')::uuid;
    v_quantity := (v_item->>'quantity')::integer;
    select * into v_product from public.products where id = v_product_id for update;
    update public.products
      set inventory_quantity = inventory_quantity - v_quantity, updated_at = now()
      where id = v_product_id;
    insert into public.order_items (
      order_id, product_id, product_name, product_sku, product_image_url, quantity, unit_price_minor, currency
    ) values (
      v_order_id, v_product.id, v_product.name, v_product.sku, v_product.image_url,
      v_quantity, v_product.price_minor, v_product.currency
    );
  end loop;

  insert into public.payment_attempts (
    order_id, user_id, provider, provider_reference, idempotency_key,
    request_fingerprint, amount_minor, currency, status
  ) values (
    v_order_id, p_user_id, p_payment_provider, p_provider_reference,
    p_idempotency_key, p_request_fingerprint, v_total, p_currency, 'created'
  );

  return jsonb_build_object(
    'orderId', v_order_id,
    'paymentReference', p_provider_reference,
    'amountMinor', v_total,
    'currency', p_currency,
    'status', 'created',
    'reused', false
  );
end;
$$;

create or replace function public.set_payment_attempt_status(
  p_provider_reference uuid,
  p_status text,
  p_provider_transaction_id text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempt public.payment_attempts%rowtype;
  v_item record;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'SERVICE_ROLE_REQUIRED';
  end if;
  if p_status not in ('pending', 'succeeded', 'failed', 'cancelled') then
    raise exception using errcode = '22023', message = 'INVALID_PAYMENT_STATUS';
  end if;

  select * into v_attempt
    from public.payment_attempts
    where provider_reference = p_provider_reference
    for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'PAYMENT_ATTEMPT_NOT_FOUND';
  end if;

  if v_attempt.status in ('succeeded', 'failed', 'cancelled') then
    return;
  end if;

  update public.payment_attempts
    set status = p_status,
        provider_transaction_id = coalesce(p_provider_transaction_id, provider_transaction_id),
        updated_at = now(),
        completed_at = case when p_status = 'pending' then null else now() end
    where id = v_attempt.id;

  update public.orders
    set payment_status = case p_status
          when 'succeeded' then 'paid'
          when 'pending' then 'pending'
          when 'failed' then 'failed'
          else 'cancelled'
        end,
        fulfillment_status = case when p_status in ('failed', 'cancelled') then 'cancelled' else fulfillment_status end,
        updated_at = now()
    where id = v_attempt.order_id;

  if p_status in ('failed', 'cancelled') then
    for v_item in select product_id, quantity from public.order_items where order_id = v_attempt.order_id and product_id is not null
    loop
      update public.products
        set inventory_quantity = inventory_quantity + v_item.quantity,
            updated_at = now()
        where id = v_item.product_id;
    end loop;
  end if;
end;
$$;

revoke all on function public.create_checkout_order(uuid, uuid, text, uuid, text, text, text, text, text, jsonb, text, bigint, jsonb) from public, anon, authenticated;
revoke all on function public.set_payment_attempt_status(uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_checkout_order(uuid, uuid, text, uuid, text, text, text, text, text, jsonb, text, bigint, jsonb) to service_role;
grant execute on function public.set_payment_attempt_status(uuid, text, text) to service_role;

commit;
