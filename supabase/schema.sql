-- ============================================================================
-- Free GST Billing Software - Multi-Employee Cloud Schema (Supabase Postgres)
-- Run this in Supabase Dashboard -> SQL Editor
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. Shared updated_at trigger function
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 2. Companies & Employee Memberships
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists trg_companies_updated_at on public.companies;
create trigger trg_companies_updated_at
  before update on public.companies
  for each row execute function public.set_updated_at();

create table if not exists public.company_members (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null default '',
  role text not null default 'staff' check (role in ('admin', 'staff', 'viewer')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, user_id)
);
drop trigger if exists trg_company_members_updated_at on public.company_members;
create trigger trg_company_members_updated_at
  before update on public.company_members
  for each row execute function public.set_updated_at();

-- Helper functions for RLS
create or replace function public.is_company_member(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.company_members
    where company_id = p_company_id and user_id = auth.uid()
  );
$$;

create or replace function public.is_company_admin(p_company_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.company_members
    where company_id = p_company_id and user_id = auth.uid() and role = 'admin'
  );
$$;

-- 3. Company Settings (replaces localStorage profile, meta, local-prefs)
create table if not exists public.app_settings (
  company_id uuid primary key references public.companies(id) on delete cascade,
  profile jsonb not null default '{}'::jsonb,
  meta jsonb not null default '{}'::jsonb,
  local_prefs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
drop trigger if exists trg_app_settings_updated_at on public.app_settings;
create trigger trg_app_settings_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

-- 4. Clients (with billing + multiple shipping addresses)
create table if not exists public.clients (
  id text not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  gstin text not null default '',
  email text not null default '',
  phone text not null default '',
  billing_address jsonb not null default '{}'::jsonb,
  shipping_addresses jsonb not null default '[]'::jsonb,
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);
drop trigger if exists trg_clients_updated_at on public.clients;
create trigger trg_clients_updated_at
  before update on public.clients
  for each row execute function public.set_updated_at();

-- 5. Vendors / Suppliers (bank_details stored as jsonb; sensitive fields masked in UI)
create table if not exists public.vendors (
  id text not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  contact_person text not null default '',
  gstin text not null default '',
  email text not null default '',
  phone text not null default '',
  payment_terms_days integer,
  bank_details jsonb not null default '{}'::jsonb,
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);
drop trigger if exists trg_vendors_updated_at on public.vendors;
create trigger trg_vendors_updated_at
  before update on public.vendors
  for each row execute function public.set_updated_at();

-- 6. Products
create table if not exists public.products (
  id text not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  hsn text not null default '',
  purchase_price numeric(14,2) not null default 0,
  selling_price numeric(14,2) not null default 0,
  tax_percent numeric(6,2) not null default 0,
  stock numeric(14,3) not null default 0,
  unit text not null default 'Nos',
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);
drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at
  before update on public.products
  for each row execute function public.set_updated_at();

-- 7. Sales Bills / Invoices
create table if not exists public.bills (
  id text not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  client_id text,
  invoice_number text not null default '',
  invoice_type text not null default 'tax-invoice',
  invoice_date date,
  total_amount numeric(14,2) not null default 0,
  paid_amount numeric(14,2) not null default 0,
  status text not null default 'unpaid',
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id),
  foreign key (company_id, client_id) references public.clients(company_id, id) on delete set null
);
create index if not exists idx_bills_company_date on public.bills(company_id, invoice_date desc);
drop trigger if exists trg_bills_updated_at on public.bills;
create trigger trg_bills_updated_at
  before update on public.bills
  for each row execute function public.set_updated_at();

-- 8. Purchase Bills
create table if not exists public.purchases (
  id text not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  vendor_id text,
  supplier_name text not null default '',
  invoice_number text not null default '',
  bill_date date,
  due_date date,
  total_amount numeric(14,2) not null default 0,
  paid_amount numeric(14,2) not null default 0,
  payment_status text not null default 'Unpaid',
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id),
  foreign key (company_id, vendor_id) references public.vendors(company_id, id) on delete set null
);
create index if not exists idx_purchases_company_date on public.purchases(company_id, bill_date desc);
drop trigger if exists trg_purchases_updated_at on public.purchases;
create trigger trg_purchases_updated_at
  before update on public.purchases
  for each row execute function public.set_updated_at();

