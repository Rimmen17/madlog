-- Run after barcodes.sql. Everything is rolled back. The last select shows every check with true or false.
begin;
select set_config('t.c', (select id::text from auth.users where email = 'christian@rimmens.example'), true),
       set_config('t.n', (select id::text from auth.users where email = 'nicolai@rimmens.example'), true),
       set_config('t.j', (select id::text from auth.users where email = 'joan@rimmens.example'), true),
       set_config('t.r', '', true);
do $$
declare n int; ok boolean; r text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('t.c'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  insert into public.food_barcodes (code, name, kcal, source) values ('0000000000000', 'TEST', 40, 'off');
  select count(*) into n from public.food_barcodes where code = '0000000000000' and added_by = auth.uid(); r := r || 'christian adds=' || (n = 1);
  begin insert into public.food_barcodes (code, name, kcal, source) values ('0000000000017', 'TEST', 40, 'claude'); r := r || '; page cannot claim claude=false';
  exception when insufficient_privilege then r := r || '; page cannot claim claude=true'; end;
  begin insert into public.food_barcodes (code, name, kcal, source) values ('123', 'TEST', 40, 'off'); r := r || '; bad code refused=false';
  exception when check_violation then r := r || '; bad code refused=true'; end;
  begin perform public.food_lookup_take(auth.uid(), 'x'); r := r || '; page cannot touch the limit=false';
  exception when insufficient_privilege then r := r || '; page cannot touch the limit=true'; end;
  begin perform 1 from public.food_lookups; r := r || '; lookups are hidden=false';
  exception when insufficient_privilege then r := r || '; lookups are hidden=true'; end;

  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('t.j'), 'role', 'authenticated')::text, true);
  select count(*) into n from public.food_barcodes; r := r || '; rest of the family sees nothing=' || (n = 0);
  delete from public.food_barcodes where code = '0000000000000'; get diagnostics n = row_count; r := r || '; rest of the family cannot delete=' || (n = 0);
  begin insert into public.food_barcodes (code, name, kcal, source) values ('0000000000024', 'TEST', 40, 'off'); r := r || '; rest of the family cannot add=false';
  exception when insufficient_privilege then r := r || '; rest of the family cannot add=true'; end;

  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('t.n'), 'role', 'authenticated')::text, true);
  select count(*) into n from public.food_barcodes where code = '0000000000000'; r := r || '; nicolai sees it=' || (n = 1);
  delete from public.food_barcodes where code = '0000000000000'; get diagnostics n = row_count; r := r || '; nicolai can remove it=' || (n = 1);

  reset role; set local role anon;
  begin perform 1 from public.food_barcodes; r := r || '; visitors are refused=false';
  exception when insufficient_privilege then r := r || '; visitors are refused=true'; end;

  reset role; set local role service_role;
  select count(*) into n from public.food_members; r := r || '; server reads members=' || (n = 2);
  insert into public.food_barcodes (code, name, kcal, source, source_url, added_by) values ('0000000000031', 'TEST', 40, 'claude', 'https://example.com', current_setting('t.c')::uuid);
  r := r || '; server adds from claude=true';
  n := 0;
  for i in 1..31 loop ok := public.food_lookup_take(current_setting('t.n')::uuid, 'TEST'); if ok then n := n + 1; end if; end loop;
  r := r || '; stops at 30=' || (n = 30 and not ok);
  reset role;
  perform set_config('t.r', r, true);
end $$;
select current_setting('t.r') as result;
rollback;
