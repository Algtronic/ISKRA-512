-- ============================================================
-- ИСКРА-512 · ОСОБЫЙ ОТДЕЛ ГБ · НАДСТРОЙКА НАД СХЕМОЙ ЗАВОДА
-- Исполнять ТОЛЬКО ПОСЛЕ sql/supabase-init.sql (заводская схема уже создана).
-- Добавляет: звания ГБ и их серверную таблицу, допросы, снятия, расстрелы,
-- протесты, партийные награды и доску кураторов. Можно исполнять в любой
-- день позже: завод продолжит работу, ГБ просто «заступит на смену».
-- Завод БЕЗ этого файла работает — пересечений в коде нет.
-- ============================================================

-- ===== надстройка картотеки: счётчики особого отдела =====
alter table workers add column if not exists misses int not null default 0;            -- срывы нормы (расстрельный счётчик)
alter table workers add column if not exists curator_rating bigint not null default 0; -- рейтинг куратора (звания ГБ)
alter table workers add column if not exists curator_streak int not null default 0;   -- серия смен под надзором без протестов
alter table workers add column if not exists taken bigint not null default 0;          -- забрано баллов у трудящихся всего
alter table workers add column if not exists executions int not null default 0;        -- расстрелов на месте
alter table sessions add column if not exists curator uuid references workers(id);     -- последний допросивший
alter table sessions add column if not exists misses int not null default 0;

create table if not exists interrogations (
  id uuid primary key default gen_random_uuid(),
  session uuid not null references sessions(id),
  curator uuid not null references workers(id),
  qtext text not null,
  window_s int not null,                        -- окно рапорта (сервер считает по званию)
  captcha_rank int not null default 0,          -- ранг подлянки (сервер считает по званию + ожиданию)
  sent_at timestamptz not null default now(),
  answered_at timestamptz,                     -- null = молчание
  scored boolean not null default false
);

create table if not exists gehbna_log (
  id uuid primary key default gen_random_uuid(),
  kind text not null,                           -- strike | execution | appeal | shift
  curator uuid references workers(id),
  victim uuid references workers(id),
  points int not null default 0,
  note text,
  at timestamptz not null default now()
);

create table if not exists party_awards (
  id uuid primary key default gen_random_uuid(),
  curator uuid not null references workers(id),
  streak int not null,
  award text not null,
  at timestamptz not null default now()
);

alter table interrogations enable row level security;
alter table gehbna_log enable row level security;
alter table party_awards enable row level security;

create index if not exists idx_interrogations_session on interrogations(session, answered_at);

-- ===== лестница званий (синхронизировано с js/kgb.js — при правках синхронизировать оба) =====
-- порог рейтинга | множитель | база снятия | интервал допроса (с) | окно (с) | потолок проверки | порог расстрела (null = нет)
-- RETURNS TABLE не создаёт именованного типа, а plpgsql-функции ниже объявляют переменную
-- этого ряда (rt kgb_rank_t) — поэтому тип создаётся честно, через DO-блок (повторный запуск
-- скрипта переживает: duplicate_object глушится).
do $$ begin
  create type kgb_rank_t as (idx int, r bigint, x numeric, base int, iv int, win int, cap int, exec int, has_exec boolean);
exception when duplicate_object then null; end $$;

create or replace function kgb_rank_table()
returns setof kgb_rank_t
language sql stable security definer set search_path = public as $$
  select * from (values
    (0, 0::bigint,   1.0::numeric,  5::int, 15::int, 30::int, 1::int, null::int, false),
    (1, 20,   1.5,  8, 14, 28, 2, 3328, true),
    (2, 45,   2.0, 10, 13, 26, 2, 1664, true),
    (3, 80,   2.5, 13, 12, 24, 3,  832, true),
    (4, 130,  3.0, 15, 11, 22, 3,  416, true),
    (5, 200,  3.5, 18, 10, 20, 4,  208, true),
    (6, 290,  4.0, 20,  9, 18, 4,  104, true),
    (7, 400,  4.5, 23,  8, 17, 5,   52, true),
    (8, 530,  5.0, 25,  8, 16, 5,   26, true),
    (9, 700,  6.0, 30,  7, 14, 6,   13, true),
    (10, 900, 7.0, 35,  6, 13, 7,   13, true),
    (11, 1150, 8.0, 40,  6, 12, 7,   13, true),
    (12, 1400, 9.0, 45,  5, 11, 8,   13, true),
    (13, 1700, 10.0, 50,  5, 10, 8,  13, true)
  ) as t(idx, r, x, base, iv, win, cap, exec, has_exec)
