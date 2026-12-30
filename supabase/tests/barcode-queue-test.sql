-- Run after barcode-queue.sql. Everything is rolled back. The last select shows every check with true or false.
begin;
select set_config('t.c', (select id::text from auth.users where email = 'christian@rimmens.example'), true),
       set_config('t.n', (select id::text from auth.users where email = 'nicolai@rimmens.example'), true),
       set_config('t.j', (select id::text from auth.users where email = 'joan@rimmens.example'), true),
       set_config('t.r', '', true);
-- Nothing real may be waiting or counted during the test; all of this comes back.
delete from public.food_queue; delete from public.food_lookups; delete from public.food_worker;
insert into public.food_worker (key_hash) values (encode(sha256(convert_to('test-key', 'UTF8')), 'hex'));
do $$
declare n int; j jsonb; c text; r text := '';
  good jsonb := '{"name": "TEST", "kcal": 40, "unit": "g", "source": "own", "source_url": "https://example.com", "code": "9999999999999"}';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('t.c'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.food_ask('0000000000000'); r := r || 'christian asks, pc off=' || (j = '{"status": "waiting", "pc_on": false}');
  begin perform 1 from public.food_queue; r := r || '; queue is hidden=false'; exception when insufficient_privilege then r := r || '; queue is hidden=true'; end;
  begin perform 1 from public.food_worker; r := r || '; key is hidden=false'; exception when insufficient_privilege then r := r || '; key is hidden=true'; end;
  begin perform public.food_worker_next('test-key', true); r := r || '; page cannot play the pc=false'; exception when insufficient_privilege then r := r || '; page cannot play the pc=true'; end;
  begin perform public.food_ask('12'); r := r || '; bad code refused=false'; exception when check_violation then r := r || '; bad code refused=true'; end;

  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('t.n'), 'role', 'authenticated')::text, true);
  r := r || '; nicolai never uses the plan=' || (public.food_ask('0000000000017')->>'status' = 'not_allowed');
  begin update public.food_members set ask_claude = true; r := r || '; nicolai cannot turn it on=false'; exception when insufficient_privilege then r := r || '; nicolai cannot turn it on=true'; end;
  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('t.j'), 'role', 'authenticated')::text, true);
  begin perform public.food_ask('0000000000024'); r := r || '; rest of the family refused=false'; exception when insufficient_privilege then r := r || '; rest of the family refused=true'; end;
  r := r || '; rest of the family sees no status=' || (public.food_ask_status('0000000000000') is null);

  reset role; set local role anon; perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  begin perform public.food_ask('0000000000024'); r := r || '; visitors cannot ask=false'; exception when insufficient_privilege then r := r || '; visitors cannot ask=true'; end;
  begin perform public.food_worker_next('wrong', true); r := r || '; wrong key refused=false'; exception when insufficient_privilege then r := r || '; wrong key refused=true'; end;
  begin perform public.food_worker_done('wrong', '0000000000000', good, false); r := r || '; wrong key cannot answer=false'; exception when insufficient_privilege then r := r || '; wrong key cannot answer=true'; end;
  begin perform public.food_worker_check('test-key'); r := r || '; inner check is closed=false'; exception when insufficient_privilege then r := r || '; inner check is closed=true'; end;
  r := r || '; heartbeat takes nothing=' || (public.food_worker_next('test-key', false) is null);
  c := public.food_worker_next('test-key', true); r := r || '; pc gets only the asked one=' || (c = '0000000000000' and public.food_worker_next('test-key', true) is null);
  r := r || '; unasked answer ignored=' || (public.food_worker_done('test-key', '0000000000031', good, false) = 'not asked');
  r := r || '; no answer means later=' || (public.food_worker_done('test-key', c, null, true) = 'waiting' and public.food_worker_next('test-key', true) is null);
  reset role; update public.food_queue set not_before = now(); set local role anon;
  c := public.food_worker_next('test-key', true);
  r := r || '; found is saved=' || (public.food_worker_done('test-key', c, good, false) = 'found');

  reset role;
  select count(*) into n from public.food_barcodes where code = '0000000000000' and source = 'claude' and added_by = current_setting('t.c')::uuid; r := r || '; as claude, on the asked code=' || (n = 1);
  select count(*) into n from public.food_barcodes where code = '9999999999999'; r := r || '; code in the answer is ignored=' || (n = 0);
  insert into public.food_queue (code, owner, status, tries, changed_at) values ('0000000000048', current_setting('t.c')::uuid, 'working', 5, now() - interval '6 minutes'), ('0000000000055', current_setting('t.c')::uuid, 'working', 1, now() - interval '6 minutes');
  c := public.food_worker_next('test-key', true); select count(*) into n from public.food_queue where code = '0000000000048' and status = 'failed';
  r := r || '; half-done taken again, not for ever=' || (c = '0000000000055' and n = 1);
  perform public.food_worker_done('test-key', c, null, false);

  perform set_config('request.jwt.claims', json_build_object('sub', current_setting('t.c'), 'role', 'authenticated')::text, true);
  set local role authenticated;
  j := public.food_ask_status('0000000000000'); r := r || '; page sees found and pc on=' || (j = '{"status": "found", "pc_on": true}');
  r := r || '; not found is not asked twice a day=' || (public.food_ask('0000000000055')->>'status' = 'not_found');
  for i in 1..29 loop perform public.food_ask(lpad((i + 100)::text, 13, '0')); end loop;
  r := r || '; stops at 30=' || (public.food_ask('0000000000999')->>'status' = 'limit');
  reset role;
  perform set_config('t.r', r, true);
end $$;
select current_setting('t.r') as result;
rollback;
