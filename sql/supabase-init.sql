-- ============================================================
-- ИСКРА-512 · ЗАВОДСКАЯ СЕТЬ ВС-1 · СХЕМА ЗАВОДА (Supabase)
-- Вставить ЦЕЛИКОМ в SQL Editor проекта Supabase и выполнить.
-- Это ЗАВОДНАЯ часть: картотека трудящихся, смены, доска почёта завода.
-- Особый отдел ГБ (допросы, звания, снятия, расстрелы) — ОТДЕЛЬНЫЙ файл
-- sql/gb-init.sql: исполняется ПОЗЖЕ и только когда ГБ понадобится.
-- Без него завод работает полноценно.
-- Клиенты ходят ТОЛЬКО через RPC kgb_* (PostgREST; имя историческое — так
-- сеть звалась до раздела завода и ГБ): таблицы от anon закрыты (RLS без
-- политик), пишут SECURITY DEFINER-функции, проверяющие права на сервере —
-- клиенту не верим.
-- ============================================================
create extension if not exists pgcrypto;

create table if not exists workers (
  id uuid primary key default gen_random_uuid(),
  nick text unique not null,
  pass_hash text not null,
  salt text not null,
  role text not null default 'coder',           -- 'coder' | 'curator' (обе роли может один)
  rating bigint not null default 0,             -- соцрейтинг (баллы)
  bytes bigint not null default 0,              -- накопано байт за смены
  programs int not null default 0,              -- принятых кусков ГосФАП
  awards int not null default 0,                -- медалей (последний поданный итог)
  literature int not null default 0,            -- единиц идеологической литературы
  alive boolean not null default true,          -- живость в картотеке (в false ставит только расстрел — gb-init.sql)
  created_at timestamptz not null default now()
);

create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  worker uuid not null references workers(id),
  status text not null default 'active',        -- active | closed
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  metrics jsonb not null default '{}'::jsonb,   -- ТОЛЬКО метрики: байты/%/приёмки/пик. Код и текст не покидают браузер
  norm_pct numeric not null default 0
  -- куратора и счётчик срывов добавит sql/gb-init.sql (надзор особого отдела)
);

create table if not exists auth_tokens (
  token uuid primary key default gen_random_uuid(),
  worker uuid not null references workers(id),
  salt_hint text,                               -- последняя соль для быстрого пересчёта на клиенте
  expires_at timestamptz not null default now() + interval '7 days'
);

alter table workers enable row level security;
alter table sessions enable row level security;
alter table auth_tokens enable row level security;
-- политик нет = anon/access не видит строки напрямую; всё через kgb_* RPC ниже.

-- индексы под горячие опросы (живые смены, пропуска)
create index if not exists idx_sessions_worker_status on sessions(worker, status);
create index if not exists idx_tokens_worker on auth_tokens(worker);

-- ===== вход в сеть =====
create or replace function kgb_register(p_nick text, p_hash text, p_salt text)
returns json language plpgsql security definer set search_path = public as $$
declare w workers; t uuid;
begin
  -- anon-ключ публичный, поэтому отдел кадров против спама: не больше 60 дел за 15 минут
  if (select count(*) from workers where created_at > now() - interval '15 minutes') >= 60 then
    raise exception 'ОТДЕЛ КАДРОВ ОБЕДАЕТ: ЗАХОДИ ЧЕРЕЗ 15 МИНУТ';
  end if;
  if p_nick !~ '^[A-Za-zА-Яа-яЁё0-9_-]{2,16}$' then
    raise exception 'ПОЗЫВНОЙ: 2-16 ЗНАКОВ, БУКВЫ/ЦИФРЫ/ДЕФИС';
  end if;
  insert into workers (nick, pass_hash, salt) values (p_nick, p_hash, p_salt) returning * into w;
  insert into auth_tokens (worker, salt_hint) values (w.id, p_salt) returning token into t;
  return json_build_object('token', t, 'nick', w.nick, 'rating', w.rating,
                           'bytes', w.bytes, 'programs', w.programs, 'awards', w.awards,
                           'literature', w.literature, 'role', w.role, 'salt', w.salt, 'alive', w.alive);