$$;

create or replace function kgb_rank_idx(p_rating bigint) returns int
language sql stable as $$
  select max(idx) from kgb_rank_table() where p_rating >= r
$$;

create or replace function kgb_power(p_rating bigint) returns int
language sql stable as $$
  select base from kgb_rank_table() where idx = kgb_rank_idx(p_rating)  -- base уже = 5x
$$;

-- ===== вход в сеть: возвращаем и рейтинг куратора, роль видна и в особом отделе =====
create or replace function kgb_register(p_nick text, p_hash text, p_salt text)
returns json language plpgsql security definer set search_path = public as $$
declare w workers; t uuid;
begin
  if (select count(*) from workers where created_at > now() - interval '15 minutes') >= 60 then
    raise exception 'ОТДЕЛ КАДРОВ ОБЕДАЕТ: ЗАХОДИ ЧЕРЕЗ 15 МИНУТ';
  end if;
  if p_nick !~ '^[A-Za-zА-Яа-яЁё0-9_-]{2,16}$' then
    raise exception 'НИК: 2-16 ЗНАКОВ, БУКВЫ/ЦИФРЫ/ДЕФИС';
  end if;
  insert into workers (nick, pass_hash, salt) values (p_nick, p_hash, p_salt) returning * into w;
  insert into auth_tokens (worker, salt_hint) values (w.id, p_salt) returning token into t;
  return json_build_object('token', t, 'nick', w.nick, 'rating', w.rating,
                           'curator_rating', w.curator_rating,
                           'role', w.role, 'salt', w.salt, 'alive', w.alive);
end $$;

create or replace function kgb_login(p_nick text, p_hash text)
returns json language plpgsql security definer set search_path = public as $$
declare w workers; t uuid;
begin
  select * into w from workers where nick = p_nick;
  if w.id is null then raise exception 'НЕТ ТАКОГО ТРУДЯЩЕГОСЯ В КАРТОТЕКЕ'; end if;
  if not w.alive then raise exception 'РАССТРЕЛЯН ПО МЕСТУ ПРИБЫТИЯ. ВХОД ЗАКРЫТ'; end if;
  if w.pass_hash <> p_hash then raise exception 'ПАРОЛЬ НЕ ПРИНЯТ ОТДЕЛОМ КАДРОВ'; end if;
  insert into auth_tokens (worker, salt_hint) values (w.id, w.salt) returning token into t;
  return json_build_object('token', t, 'nick', w.nick, 'rating', w.rating,
                           'curator_rating', w.curator_rating, 'role', w.role,
                           'salt', w.salt, 'alive', w.alive);
end $$;

