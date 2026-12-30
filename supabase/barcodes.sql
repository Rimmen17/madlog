-- Barcodes: shop goods shared by both members, and a daily limit on lookups by Claude.
-- Run after schema.sql. Only adds; nothing existing is changed.
begin;

create table public.food_barcodes (
  code text primary key check (code ~ '^([0-9]{8}|[0-9]{13,14})$'),
  name text not null check (char_length(name) between 1 and 160),
  kcal double precision not null check (kcal between 0 and 950),
  protein double precision check (protein between 0 and 100),
  carb double precision check (carb between 0 and 100),
  fat double precision check (fat between 0 and 100),
  fiber double precision check (fiber between 0 and 100),
  sugar double precision check (sugar between 0 and 100),
  salt double precision check (salt between 0 and 100),
  unit text not null default 'g' check (unit in ('g', 'ml')),
  portion double precision check (portion > 0 and portion <= 10000),
  source text not null check (source in ('off', 'own', 'claude')),
  source_url text check (source_url ~ '^https?://' and char_length(source_url) <= 600),
  added_by uuid default auth.uid() references public.food_members(id) on delete set null,
  created_at timestamptz not null default now()
);

-- One line per question to Claude. Only the server function reaches it.
create table public.food_lookups (
  id bigint generated always as identity primary key,
  owner uuid not null references public.food_members(id) on delete cascade,
  code text not null,
  at timestamptz not null default now()
);
create index food_lookups_owner_at on public.food_lookups (owner, at);

-- Counts a lookup and answers whether it is allowed: at most 30 per person in 24 hours.
create function public.food_lookup_take(p_owner uuid, p_code text) returns boolean
  language plpgsql security definer set search_path = ''
  as $$ begin
    perform pg_advisory_xact_lock(hashtextextended('food_lookup:' || p_owner::text, 0));
    if (select count(*) from public.food_lookups where owner = p_owner and at > now() - interval '24 hours') >= 30 then
      return false;
    end if;
    insert into public.food_lookups (owner, code) values (p_owner, p_code);
    return true;
  end $$;

alter table public.food_barcodes enable row level security;
alter table public.food_lookups enable row level security;
revoke all on public.food_barcodes, public.food_lookups from anon, authenticated;
revoke execute on function public.food_lookup_take(uuid, text) from public, anon, authenticated;

grant select, delete on public.food_barcodes to authenticated;
grant insert (code, name, kcal, protein, carb, fat, fiber, sugar, salt, unit, portion, source) on public.food_barcodes to authenticated;
create policy "food: members read" on public.food_barcodes for select to authenticated using (public.food_is_member());
-- The page can never pass something off as found by Claude.
create policy "food: add" on public.food_barcodes for insert to authenticated with check (added_by = auth.uid() and public.food_is_member() and source in ('off', 'own'));
-- Shared goods: either member can remove a wrong one.
create policy "food: delete" on public.food_barcodes for delete to authenticated using (public.food_is_member());

-- This project gives service_role nothing by itself.
grant select on public.food_members to service_role;
grant select, insert on public.food_barcodes to service_role;
grant execute on function public.food_lookup_take(uuid, text) to service_role;

commit;
