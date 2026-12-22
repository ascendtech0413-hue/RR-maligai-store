-- ============================================================================
-- RR MALIGAI STORE - Supabase PostgreSQL Schema
-- Product Management & Inventory Data ONLY
--
-- IMPORTANT:
-- Do NOT create sales, invoices, payments, sales_items, or sales_reports
-- tables in Supabase. All sales records live in Google Sheets via Apps Script.
-- ============================================================================

-- Ensure pgcrypto/uuid generator is available
create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. categories
-- ----------------------------------------------------------------------------
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  created_at timestamptz not null default now(),
  constraint uq_categories_name unique (name),
  constraint chk_categories_name_nonempty check (length(trim(name)) >= 2)
);

-- ----------------------------------------------------------------------------
-- 2. products
-- ----------------------------------------------------------------------------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  product_name text not null,
  barcode text,
  alternate_barcode text,
  category_id uuid references public.categories (id) on delete set null,
  selling_price numeric(12, 2) not null,
  purchase_price numeric(12, 2),
  stock_quantity numeric(12, 3) not null default 0,
  unit_type text not null default 'piece',
  low_stock_limit numeric(12, 3) not null default 5,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_products_barcode unique (barcode),
  constraint uq_products_alternate_barcode unique (alternate_barcode),
  constraint chk_products_name_nonempty check (length(trim(product_name)) >= 1),
  constraint chk_products_barcode_nonempty check (barcode is null or length(trim(barcode)) > 0),
  constraint chk_products_alt_barcode_nonempty check (alternate_barcode is null or length(trim(alternate_barcode)) > 0),
  constraint chk_products_distinct_barcodes check (
    barcode is null or alternate_barcode is null or barcode <> alternate_barcode
  ),
  constraint chk_products_selling_price check (selling_price > 0),
  constraint chk_products_purchase_price check (purchase_price is null or purchase_price >= 0),
  constraint chk_products_stock_nonneg check (stock_quantity >= 0),
  constraint chk_products_low_stock_nonneg check (low_stock_limit >= 0),
  constraint chk_products_unit_type check (unit_type in ('piece', 'kg', 'gram', 'litre', 'packet'))
);

-- ----------------------------------------------------------------------------
-- 3. product_barcodes (extra barcodes when a product has 3+ barcodes)
-- ----------------------------------------------------------------------------
create table if not exists public.product_barcodes (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products (id) on delete cascade,
  barcode text not null,
  created_at timestamptz not null default now(),
  constraint uq_product_barcodes_barcode unique (barcode),
  constraint chk_product_barcodes_nonempty check (length(trim(barcode)) > 0)
);

-- ----------------------------------------------------------------------------
-- Indexes for fast POS barcode lookup, search, and low-stock filtering
-- ----------------------------------------------------------------------------
create index if not exists idx_products_category_id on public.products (category_id);
create index if not exists idx_products_name_lower on public.products (lower(product_name));
create index if not exists idx_products_active on public.products (is_active);
create index if not exists idx_products_low_stock on public.products (stock_quantity, low_stock_limit) where is_active = true;
create index if not exists idx_product_barcodes_product_id on public.product_barcodes (product_id);

-- ----------------------------------------------------------------------------
-- Auto-update updated_at trigger (SECURITY INVOKER)
-- ----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_products_set_updated_at on public.products;
create trigger trg_products_set_updated_at
  before update on public.products
  for each row
  execute function public.set_updated_at();

-- ----------------------------------------------------------------------------
-- Explicit Data API Role Grants (never expose tables to anon)
-- ----------------------------------------------------------------------------
revoke all on table public.categories from anon;
revoke all on table public.products from anon;
revoke all on table public.product_barcodes from anon;

grant select, insert, update, delete on table public.categories to authenticated;
grant select, insert, update, delete on table public.products to authenticated;
grant select, insert, update, delete on table public.product_barcodes to authenticated;

grant select, insert, update, delete on table public.categories to service_role;
grant select, insert, update, delete on table public.products to service_role;
grant select, insert, update, delete on table public.product_barcodes to service_role;

-- ----------------------------------------------------------------------------
-- Row Level Security (RLS)
-- Authorization strictly uses app_metadata.role (NOT user_metadata, which is
-- user-editable) and specifies target role via TO authenticated (NOT auth.role()).
-- ----------------------------------------------------------------------------
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.product_barcodes enable row level security;

-- Drop existing policies safely for idempotent re-runs
drop policy if exists "categories_select_authenticated" on public.categories;
drop policy if exists "categories_insert_admin" on public.categories;
drop policy if exists "categories_update_admin" on public.categories;
drop policy if exists "categories_delete_admin" on public.categories;

drop policy if exists "products_select_by_role" on public.products;
drop policy if exists "products_insert_admin" on public.products;
drop policy if exists "products_update_admin" on public.products;
drop policy if exists "products_delete_admin" on public.products;

drop policy if exists "product_barcodes_select_by_role" on public.product_barcodes;
drop policy if exists "product_barcodes_insert_admin" on public.product_barcodes;
drop policy if exists "product_barcodes_update_admin" on public.product_barcodes;
drop policy if exists "product_barcodes_delete_admin" on public.product_barcodes;

-- CATEGORIES policies
create policy "categories_select_authenticated"
  on public.categories
  for select
  to authenticated
  using (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') in ('admin', 'cashier')
  );

create policy "categories_insert_admin"
  on public.categories
  for insert
  to authenticated
  with check (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy "categories_update_admin"
  on public.categories
  for update
  to authenticated
  using (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  )
  with check (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy "categories_delete_admin"
  on public.categories
  for delete
  to authenticated
  using (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

-- PRODUCTS policies
-- Admin: view all products (active + inactive). Cashier: view active products only.
create policy "products_select_by_role"
  on public.products
  for select
  to authenticated
  using (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
    or (
      ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'cashier'
      and is_active = true
    )
  );

create policy "products_insert_admin"
  on public.products
  for insert
  to authenticated
  with check (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy "products_update_admin"
  on public.products
  for update
  to authenticated
  using (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  )
  with check (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy "products_delete_admin"
  on public.products
  for delete
  to authenticated
  using (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

-- PRODUCT_BARCODES policies
create policy "product_barcodes_select_by_role"
  on public.product_barcodes
  for select
  to authenticated
  using (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
    or (
      ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'cashier'
      and exists (
        select 1
        from public.products p
        where p.id = product_barcodes.product_id
          and p.is_active = true
      )
    )
  );

create policy "product_barcodes_insert_admin"
  on public.product_barcodes
  for insert
  to authenticated
  with check (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy "product_barcodes_update_admin"
  on public.product_barcodes
  for update
  to authenticated
  using (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  )
  with check (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy "product_barcodes_delete_admin"
  on public.product_barcodes
  for delete
  to authenticated
  using (
    ((select auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin'
  );

-- ----------------------------------------------------------------------------
-- Assigning Roles to Supabase Auth Users (Run in SQL Editor after creating users)
--
-- Replace the email addresses below with your actual Supabase Auth user emails:
--
--   update auth.users
--   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin","full_name":"Store Owner"}'::jsonb
--   where email = 'admin@rrmaligaistore.com';
--
--   update auth.users
--   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"cashier","full_name":"Main Cashier"}'::jsonb
--   where email = 'cashier1@rrmaligaistore.com';
--
-- After updating roles, users must sign out and sign back in to refresh their JWT.
-- ----------------------------------------------------------------------------