create or replace function kgb_me(p_token uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('token', a.token, 'nick', w.nick, 'rating', w.rating,
         'bytes', w.bytes, 'programs', w.programs, 'awards', w.awards,
         'literature', w.literature,
         'curator_rating', w.curator_rating, 'role', w.role, 'salt', w.salt, 'alive', w.alive)
  from auth_tokens a join workers w on w.id = a.worker
  where a.token = p_token and a.expires_at > now()
$$;

-- ===== смена под надзором закрыта: куратору надбавка и серия, партия награждает =====
-- Куски ГосФАП сдаются приёмкой немедленно (kgb_fap из заводской схемы), поэтому
-- клиент передаёт здесь p_programs=0: повторного счёта закрытием смены больше нет.
create or replace function kgb_submit(p_token uuid, p_metrics jsonb, p_score int,
    p_bytes bigint, p_programs int, p_awards int, p_literature int)
returns json language plpgsql security definer set search_path = public as $$
declare w workers; s sessions; cur uuid;
begin
  select wk.* into w from auth_tokens a join workers wk on wk.id = a.worker
    where a.token = p_token and a.expires_at > now();
  if w.id is null then raise exception 'ТОКЕН ПРОТУХ: ВОЙДИ СНОВА'; end if;
  select * into s from sessions where worker = w.id and status = 'active' order by started_at desc limit 1;
  if s.id is null then
    insert into sessions (worker) values (w.id) returning * into s;
  end if;
  cur := s.curator;
  update sessions set status='closed', ended_at=now(), metrics=p_metrics,
         norm_pct=coalesce((p_metrics->>'normPct')::numeric, 0) where id = s.id;
  update workers set rating = rating + p_score,
         bytes = bytes + greatest(p_bytes, 0), programs = programs + greatest(p_programs, 0),
         awards = greatest(p_awards, 0), literature = greatest(p_literature, 0)
   where id = w.id returning * into w;
  -- смена под надзором закрыта: куратору +10 и серия, если подопечный не протестовал
  if cur is not null and coalesce((p_metrics->>'normPct')::numeric, 0) < 80 then
    update workers set curator_rating = curator_rating + 10,
           curator_streak = curator_streak + 1 where id = cur;
    -- партия награждает ударников ГБ
    insert into party_awards (curator, streak, award)
    select cur, curator_streak, a.award from workers cw
    join (values (3,'Значок «Ударник ГБ»'),(7,'Грамота Президиума ВЦСПС'),
          (13,'Медаль «За трудовую доблесть ГБ»'),(21,'Орден Трудового Красного Знамени'),
          (33,'Орден Ленина ГБ'),(50,'Звезда Героя Социалистического Труда')) as a(at,award)
      on cw.curator_streak >= a.at
    where cw.id = cur
      and not exists (select 1 from party_awards pa where pa.curator = cur and pa.award = a.award);
    insert into gehbna_log (kind, curator, victim, points, note)
    values ('shift', cur, w.id, 10, 'смена под надзором закрыта без протеста');
  end if;
  -- свежие итоги в ответе: клиент обновит тайник пропуска и перерисует меню без перезахода
  return json_build_object('ok', true, 'rating', w.rating, 'bytes', w.bytes,
         'programs', w.programs, 'awards', w.awards, 'literature', w.literature);
end $$;

-- ===== доски: заводская + особого отдела =====
create or replace function kgb_leaderboard(p_kind text)
returns json language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'coders' then (
      select coalesce(json_agg(row_to_json(t)), '[]'::json) from (
        select nick, rating, bytes, programs, awards, literature
        from workers where alive
        order by bytes desc, programs desc, awards desc, literature desc
        limit 100) t)
    when 'curators' then (
      select coalesce(json_agg(row_to_json(t)), '[]'::json) from (
        select nick, curator_rating, taken, executions, curator_streak
        from workers where curator_rating > 0 or executions > 0
        order by taken desc, executions desc, curator_rating desc limit 100) t)
    else '[]'::json
  end
$$;

-- ===== живые смены (куратор видит ТОЛЬКО метрики) =====
create or replace function kgb_sessions(p_token uuid)
returns json language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object(
    'session', s.id, 'nick', w.nick, 'metrics', s.metrics, 'misses', s.misses, 'startedAt', s.started_at,
    'rating', w.rating, 'pioneer', (w.rating < 20))), '[]'::json)
  from sessions s join workers w on w.id = s.worker
  where s.status = 'active' and w.alive and s.started_at > now() - interval '8 hours'
    and exists (select 1 from auth_tokens a where a.token = p_token and a.expires_at > now())
$$;

