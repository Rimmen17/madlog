-- Madlog: food diary for Christian and Nicolai, in the shared Krarim project.
-- Only adds new food_* tables and functions; touches nothing the other sites use.
-- Both members read everything; each writes only their own rows.
begin;

create table public.food_members (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40)
);
insert into public.food_members (id, name)
  select id, initcap(split_part(email, '@', 1)) from auth.users
  where email in ('christian@rimmens.example', 'nicolai@rimmens.example');
do $$ begin
  if (select count(*) from public.food_members) <> 2 then
    raise exception 'expected exactly 2 members, found %', (select count(*) from public.food_members);
  end if;
end $$;

create function public.food_is_member() returns boolean
  language sql stable security definer set search_path = ''
  as $$ select exists (select 1 from public.food_members where id = auth.uid()) $$;

create function public.food_people() returns table (id uuid, name text)
  language sql stable security definer set search_path = ''
  as $$ select m.id, m.name from public.food_members m where public.food_is_member() order by m.name $$;

create table public.food_entries (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.food_members(id) on delete cascade,
  day date not null,
  time time not null,
  meal text not null check (meal in ('morgenmad', 'frokost', 'aftensmad', 'snack')),
  name text not null check (char_length(name) between 1 and 160),
  amount double precision not null check (amount > 0 and amount <= 10000),
  unit text not null default 'g' check (unit in ('g', 'ml')),
  -- Nutrients per 100 of the unit, copied in at the time of eating, so old days never change.
  kcal double precision not null check (kcal between 0 and 950),
  protein double precision check (protein between 0 and 100),
  carb double precision check (carb between 0 and 100),
  fat double precision check (fat between 0 and 100),
  fiber double precision check (fiber between 0 and 100),
  sugar double precision check (sugar between 0 and 100),
  salt double precision check (salt between 0 and 100),
  ref text check (char_length(ref) <= 60),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index food_entries_owner_day on public.food_entries (owner, day);

create table public.food_days (
  owner uuid not null default auth.uid() references public.food_members(id) on delete cascade,
  day date not null,
  water_ml integer not null default 0 check (water_ml between 0 and 20000),
  weight_kg double precision check (weight_kg between 20 and 400),
  note text not null default '' check (char_length(note) <= 500),
  primary key (owner, day)
);

create table public.food_goals (
  owner uuid primary key default auth.uid() references public.food_members(id) on delete cascade,
  kcal integer check (kcal between 500 and 10000),
  protein integer check (protein between 0 and 1000),
  carb integer check (carb between 0 and 2000),
  fat integer check (fat between 0 and 1000),
  water_ml integer check (water_ml between 0 and 20000)
);

create table public.food_items (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.food_members(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  kcal double precision not null check (kcal between 0 and 950),
  protein double precision check (protein between 0 and 100),
  carb double precision check (carb between 0 and 100),
  fat double precision check (fat between 0 and 100),
  fiber double precision check (fiber between 0 and 100),
  sugar double precision check (sugar between 0 and 100),
  salt double precision check (salt between 0 and 100),
  unit text not null default 'g' check (unit in ('g', 'ml')),
  portion double precision check (portion > 0 and portion <= 10000)
);

-- edited_at is set by the database, so the page cannot hide a later change.
create function public.food_stamp_edit() returns trigger
  language plpgsql set search_path = ''
  as $$ begin new.edited_at := now(); return new; end $$;
create trigger food_entries_stamp before update on public.food_entries
  for each row execute function public.food_stamp_edit();

alter table public.food_members enable row level security;
alter table public.food_entries enable row level security;
alter table public.food_days enable row level security;
alter table public.food_goals enable row level security;
alter table public.food_items enable row level security;

revoke all on public.food_members, public.food_entries, public.food_days, public.food_goals, public.food_items from anon, authenticated;
revoke execute on function public.food_is_member(), public.food_people(), public.food_stamp_edit() from public, anon;
grant execute on function public.food_is_member(), public.food_people() to authenticated;
-- food_members has no grants: it is only read through food_people().
grant select, delete on public.food_entries, public.food_items to authenticated;
-- created_at, edited_at and owner are not writable from the page.
grant insert (day, time, meal, name, amount, unit, kcal, protein, carb, fat, fiber, sugar, salt, ref),
      update (day, time, meal, name, amount, unit, kcal, protein, carb, fat, fiber, sugar, salt, ref) on public.food_entries to authenticated;
grant insert (name, kcal, protein, carb, fat, fiber, sugar, salt, unit, portion) on public.food_items to authenticated;
grant select, insert, update on public.food_days, public.food_goals to authenticated;

create policy "food: members read" on public.food_entries for select to authenticated using (public.food_is_member());
create policy "food: add own" on public.food_entries for insert to authenticated with check (owner = auth.uid() and public.food_is_member());
create policy "food: change own" on public.food_entries for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
create policy "food: delete own" on public.food_entries for delete to authenticated using (owner = auth.uid());

create policy "food: members read" on public.food_days for select to authenticated using (public.food_is_member());
create policy "food: add own" on public.food_days for insert to authenticated with check (owner = auth.uid() and public.food_is_member());
create policy "food: change own" on public.food_days for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

create policy "food: members read" on public.food_goals for select to authenticated using (public.food_is_member());
create policy "food: add own" on public.food_goals for insert to authenticated with check (owner = auth.uid() and public.food_is_member());
create policy "food: change own" on public.food_goals for update to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

create policy "food: members read" on public.food_items for select to authenticated using (public.food_is_member());
create policy "food: add own" on public.food_items for insert to authenticated with check (owner = auth.uid() and public.food_is_member());
create policy "food: delete own" on public.food_items for delete to authenticated using (owner = auth.uid());

commit;