-- 9. Purchase Orders
create table if not exists public.purchase_orders (
  id text not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  vendor_id text,
  po_number text not null default '',
  po_date date,
  total_amount numeric(14,2) not null default 0,
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id),
  foreign key (company_id, vendor_id) references public.vendors(company_id, id) on delete set null
);
drop trigger if exists trg_purchase_orders_updated_at on public.purchase_orders;
create trigger trg_purchase_orders_updated_at
  before update on public.purchase_orders
  for each row execute function public.set_updated_at();

-- 10. Expenses & Receipts
create table if not exists public.expenses (
  id text not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  expense_date date,
  amount numeric(14,2) not null default 0,
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);
drop trigger if exists trg_expenses_updated_at on public.expenses;
create trigger trg_expenses_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

create table if not exists public.receipts (
  id text not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  receipt_date date,
  amount numeric(14,2) not null default 0,
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id)
);
drop trigger if exists trg_receipts_updated_at on public.receipts;
create trigger trg_receipts_updated_at
  before update on public.receipts
  for each row execute function public.set_updated_at();

-- 11. Secondary Collections (templates, recurring, profiles, productions, cash-book, debit-notes, bank-statements, stock-adjustments)
create table if not exists public.company_documents (
  company_id uuid not null references public.companies(id) on delete cascade,
  collection text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, collection, id)
);
create index if not exists idx_company_docs_col on public.company_documents(company_id, collection);
drop trigger if exists trg_company_documents_updated_at on public.company_documents;
create trigger trg_company_documents_updated_at
  before update on public.company_documents
  for each row execute function public.set_updated_at();

-- 11b. Server-only RBAC Users (inaccessible to anon/authenticated; accessed via service_role only)
create table if not exists public.rbac_users (
  id text not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  email text not null,
  name text not null default '',
  permissions jsonb not null default '[]'::jsonb,
  password_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (company_id, id),
  unique (company_id, email)
);
drop trigger if exists trg_rbac_users_updated_at on public.rbac_users;
create trigger trg_rbac_users_updated_at
  before update on public.rbac_users
  for each row execute function public.set_updated_at();

