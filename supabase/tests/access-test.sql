-- Run after schema.sql. No tables are made and everything is rolled back.
-- The last select shows one line: every check with true or false.
begin;
select set_config('t.c', (select id::text from auth.users where email = 'christian@rimmens.example'), true),
       set_config('t.n', (select id::text from auth.users where email = 'nicolai@rimmens.example'), true),
       set_config('t.j', (select id::text from auth.users where email = 'joan@rimmens.example'), true),
       set_config('t.r', '', true);

do $$
declare n int; r text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('t.c'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.food_entries (day, time, meal, name, amount, unit, kcal) values ('2000-01-01', '12:00', 'frokost', 'TEST', 250, 'ml', 46);
  select count(*) into n from public.food_entries where day = '2000-01-01'; r := r || 'christian writes and reads=' || (n = 1);
  update public.food_entries set amount = 300 where day = '2000-01-01';
  select count(*) into n from public.food_entries where day = '2000-01-01' and amount = 300 and edited_at is not null; r := r || '; edit is stamped=' || (n = 1);
  insert into public.food_days (day, water_ml) values ('2000-01-01', 500) on conflict (owner, day) do update set water_ml = excluded.water_ml;
  insert into public.food_goals (kcal) values (2400) on conflict (owner) do update set kcal = excluded.kcal;
  insert into public.food_items (name, kcal, unit) values ('TEST', 40, 'ml');
  r := r || '; day, goal and own product saved=true';
  select count(*) into n from public.food_people(); r := r || '; two people=' || (n = 2);
  begin update public.food_entries set created_at = '2000-01-01' where day = '2000-01-01'; r := r || '; typed-in time is locked=false';
  exception when insufficient_privilege then r := r || '; typed-in time is locked=true'; end;
  begin insert into public.food_entries (day, time, meal, name, amount, unit, kcal) values ('2000-01-01', '12:00', 'frokost', 'TEST', 0, 'g', 46); r := r || '; zero amount refused=false';
  exception when check_violation then r := r || '; zero amount refused=true'; end;

  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('t.n'), 'role', 'authenticated')::text, true);
  select count(*) into n from public.food_entries where day = '2000-01-01'; r := r || '; nicolai sees it=' || (n = 1);
  update public.food_entries set amount = 1 where day = '2000-01-01'; get diagnostics n = row_count; r := r || '; nicolai cannot change=' || (n = 0);
  delete from public.food_entries where day = '2000-01-01'; get diagnostics n = row_count; r := r || '; nicolai cannot delete=' || (n = 0);
  begin insert into public.food_days (owner, day, water_ml) values (current_setting('t.c')::uuid, '2000-01-02', 1); r := r || '; nicolai cannot write as christian=false';
  exception when insufficient_privilege then r := r || '; nicolai cannot write as christian=true'; end;

  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('t.j'), 'role', 'authenticated')::text, true);
  select (select count(*) from public.food_entries) + (select count(*) from public.food_days) + (select count(*) from public.food_goals) + (select count(*) from public.food_items) + (select count(*) from public.food_people()) into n;
  r := r || '; rest of the family sees nothing=' || (n = 0);
  begin insert into public.food_entries (day, time, meal, name, amount, unit, kcal) values ('2000-01-01', '12:00', 'frokost', 'TEST', 1, 'g', 1); r := r || '; rest of the family cannot write=false';
  exception when insufficient_privilege then r := r || '; rest of the family cannot write=true'; end;

  reset role; set local role anon;
  begin perform 1 from public.food_entries; r := r || '; visitors are refused=false';
  exception when insufficient_privilege then r := r || '; visitors are refused=true'; end;
  reset role;
  perform set_config('t.r', r, true);
end $$;
select current_setting('t.r') as result;
rollback;