end $$;

create or replace function kgb_login(p_nick text, p_hash text)
returns json language plpgsql security definer set search_path = public as $$
declare w workers; t uuid;
begin
  select * into w from workers where nick = p_nick;
  if w.id is null then raise exception 'НЕТ ТАКОГО ТРУДЯЩЕГОСЯ В КАРТОТЕКЕ'; end if;
  if not w.alive then raise exception 'ДЕЛО ЗАКРЫТО: ВХОД НЕВОЗМОЖЕН'; end if;
  if w.pass_hash <> p_hash then raise exception 'ПАРОЛЬ НЕ ПРИНЯТ ОТДЕЛОМ КАДРОВ'; end if;
  insert into auth_tokens (worker, salt_hint) values (w.id, w.salt) returning token into t;
  return json_build_object('token', t, 'nick', w.nick, 'rating', w.rating,
                           'bytes', w.bytes, 'programs', w.programs, 'awards', w.awards,
                           'literature', w.literature, 'role', w.role, 'salt', w.salt, 'alive', w.alive);
end $$;

-- ===== соль на вход =====
-- Хэш пароля считает КЛИЕНТ (PBKDF2), значит соль нужна ДО входа. Раньше клиент брал
-- её только из своего тайника (последняя сессия в этом браузере): после выхода, из
-- другого браузера или под другим позывным тайник пуст — и вход разбивался о
-- «ПАРОЛЬ НЕ ПРИНЯТ ОТДЕЛОМ КАДРОВ», хотя пароль верный. Теперь соль выдаёт сервер.
-- Соль — не секрет (лежит рядом с хэшем и уходит в базу при найме), прятать её нечего;
-- неизвестным позывным выдаём мнимую соль (md5 от позывного) — картотеку не щупать.
create or replace function kgb_salt(p_nick text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('salt',
         coalesce((select salt from workers where nick = p_nick),
                  md5('в картотеке нет такого: ' || p_nick)))
$$;

create or replace function kgb_me(p_token uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object('token', a.token, 'nick', w.nick, 'rating', w.rating,
         'bytes', w.bytes, 'programs', w.programs, 'awards', w.awards,
         'literature', w.literature, 'role', w.role, 'salt', w.salt, 'alive', w.alive)
  from auth_tokens a join workers w on w.id = a.worker
  where a.token = p_token and a.expires_at > now()
$$;

-- ===== приёмка куска ГосФАП: картотека узнаёт СРАЗУ, не дожидаясь закрытия смены =====
-- Раньше агрегаты уезжали в базу только закрытием смены (kgb_submit), причём кусок
-- там значился как «+1 за смену с выполнившейся программой». Итог: вошедший в сеть
-- сдавал программу приёмкой — кусок жил только в локальном личном деле (fap в
-- localStorage), а сетевая статистика позывного оставалась пустой; пионерская же
-- практика (приёмка ВНЕ смены) до базы не доходила вовсе — сдавать было нечего.
-- Теперь КАЖДЫЙ принятый фондом кусок при живом входе уходит в базу немедленно:
--   programs +1 — кусок сразу виден в статистике и на доске почёта;
--   p_points — очки только при приёмке ВНЕ смены (пионерская практика): в смене очки
--   куска — товар смены, их сдаёт закрытие (kgb_submit, p_score), поэтому клиент
--   передаёт 0, и двойного счёта не возникает. Повторную приёмку фонд не принимает —
--   и вызова этой функции не будет.
create or replace function kgb_fap(p_token uuid, p_programs int, p_points int)
returns json language plpgsql security definer set search_path = public as $$
declare w workers;
begin
  select wk.* into w from auth_tokens a join workers wk on wk.id = a.worker
    where a.token = p_token and a.expires_at > now() and wk.alive;
  if w.id is null then raise exception 'ПРОПУСК ПРОСРОЧЕН: ВОЙДИ СНОВА'; end if;
  update workers set programs = programs + greatest(p_programs, 0),
         rating = rating + greatest(p_points, 0)
   where id = w.id returning * into w;
  -- свежие итоги в ответе: клиент обновит тайник, и меню цеха покажет правду без перезахода
  return json_build_object('ok', true, 'rating', w.rating, 'bytes', w.bytes,
         'programs', w.programs, 'awards', w.awards, 'literature', w.literature);
end $$;

-- ===== смена: закрытие + агрегаты =====
-- (надбавку куратору за смену под надзором добавляет sql/gb-init.sql поверх)
create or replace function kgb_submit(p_token uuid, p_metrics jsonb, p_score int,
    p_bytes bigint, p_programs int, p_awards int, p_literature int)
returns json language plpgsql security definer set search_path = public as $$
declare w workers; s sessions;
begin
  select wk.* into w from auth_tokens a join workers wk on wk.id = a.worker
    where a.token = p_token and a.expires_at > now();
  if w.id is null then raise exception 'ПРОПУСК ПРОСРОЧЕН: ВОЙДИ СНОВА'; end if;
  select * into s from sessions where worker = w.id and status = 'active' order by started_at desc limit 1;
  if s.id is null then
    insert into sessions (worker) values (w.id) returning * into s;
  end if;
  update sessions set status='closed', ended_at=now(), metrics=p_metrics,
         norm_pct=coalesce((p_metrics->>'normPct')::numeric, 0) where id = s.id;
  update workers set rating = rating + p_score,
         bytes = bytes + greatest(p_bytes, 0), programs = programs + greatest(p_programs, 0),
         awards = greatest(p_awards, 0), literature = greatest(p_literature, 0)
   where id = w.id returning * into w;
  -- свежие итоги в ответе: клиент обновит тайник пропуска, и меню цеха покажет
  -- правду без перезахода (тот же контракт, что у kgb_fap)
  return json_build_object('ok', true, 'rating', w.rating, 'bytes', w.bytes,
         'programs', w.programs, 'awards', w.awards, 'literature', w.literature);
end $$;

-- ===== живая смена: старт/обновление метрик (только метрики, код не покидает браузер) =====
create or replace function kgb_session_start(p_token uuid)
returns json language plpgsql security definer set search_path = public as $$
declare w workers; s sessions;
begin
  select wk.* into w from auth_tokens a join workers wk on wk.id = a.worker
    where a.token = p_token and a.expires_at > now() and wk.alive;
  if w.id is null then raise exception 'ПРОПУСК ПРОСРОЧЕН'; end if;
  select * into s from sessions where worker = w.id and status = 'active' order by started_at desc limit 1;
  if s.id is null then
    insert into sessions (worker) values (w.id) returning * into s;
  end if;
  return json_build_object('ok', true, 'session', s.id);
end $$;

create or replace function kgb_session_update(p_token uuid, p_metrics jsonb)
returns json language sql security definer set search_path = public as $$
  with w as (
    select id from auth_tokens a join workers w on w.id = a.worker
    where a.token = p_token and a.expires_at > now())
  update sessions s set metrics = p_metrics
  from w where s.worker = (select id from w) and s.status = 'active'
  returning json_build_object('ok', true, 'session', s.id)
$$;

-- ===== доска почёта завода =====
create or replace function kgb_leaderboard(p_kind text)
returns json language sql stable security definer set search_path = public as $$
  select case p_kind
    when 'coders' then (
      select coalesce(json_agg(row_to_json(t)), '[]'::json) from (
        select nick, rating, bytes, programs, awards, literature
        from workers where alive
        order by bytes desc, programs desc, awards desc, literature desc
        limit 100) t)
    else '[]'::json   -- доску кураторов добавит sql/gb-init.sql (ветка 'curators')
  end
$$;

grant execute on function
  kgb_register(text,text,text), kgb_login(text,text), kgb_salt(text), kgb_me(uuid),
  kgb_fap(uuid,int,int),
  kgb_submit(uuid,jsonb,int,bigint,int,int,int), kgb_leaderboard(text),
  kgb_session_start(uuid), kgb_session_update(uuid,jsonb)
to anon, authenticated;
