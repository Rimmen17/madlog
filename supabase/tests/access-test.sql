-- Run after schema.sql. Everything is rolled back; the last select shows one row per check.
begin;
create temp table t_result (n serial, what text, ok boolean);
grant all on t_result to authenticated, anon; grant usage on sequence t_result_n_seq to authenticated, anon;
create temp table t_ids as select
  (select id from auth.users where email = 'christian@rimmens.example') c,
  (select id from auth.users where email = 'nicolai@rimmens.example') n,
  (select id from auth.users where email = 'joan@rimmens.example') j;
grant select on t_ids to authenticated, anon;

select set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true) from t_ids;
set local role authenticated;
insert into public.food_entries (day, time, meal, name, amount, kcal) values ('2000-01-01', '12:00', 'frokost', 'TEST', 100, 50);
insert into t_result (what, ok) select 'Christian writes and reads his own', count(*) = 1 from public.food_entries where day = '2000-01-01';
insert into t_result (what, ok) select 'two people listed', count(*) = 2 from public.food_people();
reset role;

select set_config('request.jwt.claims', json_build_object('sub', n, 'role', 'authenticated')::text, true) from t_ids;
set local role authenticated;
insert into t_result (what, ok) select 'Nicolai sees it', count(*) = 1 from public.food_entries where day = '2000-01-01';
with u as (update public.food_entries set amount = 1 where day = '2000-01-01' returning 1) insert into t_result (what, ok) select 'Nicolai cannot change it', count(*) = 0 from u;
with d as (delete from public.food_entries where day = '2000-01-01' returning 1) insert into t_result (what, ok) select 'Nicolai cannot delete it', count(*) = 0 from d;
do $$ begin
  insert into public.food_days (owner, day, water_ml) select c, '2000-01-01', 1 from t_ids;
  insert into t_result (what, ok) values ('Nicolai cannot write in Christian''s name', false);
exception when insufficient_privilege then insert into t_result (what, ok) values ('Nicolai cannot write in Christian''s name', true); end $$;
reset role;

select set_config('request.jwt.claims', json_build_object('sub', j, 'role', 'authenticated')::text, true) from t_ids;
set local role authenticated;
insert into t_result (what, ok) select 'others in the family see nothing', count(*) = 0 from public.food_entries;
insert into t_result (what, ok) select 'others get no people list', count(*) = 0 from public.food_people();
do $$ begin
  insert into public.food_entries (day, time, meal, name, amount, kcal) values ('2000-01-01', '12:00', 'frokost', 'TEST', 100, 50);
  insert into t_result (what, ok) values ('others cannot write', false);
exception when others then insert into t_result (what, ok) values ('others cannot write', true); end $$;
reset role;

set local role anon;
do $$ begin
  perform 1 from public.food_entries;
  insert into t_result (what, ok) values ('visitors are refused', false);
exception when insufficient_privilege then insert into t_result (what, ok) values ('visitors are refused', true); end $$;
reset role;
select what, ok from t_result order by n;
rollback;
