-- Barcodes nobody knows wait here until the program on Christian's PC (worker/) has asked Claude.
-- Run after barcodes.sql. The lookups use Christian's own Claude plan, so only his scans are queued.
begin;

alter table public.food_members add column ask_claude boolean not null default false;
update public.food_members set ask_claude = true where name = 'Christian';

create table public.food_queue (
  code text primary key check (code ~ '^([0-9]{8}|[0-9]{13,14})$'),
  owner uuid not null references public.food_members(id) on delete cascade,
  status text not null default 'waiting' check (status in ('waiting', 'working', 'found', 'not_found', 'failed')),
  tries integer not null default 0,
  not_before timestamptz not null default now(),
  asked_at timestamptz not null default now(),
  changed_at timestamptz not null default now()
);
-- The PC's key, as a SHA-256 only, and when it was last heard from.
create table public.food_worker (
  key_hash text primary key check (key_hash ~ '^[0-9a-f]{64}$'),
  last_seen timestamptz
);
alter table public.food_queue enable row level security;
alter table public.food_worker enable row level security;
revoke all on public.food_queue, public.food_worker from anon, authenticated;

-- For the page: how far is this barcode, and is the PC on?
create function public.food_ask_status(p_code text) returns jsonb
  language sql stable security definer set search_path = ''
  as $$ select jsonb_build_object(
    'status', case when exists (select 1 from public.food_barcodes where code = p_code) then 'found'
                   else coalesce((select status from public.food_queue where code = p_code), 'none') end,
    'pc_on', coalesce((select max(last_seen) > now() - interval '45 seconds' from public.food_worker), false))
  where public.food_is_member() $$;

-- For the page: put a barcode in the queue.
create function public.food_ask(p_code text) returns jsonb
  language plpgsql security definer set search_path = ''
  as $$ declare s jsonb := public.food_ask_status(p_code); begin
    if s is null then raise exception 'not a member' using errcode = '42501'; end if;
    if s->>'status' in ('found', 'waiting', 'working') then return s; end if;
    if not (select ask_claude from public.food_members where id = auth.uid()) then return s || '{"status": "not_allowed"}'; end if;
    -- The same question again within a day gives the same answer.
    if exists (select 1 from public.food_queue where code = p_code and status = 'not_found' and changed_at > now() - interval '1 day') then return s; end if;
    if not public.food_lookup_take(auth.uid(), p_code) then return s || '{"status": "limit"}'; end if;
    insert into public.food_queue (code, owner) values (p_code, auth.uid())
      on conflict (code) do update set owner = excluded.owner, status = 'waiting', tries = 0, not_before = now(), asked_at = now(), changed_at = now();
    return s || '{"status": "waiting"}';
  end $$;

create function public.food_worker_check(p_key text) returns void
  language plpgsql security definer set search_path = ''
  as $$ begin
    update public.food_worker set last_seen = now() where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
    if not found then raise exception 'wrong key' using errcode = '42501'; end if;
  end $$;

-- For the PC: says it is on and, if asked to, takes the oldest barcode. One left half-done is taken again after 5 minutes.
create function public.food_worker_next(p_key text, p_take boolean) returns text
  language plpgsql security definer set search_path = ''
  as $$ declare c text; begin
    perform public.food_worker_check(p_key);
    if not p_take then return null; end if;
    update public.food_queue set status = 'failed', changed_at = now()
      where status = 'working' and changed_at < now() - interval '5 minutes' and tries >= 5;
    update public.food_queue set status = 'working', tries = tries + 1, changed_at = now()
      where code = (select code from public.food_queue
        where (status = 'waiting' and not_before <= now()) or (status = 'working' and changed_at < now() - interval '5 minutes')
        order by asked_at limit 1 for update skip locked)
      returning code into c;
    return c;
  end $$;

-- For the PC: the answer. A row = found, null = not found, p_retry = Claude did not answer, try again in 15 minutes (5 times at most).
create function public.food_worker_done(p_key text, p_code text, p_row jsonb, p_retry boolean) returns text
  language plpgsql security definer set search_path = ''
  as $$ declare q public.food_queue; s text; begin
    perform public.food_worker_check(p_key);
    select * into q from public.food_queue where code = p_code and status = 'working' for update;
    if not found then return 'not asked'; end if; -- only barcodes that were asked for can be answered
    if p_retry then
      s := case when q.tries >= 5 then 'failed' else 'waiting' end;
    elsif p_row is null then s := 'not_found';
    else
      insert into public.food_barcodes (code, name, kcal, protein, carb, fat, fiber, sugar, salt, unit, portion, source, source_url, added_by)
        select p_code, r.name, r.kcal, r.protein, r.carb, r.fat, r.fiber, r.sugar, r.salt, r.unit, r.portion, 'claude', r.source_url, q.owner
        from jsonb_populate_record(null::public.food_barcodes, p_row) r
        on conflict (code) do nothing;
      s := 'found';
    end if;
    update public.food_queue set status = s, changed_at = now(), not_before = now() + case when p_retry then interval '15 minutes' else interval '0' end where code = p_code;
    return s;
  end $$;

revoke execute on function public.food_ask_status(text), public.food_ask(text), public.food_worker_check(text), public.food_worker_next(text, boolean), public.food_worker_done(text, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.food_ask_status(text), public.food_ask(text) to authenticated;
grant execute on function public.food_worker_next(text, boolean), public.food_worker_done(text, text, jsonb, boolean) to anon;

-- The server function these were for is gone.
revoke all on public.food_members, public.food_barcodes from service_role;
revoke execute on function public.food_lookup_take(uuid, text) from service_role;

commit;