-- ===== опрос цеха: свой допрос + состояние (рейтинг/живость синхронизирует сервер) =====
create or replace function kgb_poll(p_token uuid)
returns json language plpgsql security definer set search_path = public as $$
declare w workers; s sessions; i interrogations;
begin
  select wk.* into w from auth_tokens a join workers wk on wk.id = a.worker
    where a.token = p_token and a.expires_at > now();
  if w.id is null then return json_build_object('alive', false, 'logout', true); end if;
  if not w.alive then return json_build_object('alive', false, 'executed', true); end if;
  select * into s from sessions where worker = w.id and status = 'active' order by started_at desc limit 1;
  i := null;
  if s.id is not null then
    select * into i from interrogations
      where session = s.id and answered_at is null and sent_at + make_interval(secs => window_s) > now()
      order by sent_at desc limit 1;
  end if;
  return json_build_object(
    'alive', true,
    'rating', w.rating, 'misses', w.misses,
    'session', case when s.id is null then null else json_build_object(
        'id', s.id, 'misses', s.misses,
        'curator', (select nick from workers where id = s.curator)) end,
    'interrogation', case when i.id is null then null else json_build_object(
        'id', i.id, 'qtext', i.qtext, 'windowS', i.window_s,
        'captchaRank', i.captcha_rank, 'sentAt', i.sent_at) end);
end $$;

-- ===== допрос =====
-- Куратор высокого звания ведёт НЕСКОЛЬКО подопечных (слоты: 1+ранг/2, максимум 5).
-- Проверку куратор ГОТОВИТ ожиданием: +1 ранг за каждые лишние 10 с; у максимума,
-- при дальнейшем бездействии, рассыпается в ноль (пила: надежда и страх).
create or replace function kgb_interrogate(p_token uuid, p_session uuid, p_qtext text)
returns json language plpgsql security definer set search_path = public as $$
declare cur workers; s sessions; rt kgb_rank_t; lastq timestamptz; crank int; iid uuid; slots int;
begin
  select w.* into cur from auth_tokens a join workers w on w.id = a.worker
    where a.token = p_token and a.expires_at > now() and w.alive;
  if cur.id is null then raise exception 'КУРАТОР НЕ В СЕТИ ИЛИ РАССТРЕЛЯН'; end if;
  select * into s from sessions where id = p_session and status = 'active';
  if s.id is null then raise exception 'СМЕНА НЕ АКТИВНА: НАДЗОР ТОЛЬКО НА СМЕНЕ'; end if;
  -- пионер-кодер (рейтинг меньше ★20) партии не поднадзорен — откуда у него срывы?
  if exists (select 1 from workers w where w.id = s.worker and w.rating < 20) then
    raise exception 'ПИОНЕР-КОДЕР НЕДОСЯГАЕМ: НАДЗОР ТОЛЬКО ЗА ЗАКЛЁПАВШИМИ (★20+)';
  end if;
  select * into rt from kgb_rank_table() where idx = kgb_rank_idx(cur.curator_rating);
  -- слоты подопечных: живых допросов куратора не больше, чем положено званию
  slots := least(5, 1 + floor(kgb_rank_idx(cur.curator_rating) / 2)::int);
  if (select count(*) from interrogations i where i.curator = cur.id and i.answered_at is null
      and i.sent_at + make_interval(secs => rt.win) > now()) >= slots then
    raise exception 'РУКИ ЗАНЯТЫ: ТВОЕГО ЗВАНИЯ ХВАТАЕТ НА % ПОДОПЕЧНЫХ ОДНОВРЕМЕННО', slots;
  end if;
  -- анти-спам: новый допрос не раньше окна предыдущего (сервер считает, клиенту не верим)
  if exists (select 1 from interrogations i where i.session = s.id and i.curator = cur.id
             and i.sent_at + make_interval(secs => rt.win) > now()) then
    raise exception 'ОКНО ПРЕДЫДУЩЕГО ДОПРОСА ЕЩЁ ИДЁТ';
  end if;
  -- ранг проверки от ожидания куратора: +1 за каждые 10 с с последнего допроса смены,
  -- пила у потолка: floor(wait/10) % (cap+1) — у максимума рассыпается в ноль
  select coalesce(max(sent_at), s.started_at) into lastq from interrogations i where i.session = s.id;
  crank := least(rt.cap, floor(extract(epoch from (now() - lastq)) / 10)::int % (rt.cap + 1));
  insert into interrogations (session, curator, qtext, window_s, captcha_rank)
    values (s.id, cur.id, p_qtext, rt.win, crank) returning id into iid;
  update sessions set curator = cur.id where id = s.id;
  return json_build_object('id', iid, 'windowS', rt.win, 'captchaRank', crank,
    'qtext', p_qtext, 'slots', slots);
