create type public.license_status as enum (
  'active',
  'refunded',
  'revoked'
);

create table public.licenses (
  id uuid primary key default gen_random_uuid(),
  license_key_hash text not null unique,
  license_key_hint text not null,
  customer_email text not null,
  stripe_checkout_session_id text not null unique,
  stripe_payment_intent_id text unique,
  status public.license_status not null default 'active',
  max_activations integer not null default 3 check (max_activations > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.license_activations (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null references public.licenses(id) on delete cascade,
  installation_hash text not null,
  created_at timestamptz not null default now(),
  last_validated_at timestamptz not null default now(),
  unique (license_id, installation_hash)
);

create index license_activations_license_id_idx
  on public.license_activations (license_id);

alter table public.licenses enable row level security;
alter table public.license_activations enable row level security;

revoke all on public.licenses from anon, authenticated;
revoke all on public.license_activations from anon, authenticated;

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger licenses_set_updated_at
before update on public.licenses
for each row execute function public.set_updated_at();