-- 12. Atomic counter increment RPC (multi-device safe invoice/PO/DN numbering)
create or replace function public.increment_meta_counter(p_company_id uuid, p_key text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_next integer;
begin
  insert into public.app_settings (company_id, meta)
  values (p_company_id, jsonb_build_object(p_key, 1))
  on conflict (company_id) do update
    set meta = jsonb_set(
      coalesce(app_settings.meta, '{}'::jsonb),
      array[p_key],
      to_jsonb(coalesce((app_settings.meta->>p_key)::integer, 0) + 1),
      true
    )
  returning (meta->>p_key)::integer into v_next;
  return v_next;
end;
$$;

-- A separate high-water mark prevents product IDs from being reissued after
-- deletion and is unaffected by edits to the general app-settings JSON.
create table if not exists public.material_id_counters (
  company_id uuid primary key references public.companies(id) on delete cascade,
  last_value bigint not null default 99999
);
alter table public.material_id_counters enable row level security;
drop index if exists public.idx_products_company_material_id;
do $$
declare
  v_company_id uuid;
begin
  with ranked_valid as (
    select company_id, id,
      row_number() over (partition by company_id, data->>'materialId' order by id) as material_rank
    from public.products
    where (data->>'materialId') ~ '^[1-9][0-9]{5}$'
  ), bases as (
    select company_id,
      coalesce(max((data->>'materialId')::bigint)
        filter (where (data->>'materialId') ~ '^[1-9][0-9]{5}$'), 99999) as max_valid_id
    from public.products
    group by company_id
  )
  select b.company_id into v_company_id
  from bases b
  join public.products p on p.company_id = b.company_id
  left join ranked_valid v on v.company_id = p.company_id and v.id = p.id
  group by b.company_id, b.max_valid_id
  having b.max_valid_id + count(*) filter (
    where coalesce(v.material_rank, 0) > 1
      or coalesce(p.data->>'materialId', '') !~ '^[1-9][0-9]{5}$'
  ) > 999999
  limit 1;
  if v_company_id is not null then
    raise exception 'No unused 6-digit Material IDs remain for company %', v_company_id;
  end if;
end;
$$;
with ranked_valid as (
  select company_id, id,
    row_number() over (partition by company_id, data->>'materialId' order by id) as material_rank
  from public.products
  where (data->>'materialId') ~ '^[1-9][0-9]{5}$'
), bases as (
  select company_id,
    coalesce(max((data->>'materialId')::bigint)
      filter (where (data->>'materialId') ~ '^[1-9][0-9]{5}$'), 99999) as max_valid_id
  from public.products
  group by company_id
), renumber as (
  select p.company_id, p.id,
    b.max_valid_id + row_number() over (partition by p.company_id order by p.id) as new_id
  from public.products p
  join bases b on b.company_id = p.company_id
  left join ranked_valid v on v.company_id = p.company_id and v.id = p.id
  where coalesce(v.material_rank, 0) > 1
    or coalesce(p.data->>'materialId', '') !~ '^[1-9][0-9]{5}$'
)
update public.products p
  set data = jsonb_set(p.data, '{materialId}', to_jsonb(r.new_id::text), true)
  from renumber r
  where p.company_id = r.company_id and p.id = r.id;
insert into public.material_id_counters (company_id, last_value)
select company_id,
greatest(99999, coalesce(max((data->>'materialId')::bigint)
  filter (where (data->>'materialId') ~ '^[1-9][0-9]{5}$'), 99999))
from public.products
group by company_id
on conflict (company_id) do update
  set last_value = greatest(material_id_counters.last_value, excluded.last_value);
create unique index idx_products_company_material_id
  on public.products (company_id, (data->>'materialId'))
  where (data->>'materialId') ~ '^[1-9][0-9]{5}$';
alter table public.material_id_counters
  drop constraint if exists material_id_counters_last_value_check;
update public.material_id_counters c
  set last_value = greatest(99999, coalesce((
    select max((p.data->>'materialId')::bigint)
    from public.products p
    where p.company_id = c.company_id
      and (p.data->>'materialId') ~ '^[1-9][0-9]{5}$'
  ), 99999))
  where c.last_value > 999999;
alter table public.material_id_counters
  add constraint material_id_counters_last_value_check
  check (last_value >= 99999 and last_value <= 999999);

create or replace function public.next_material_id(p_company_id uuid, p_after bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_next bigint;
begin
  if not exists (select 1 from public.companies where id = p_company_id) then
    raise exception 'Company not found';
  end if;
  if coalesce(auth.role(), '') <> 'service_role'
    and ((auth.uid() is null and p_company_id <> '00000000-0000-0000-0000-000000000001'::uuid)
      or (auth.uid() is not null and not public.is_company_member(p_company_id))) then
    raise exception 'Not authorized for this company';
  end if;
  insert into public.material_id_counters (company_id, last_value)
  values (p_company_id, greatest(coalesce(p_after, 99999), 99999) + 1)
  on conflict (company_id) do update
    set last_value = greatest(material_id_counters.last_value, coalesce(p_after, 99999)) + 1
  returning last_value into v_next;
  if v_next > 999999 then
    raise exception 'No unused 6-digit Material IDs remain';
  end if;
  return v_next;
end;
$$;

create or replace function public.repair_product_material_id(p_company_id uuid, p_product_id text, p_after bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_data jsonb;
  v_material_id text;
  v_next bigint;
begin
  if not exists (select 1 from public.companies where id = p_company_id) then
    raise exception 'Company not found';
  end if;
  if coalesce(auth.role(), '') <> 'service_role'
    and ((auth.uid() is null and p_company_id <> '00000000-0000-0000-0000-000000000001'::uuid)
      or (auth.uid() is not null and not public.is_company_member(p_company_id))) then
    raise exception 'Not authorized for this company';
  end if;
  select data into v_data
  from public.products
  where company_id = p_company_id and id = p_product_id
  for update;
  if not found then
    raise exception 'Product no longer exists';
  end if;
  v_material_id := v_data->>'materialId';
  if v_material_id ~ '^[1-9][0-9]{5}$'
    and not exists (
      select 1 from public.products
      where company_id = p_company_id and id <> p_product_id
        and data->>'materialId' = v_material_id
    ) then
    return v_material_id;
  end if;
  v_next := public.next_material_id(p_company_id, p_after);
  update public.products
  set data = jsonb_set(v_data, '{materialId}', to_jsonb(v_next::text), true)
  where company_id = p_company_id and id = p_product_id;
  return v_next::text;
end;
$$;

create or replace function public.raise_material_id_counter(p_company_id uuid, p_value bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_value bigint;
begin
  if not exists (select 1 from public.companies where id = p_company_id) then
    raise exception 'Company not found';
  end if;
  if coalesce(auth.role(), '') <> 'service_role'
    and ((auth.uid() is null and p_company_id <> '00000000-0000-0000-0000-000000000001'::uuid)
      or (auth.uid() is not null and not public.is_company_member(p_company_id))) then
    raise exception 'Not authorized for this company';
  end if;
  if p_value < 99999 or p_value > 999999 then
    raise exception 'Material ID counter is outside the supported range';
  end if;
  insert into public.material_id_counters (company_id, last_value)
  values (p_company_id, greatest(coalesce(p_value, 99999), 99999))
  on conflict (company_id) do update
    set last_value = greatest(material_id_counters.last_value, coalesce(p_value, 99999))
  returning last_value into v_value;
  return v_value;
end;
$$;

-- 13. Seed default shared company (no employee login required)
insert into public.companies (id, name)
values ('00000000-0000-0000-0000-000000000001', 'Default Company')
on conflict (id) do nothing;

insert into public.app_settings (company_id)
values ('00000000-0000-0000-0000-000000000001')
on conflict (company_id) do nothing;

-- ============================================================================
-- 14. Row Level Security (RLS) Policies & Grants (Direct / No-Auth Cloud Mode)
-- ============================================================================
grant usage on schema public to anon, authenticated, service_role;
grant select on public.companies to service_role;
grant select, insert, update, delete on
  public.companies,
  public.app_settings,
  public.clients,
  public.vendors,
  public.products,
  public.bills,
  public.purchases,
  public.purchase_orders,
  public.expenses,
  public.receipts,
  public.company_documents
to anon, authenticated;
grant execute on function public.increment_meta_counter(uuid, text) to anon, authenticated;
grant execute on function public.next_material_id(uuid, bigint) to anon, authenticated;
grant execute on function public.raise_material_id_counter(uuid, bigint) to anon, authenticated;
grant execute on function public.repair_product_material_id(uuid, text, bigint) to anon, authenticated;
grant select on public.material_id_counters to anon, authenticated;

alter table public.companies enable row level security;
alter table public.company_members enable row level security;
alter table public.app_settings enable row level security;
alter table public.clients enable row level security;
alter table public.vendors enable row level security;
alter table public.products enable row level security;
alter table public.bills enable row level security;
alter table public.purchases enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.expenses enable row level security;
alter table public.receipts enable row level security;
alter table public.company_documents enable row level security;
alter table public.rbac_users enable row level security;
revoke all on table public.rbac_users from public, anon, authenticated;
grant select, insert, update, delete on table public.rbac_users to service_role;
drop policy if exists "material_id_counters_select_public" on public.material_id_counters;
create policy "material_id_counters_select_public" on public.material_id_counters
  for select to anon, authenticated using (true);

-- Drop old auth-based policies if re-running on an existing database
drop policy if exists "companies_select_member" on public.companies;
drop policy if exists "companies_update_admin" on public.companies;
drop policy if exists "companies_public_all" on public.companies;
create policy "companies_public_all" on public.companies
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "settings_select_member" on public.app_settings;
drop policy if exists "settings_insert_member" on public.app_settings;
drop policy if exists "settings_update_member" on public.app_settings;
drop policy if exists "settings_public_all" on public.app_settings;
create policy "settings_public_all" on public.app_settings
  for all to anon, authenticated using (true) with check (true);

-- Open shared-workspace policies for all business tables (no login required)
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'clients', 'vendors', 'products', 'bills', 'purchases',
    'purchase_orders', 'expenses', 'receipts'
  ] loop
    execute format('drop policy if exists "%s_select_member" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_insert_member" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_update_member" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_delete_admin" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_public_all" on public.%I', tbl, tbl);
    execute format('create policy "%s_public_all" on public.%I for all to anon, authenticated using (true) with check (true)', tbl, tbl);
  end loop;
  drop policy if exists "company_documents_select_member" on public.company_documents;
  drop policy if exists "company_documents_insert_member" on public.company_documents;
  drop policy if exists "company_documents_update_member" on public.company_documents;
  drop policy if exists "company_documents_delete_admin" on public.company_documents;
  drop policy if exists "company_documents_public_all" on public.company_documents;
  create policy "company_documents_public_all" on public.company_documents
    for all to anon, authenticated
    using (collection <> 'rbac-users')
    with check (collection <> 'rbac-users');
end $$;