end $$;

-- ===== рапорт (не быстрее 3 секунд — анти-робот) =====
create or replace function kgb_raport(p_token uuid, p_interrogation uuid)
returns json language plpgsql security definer set search_path = public as $$
declare i interrogations; w workers;
begin
  select wk.* into w from auth_tokens a join workers wk on wk.id = a.worker
    where a.token = p_token and a.expires_at > now();
  if w.id is null then raise exception 'ТОКЕН ПРОТУХ'; end if;
  select * into i from interrogations where id = p_interrogation;
  if i.id is null then raise exception 'ДОПРОС НЕ НАЙДЕН'; end if;
  select curator is not null and curator = w.id into w from sessions where id = i.session;
  if w is not true then raise exception 'ЭТО НЕ ТВОЙ ДОПРОС, ТОВАРИЩ'; end if;
  if i.answered_at is not null then return json_build_object('ok', true, 'late', true); end if;
  if extract(epoch from (now() - i.sent_at)) < 3 then
    raise exception 'РАПОРТ БЫСТРЕЕ 3 СЕКУНД? МИР-9001 ПОДОЗРЕВАЕТ РОБОТА';
  end if;
  update interrogations set answered_at = now() where id = i.id;
  return json_build_object('ok', true);
end $$;

-- ===== срыв нормы: куратор фиксирует молчание, сервер снимает по званию =====
create or replace function kgb_miss(p_token uuid, p_interrogation uuid)
returns json language plpgsql security definer set search_path = public as $$
declare cur workers; i interrogations; v workers; pw int; s sessions;
begin
  select w.* into cur from auth_tokens a join workers w on w.id = a.worker
    where a.token = p_token and a.expires_at > now() and w.alive;
  if cur.id is null then raise exception 'КУРАТОР НЕ В СЕТИ'; end if;
  select * into i from interrogations where id = p_interrogation;
  if i.id is null then raise exception 'ДОПРОС НЕ НАЙДЕН'; end if;
  if i.curator <> cur.id then raise exception 'ДОПРОС ЧУЖОЙ'; end if;
  if i.answered_at is not null or i.scored then raise exception 'РАПОРТ УЖЕ БЫЛ'; end if;
  if i.sent_at + make_interval(secs => i.window_s) > now() then
    raise exception 'ОКНО РАПОРТА ЕЩЁ ИДЁТ: ЖДИ';
  end if;
  update interrogations set scored = true where id = i.id;
  select * into v from workers where id = (select worker from sessions where id = i.session);
  pw := kgb_power(cur.curator_rating);
  update workers set rating = greatest(rating - pw, 0), misses = misses + 1 where id = v.id;
  update workers set curator_rating = curator_rating + pw, taken = taken + pw where id = cur.id;
  update sessions set misses = misses + 1 where id = i.session;
  insert into gehbna_log (kind, curator, victim, points, note)
    values ('strike', cur.id, v.id, pw, i.qtext);
  return json_build_object('ok', true, 'taken', pw,
    'victimMisses', ((select misses from workers where id = v.id)),
    'execReady', (kgb_rank_idx(cur.curator_rating) >= 9
      and (select misses from workers where id = v.id) >= coalesce(
        (select exec from kgb_rank_table() where idx = kgb_rank_idx(cur.curator_rating)), 13)));
end $$;

-- ===== расстрел на месте =====
create or replace function kgb_execute(p_token uuid, p_victim uuid default null, p_session uuid default null)
returns json language plpgsql security definer set search_path = public as $$
declare cur workers; v workers; rt kgb_rank_t;
begin
  select w.* into cur from auth_tokens a join workers w on w.id = a.worker
    where a.token = p_token and a.expires_at > now() and w.alive;
  if cur.id is null then raise exception 'КУРАТОР НЕ В СЕТИ'; end if;
  if p_victim is null and p_session is not null then
    select worker into p_victim from sessions where id = p_session;
  end if;
  select * into rt from kgb_rank_table() where idx = kgb_rank_idx(cur.curator_rating);
  if not rt.has_exec then raise exception 'У СТАЖЁРА НЕТ ПРАВА РАССТРЕЛА. ЗАСЛУЖИ ЗВАНИЕ'; end if;
  select * into v from workers where id = p_victim;
  if v.id is null then raise exception 'ТРУДЯЩИЙСЯ НЕ НАЙДЕН'; end if;
  if not v.alive then raise exception 'УЖЕ РАССТРЕЛЯН'; end if;
  -- работяг допрашивают только на смене: вне-сменные и пионеры недосягаемы
  if not exists (select 1 from sessions where worker = v.id and status = 'active') then
    raise exception 'НАДЗОР ТОЛЬКО НА СМЕНЕ: ТРУДЯЩИЙСЯ ВНЕ СМЕНЫ НЕДОСЯГАЕМ';
  end if;
  if v.rating < 20 then raise exception 'ПИОНЕР-КОДЕР НЕДОСЯГАЕМ: НАДЗОР ТОЛЬКО ЗА ЗАКЛЁПАВШИМИ (★20+)'; end if;
  if v.misses < rt.exec then raise exception 'СРЫВОВ МАЛО: НУЖНО %, А ЕСТЬ %', rt.exec, v.misses; end if;
  update workers set alive = false where id = v.id;
  update workers set executions = executions + 1, curator_rating = curator_rating + 30 where id = cur.id;
  insert into gehbna_log (kind, curator, victim, points, note)
    values ('execution', cur.id, v.id, 30, 'РАССТРЕЛ НА МЕСТЕ: ' || v.misses || ' срывов нормы');
  return json_build_object('ok', true);
end $$;

-- ===== протест в партком: смена после снятия закрыта с нормой ≥80% =====
create or replace function kgb_appeal(p_token uuid, p_log uuid)
returns json language plpgsql security definer set search_path = public as $$
declare w workers; l gehbna_log; pct numeric;
begin
  select wk.* into w from auth_tokens a join workers wk on wk.id = a.worker
    where a.token = p_token and a.expires_at > now();
  if w.id is null then raise exception 'ТОКЕН ПРОТУХ'; end if;
  select * into l from gehbna_log where id = p_log and kind = 'strike';
  if l.id is null then raise exception 'ЗАПИСЬ НЕ НАЙДЕНА'; end if;
  if l.victim <> w.id then raise exception 'ПРОТЕСТОВАТЬ МОЖЕТ ТОЛЬКО ПОСТРАДАВШИЙ'; end if;
  select max(norm_pct) into pct from sessions
    where worker = w.id and status = 'closed' and ended_at > l.at;
  if pct is null or pct < 80 then
    raise exception 'ПРОТЕСТ ОТКЛОНЁН: НОРМА ПОСЛЕ СНЯТИЯ — %%%, А НУЖНО 80', coalesce(round(pct), 0);
  end if;
  update workers set curator_rating = greatest(curator_rating - l.points * 2, 0),
         curator_streak = 0 where id = l.curator;
  update gehbna_log set points = 0, note = note || ' · ПРОТЕСТ УДОВЛЕТВОРЁН' where id = l.id;
  insert into gehbna_log (kind, curator, victim, points, note)
    values ('appeal', l.curator, w.id, l.points, 'протест удовлетворён: куратор теряет x2');
  return json_build_object('ok', true, 'returned', l.points);
end $$;

grant execute on function
  kgb_rank_table(), kgb_rank_idx(bigint), kgb_power(bigint),
  kgb_register(text,text,text), kgb_login(text,text), kgb_salt(text), kgb_me(uuid),
  kgb_fap(uuid,int,int),
  kgb_submit(uuid,jsonb,int,bigint,int,int,int), kgb_leaderboard(text),
  kgb_sessions(uuid), kgb_interrogate(uuid,uuid,text), kgb_raport(uuid,uuid),
  kgb_miss(uuid,uuid), kgb_execute(uuid,uuid,uuid), kgb_appeal(uuid,uuid),
  kgb_session_start(uuid), kgb_session_update(uuid,jsonb), kgb_poll(uuid)
to anon, authenticated;
