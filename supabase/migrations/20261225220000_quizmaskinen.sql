-- Quizmaskinen, steg 1.
-- Alla tabeller ligger i schemat "quiz", som inte är exponerat i API:t.
-- Appen når dem bara genom funktionerna i "public" längst ned:
--   admin_* / host_*  kräver spelledarkoden
--   player_*          kräver deltagarens hemliga token
--   game_*            visar bara det som får synas på TV:n

create schema if not exists quiz;
revoke all on schema quiz from public;

create table quiz.admin_secret (
  id boolean primary key default true check (id),
  key_hash text not null
);

create table quiz.quiz (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table quiz.moment (
  id uuid primary key,
  quiz_id uuid not null references quiz.quiz on delete cascade,
  position int not null,
  kind text not null default 'questions',
  title text not null,
  mode text not null default 'team' check (mode in ('team', 'individual')),
  config jsonb not null default '{}'
);
create index on quiz.moment (quiz_id);

-- config visas för deltagarna, secret (facit och länkar) bara för spelledaren.
create table quiz.question (
  id uuid primary key,
  moment_id uuid not null references quiz.moment on delete cascade,
  position int not null,
  type text not null,
  prompt text not null default '',
  config jsonb not null default '{}',
  secret jsonb not null default '{}'
);
create index on quiz.question (moment_id);

create table quiz.game (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references quiz.quiz on delete cascade,
  code text not null unique,
  phase text not null default 'lobby'
    check (phase in ('lobby', 'teams', 'open', 'closed', 'reveal', 'scores', 'finished')),
  moment_id uuid references quiz.moment on delete set null,
  question_id uuid references quiz.question on delete set null,
  rev int not null default 1,
  created_at timestamptz not null default now()
);
create index on quiz.game (quiz_id);
create index on quiz.game (moment_id);
create index on quiz.game (question_id);

create table quiz.player (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references quiz.game on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  name text not null,
  photo text,
  song jsonb,
  can_rejoin boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index on quiz.player (game_id, lower(name));

create table quiz.team (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references quiz.game on delete cascade,
  moment_id uuid not null references quiz.moment on delete cascade,
  position int not null,
  name text not null,
  color text not null
);
create index on quiz.team (game_id, moment_id);
create index on quiz.team (moment_id);

create table quiz.team_member (
  team_id uuid not null references quiz.team on delete cascade,
  player_id uuid not null references quiz.player on delete cascade,
  primary key (team_id, player_id)
);
create index on quiz.team_member (player_id);

-- Spelade frågor. player_id används av "Vems låt?".
create table quiz.game_question (
  game_id uuid not null references quiz.game on delete cascade,
  question_id uuid not null references quiz.question on delete cascade,
  player_id uuid references quiz.player on delete set null,
  revealed boolean not null default false,
  primary key (game_id, question_id)
);
create index on quiz.game_question (question_id);
create index on quiz.game_question (player_id);

-- respondent_id är ett lag i lagmoment och en deltagare i individuella moment.
create table quiz.answer (
  game_id uuid not null references quiz.game on delete cascade,
  question_id uuid not null references quiz.question on delete cascade,
  respondent_id uuid not null,
  value jsonb,
  by_player uuid references quiz.player on delete set null,
  points int,
  detail jsonb,
  updated_at timestamptz not null default now(),
  primary key (game_id, question_id, respondent_id)
);
create index on quiz.answer (question_id);
create index on quiz.answer (by_player);

-- Poängen följer personen genom hela quizet.
create table quiz.score (
  id bigint generated always as identity primary key,
  game_id uuid not null references quiz.game on delete cascade,
  player_id uuid not null references quiz.player on delete cascade,
  question_id uuid references quiz.question on delete set null,
  points int not null,
  created_at timestamptz not null default now()
);
create index on quiz.score (game_id, player_id);
create index on quiz.score (player_id);
create index on quiz.score (question_id);

alter table quiz.admin_secret enable row level security;
alter table quiz.quiz enable row level security;
alter table quiz.moment enable row level security;
alter table quiz.question enable row level security;
alter table quiz.game enable row level security;
alter table quiz.player enable row level security;
alter table quiz.team enable row level security;
alter table quiz.team_member enable row level security;
alter table quiz.game_question enable row level security;
alter table quiz.answer enable row level security;
alter table quiz.score enable row level security;

------------------------------------------------------------------ interna

create function quiz.require_admin(p_key text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not exists (
    select 1 from quiz.admin_secret
    where key_hash = encode(sha256(convert_to(coalesce(p_key, ''), 'UTF8')), 'hex')
  ) then
    raise exception 'Fel spelledarkod';
  end if;
end $$;

-- Låser spelet så att samtidiga ändringar sker i tur och ordning.
create function quiz.lock_game(p_code text) returns quiz.game
language plpgsql set search_path = '' as $$
declare g quiz.game;
begin
  select * into g from quiz.game where code = upper(trim(p_code)) for update;
  if g.id is null then raise exception 'Spelet finns inte'; end if;
  return g;
end $$;

-- Räknar upp versionen och ber alla skärmar hämta nytt. Meddelandet har inget innehåll.
create function quiz.bump(p_game uuid) returns void
language plpgsql set search_path = '' as $$
declare v_code text; v_rev int;
begin
  update quiz.game set rev = rev + 1 where id = p_game returning code, rev into v_code, v_rev;
  begin
    perform realtime.send(jsonb_build_object('rev', v_rev), 'changed', 'game:' || v_code, false);
  exception when others then null; -- skärmarna frågar ändå med jämna mellanrum
  end;
end $$;

create function quiz.respondent_of(p_game quiz.game, p_player uuid) returns uuid
language sql stable set search_path = '' as $$
  select case when (select mode from quiz.moment where id = p_game.moment_id) = 'individual'
    then p_player
    else (select t.id from quiz.team t join quiz.team_member m on m.team_id = t.id
          where t.game_id = p_game.id and t.moment_id = p_game.moment_id and m.player_id = p_player)
  end
$$;

-- Allt som får synas för alla. Facit och svar kommer med först i fasen "reveal".
create function quiz.public_state(g quiz.game) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'code', g.code,
    'rev', g.rev,
    'phase', g.phase,
    'title', (select title from quiz.quiz where id = g.quiz_id),
    'players', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'hasPhoto', p.photo is not null, 'hasSong', p.song is not null,
        'score', (select coalesce(sum(s.points), 0) from quiz.score s where s.player_id = p.id)
      ) order by p.created_at)
      from quiz.player p where p.game_id = g.id), '[]'),
    'moment', (
      select jsonb_build_object('id', m.id, 'title', m.title, 'mode', m.mode, 'kind', m.kind,
        'questionCount', (select count(*) from quiz.question q where q.moment_id = m.id))
      from quiz.moment m where m.id = g.moment_id),
    'teams', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color,
        'playerIds', coalesce((select jsonb_agg(p.id order by p.created_at)
          from quiz.team_member tm join quiz.player p on p.id = tm.player_id where tm.team_id = t.id), '[]')
      ) order by t.position)
      from quiz.team t where t.game_id = g.id and t.moment_id = g.moment_id), '[]'),
    'question', case when g.phase in ('open', 'closed', 'reveal') then (
      select jsonb_build_object('id', q.id, 'type', q.type, 'prompt', q.prompt, 'config', q.config,
        'number', (select count(*) from quiz.question q2
                   where q2.moment_id = q.moment_id and q2.position <= q.position),
        'answered', coalesce((select jsonb_agg(a.respondent_id) from quiz.answer a
          where a.game_id = g.id and a.question_id = q.id and a.value is not null), '[]'))
      from quiz.question q where q.id = g.question_id) end,
    'reveal', case when g.phase = 'reveal' then (
      select jsonb_build_object(
        'answer', coalesce(q.secret -> 'answer', '{}') || jsonb_strip_nulls(jsonb_build_object('playerId',
          (select gq.player_id from quiz.game_question gq where gq.game_id = g.id and gq.question_id = q.id))),
        'results', coalesce((select jsonb_agg(jsonb_build_object('id', a.respondent_id, 'value', a.value,
            'points', coalesce(a.points, 0), 'detail', a.detail))
          from quiz.answer a where a.game_id = g.id and a.question_id = q.id), '[]'))
      from quiz.question q where q.id = g.question_id) end
  )
$$;

create function quiz.clean_song(p_song jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when trim(coalesce(p_song ->> 'title', '')) = '' then null
    else jsonb_build_object('artist', left(trim(coalesce(p_song ->> 'artist', '')), 100),
                            'title', left(trim(p_song ->> 'title'), 100)) end
$$;

-- Den som kommer sent hamnar i det minsta laget.
create function quiz.place_in_team(p_game quiz.game, p_player uuid) returns void
language sql set search_path = '' as $$
  insert into quiz.team_member (team_id, player_id)
  select t.id, p_player from quiz.team t
  where t.game_id = p_game.id and t.moment_id = p_game.moment_id
  order by (select count(*) from quiz.team_member m where m.team_id = t.id), t.position
  limit 1
$$;

------------------------------------------------------------------ TV och alla

create function public.game_state(p_code text, p_rev int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g quiz.game;
begin
  select * into g from quiz.game where code = upper(trim(p_code));
  if g.id is null then raise exception 'Spelet finns inte'; end if;
  if g.rev = p_rev then return jsonb_build_object('unchanged', true); end if;
  return quiz.public_state(g);
end $$;

create function public.game_photo(p_code text, p_player uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.photo from quiz.player p join quiz.game g on g.id = p.game_id
  where g.code = upper(trim(p_code)) and p.id = p_player
$$;

------------------------------------------------------------------ deltagare

create function public.player_join(p_code text, p_name text, p_photo text default null, p_song jsonb default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare g quiz.game; v_name text := left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 24); p quiz.player;
begin
  g := quiz.lock_game(p_code);
  if v_name = '' then raise exception 'Skriv ditt namn'; end if;
  if p_photo is not null and (length(p_photo) > 400000 or p_photo !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$') then
    raise exception 'Bilden kunde inte användas, ta en ny';
  end if;
  select * into p from quiz.player where game_id = g.id and lower(name) = lower(v_name);
  if p.id is not null then
    if not p.can_rejoin then
      raise exception 'Namnet är upptaget. Är det du? Be spelledaren trycka på "Byt mobil" vid ditt namn.';
    end if;
    update quiz.player set token = gen_random_uuid(), can_rejoin = false,
      photo = coalesce(p_photo, photo), song = coalesce(quiz.clean_song(p_song), song)
    where id = p.id returning * into p;
  else
    if (select count(*) from quiz.player where game_id = g.id) >= 40 then raise exception 'Spelet är fullt'; end if;
    insert into quiz.player (game_id, name, photo, song)
    values (g.id, v_name, p_photo, quiz.clean_song(p_song)) returning * into p;
    perform quiz.place_in_team(g, p.id);
  end if;
  perform quiz.bump(g.id);
  return p.token;
end $$;

create function public.player_state(p_token uuid, p_rev int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g quiz.game; p quiz.player; v_resp uuid;
begin
  select * into p from quiz.player where token = p_token;
  if p.id is null then return jsonb_build_object('gone', true); end if;
  select * into g from quiz.game where id = p.game_id;
  if g.rev = p_rev then return jsonb_build_object('unchanged', true); end if;
  v_resp := quiz.respondent_of(g, p.id);
  return quiz.public_state(g) || jsonb_build_object(
    'me', jsonb_build_object('id', p.id, 'name', p.name, 'song', p.song, 'respondentId', v_resp),
    'myAnswer', case when g.phase in ('open', 'closed', 'reveal') then (
      select jsonb_build_object('value', a.value,
        'by', (select b.name from quiz.player b where b.id = a.by_player))
      from quiz.answer a
      where a.game_id = g.id and a.question_id = g.question_id and a.respondent_id = v_resp and a.value is not null) end);
end $$;

create function public.player_answer(p_token uuid, p_question uuid, p_value jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game; p quiz.player; v_resp uuid;
begin
  select * into p from quiz.player where token = p_token;
  if p.id is null then raise exception 'Du är inte med i spelet längre'; end if;
  select * into g from quiz.game where id = p.game_id for update;
  if g.phase <> 'open' or g.question_id is distinct from p_question then
    raise exception 'Frågan är stängd';
  end if;
  if p_value is null or jsonb_typeof(p_value) <> 'object' or length(p_value::text) > 2000 then
    raise exception 'Svaret är för långt';
  end if;
  if (select config ->> 'mode' from quiz.question where id = p_question) = 'oral' then
    raise exception 'Svara muntligt på den här frågan';
  end if;
  v_resp := quiz.respondent_of(g, p.id);
  if v_resp is null then raise exception 'Du är inte med i något lag'; end if;
  insert into quiz.answer (game_id, question_id, respondent_id, value, by_player)
  values (g.id, p_question, v_resp, p_value, p.id)
  on conflict (game_id, question_id, respondent_id)
  do update set value = excluded.value, by_player = excluded.by_player, updated_at = now();
  perform quiz.bump(g.id);
end $$;

create function public.player_set_song(p_token uuid, p_song jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_game uuid;
begin
  update quiz.player set song = quiz.clean_song(p_song) where token = p_token returning game_id into v_game;
  if v_game is null then raise exception 'Du är inte med i spelet längre'; end if;
  perform quiz.bump(v_game);
end $$;

------------------------------------------------------------------ skapa quiz

create function public.admin_check(p_key text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  perform quiz.require_admin(p_key);
  return true;
end $$;

create function public.admin_list(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform quiz.require_admin(p_key);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title,
      'questionCount', (select count(*) from quiz.question x join quiz.moment m on m.id = x.moment_id where m.quiz_id = q.id),
      'games', coalesce((select jsonb_agg(jsonb_build_object('code', g.code, 'phase', g.phase, 'createdAt', g.created_at,
          'playerCount', (select count(*) from quiz.player p where p.game_id = g.id)) order by g.created_at desc)
        from quiz.game g where g.quiz_id = q.id), '[]')
    ) order by q.created_at desc)
    from quiz.quiz q), '[]');
end $$;

create function public.admin_quiz_get(p_key text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform quiz.require_admin(p_key);
  select jsonb_build_object('id', z.id, 'title', z.title, 'moments', coalesce((
    select jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'title', m.title, 'mode', m.mode, 'config', m.config,
      'questions', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'type', q.type, 'prompt', q.prompt,
          'config', q.config, 'secret', q.secret) order by q.position)
        from quiz.question q where q.moment_id = m.id), '[]')) order by m.position)
    from quiz.moment m where m.quiz_id = z.id), '[]'))
  into v from quiz.quiz z where z.id = p_id;
  if v is null then raise exception 'Quizet finns inte'; end if;
  return v;
end $$;

create function public.admin_quiz_save(p_key text, p_quiz jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid := (p_quiz ->> 'id')::uuid; g record;
begin
  perform quiz.require_admin(p_key);
  insert into quiz.quiz (id, title) values (v_id, coalesce(nullif(trim(p_quiz ->> 'title'), ''), 'Namnlöst quiz'))
  on conflict (id) do update set title = excluded.title, updated_at = now();

  delete from quiz.moment where quiz_id = v_id
    and id not in (select (m ->> 'id')::uuid from jsonb_array_elements(p_quiz -> 'moments') m);
  insert into quiz.moment (id, quiz_id, position, kind, title, mode, config)
  select (m ->> 'id')::uuid, v_id, n, coalesce(m ->> 'kind', 'questions'), coalesce(m ->> 'title', ''),
    coalesce(m ->> 'mode', 'team'), coalesce(m -> 'config', '{}')
  from jsonb_array_elements(p_quiz -> 'moments') with ordinality x(m, n)
  on conflict (id) do update set position = excluded.position, title = excluded.title,
    mode = excluded.mode, config = excluded.config;

  delete from quiz.question q using quiz.moment m where q.moment_id = m.id and m.quiz_id = v_id
    and q.id not in (select (k ->> 'id')::uuid from jsonb_array_elements(p_quiz -> 'moments') mm,
                     jsonb_array_elements(mm -> 'questions') k);
  insert into quiz.question (id, moment_id, position, type, prompt, config, secret)
  select (k ->> 'id')::uuid, (m ->> 'id')::uuid, n, k ->> 'type', coalesce(k ->> 'prompt', ''),
    coalesce(k -> 'config', '{}'), coalesce(k -> 'secret', '{}')
  from jsonb_array_elements(p_quiz -> 'moments') m, jsonb_array_elements(m -> 'questions') with ordinality x(k, n)
  on conflict (id) do update set moment_id = excluded.moment_id, position = excluded.position, type = excluded.type,
    prompt = excluded.prompt, config = excluded.config, secret = excluded.secret;

  -- En borttagen fråga eller ett borttaget moment får inte lämna spelet i ett tomt läge.
  update quiz.game set phase = 'lobby', question_id = null
    where quiz_id = v_id and ((phase in ('open', 'closed', 'reveal') and question_id is null)
      or (phase = 'teams' and moment_id is null));
  for g in select id from quiz.game where quiz_id = v_id loop perform quiz.bump(g.id); end loop;
end $$;

create function public.admin_quiz_delete(p_key text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform quiz.require_admin(p_key);
  delete from quiz.quiz where id = p_id;
end $$;

create function public.admin_game_create(p_key text, p_quiz uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ';
begin
  perform quiz.require_admin(p_key);
  loop
    select string_agg(substr(v_chars, 1 + get_byte(b, i) % 24, 1), '') into v_code
    from (select uuid_send(gen_random_uuid()) b) r, generate_series(0, 5) i;
    exit when not exists (select 1 from quiz.game where code = v_code);
  end loop;
  insert into quiz.game (quiz_id, code) values (p_quiz, v_code);
  return v_code;
end $$;

create function public.admin_game_delete(p_key text, p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform quiz.require_admin(p_key);
  delete from quiz.game where code = p_code;
end $$;

------------------------------------------------------------------ styra spelet

create function public.host_state(p_key text, p_code text, p_rev int default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare g quiz.game;
begin
  perform quiz.require_admin(p_key);
  select * into g from quiz.game where code = upper(trim(p_code));
  if g.id is null then raise exception 'Spelet finns inte'; end if;
  if g.rev = p_rev then return jsonb_build_object('unchanged', true); end if;
  return quiz.public_state(g) || jsonb_build_object(
    'quizId', g.quiz_id,
    'quizUpdated', (select updated_at from quiz.quiz where id = g.quiz_id),
    'questionId', g.question_id,
    'songs', coalesce((select jsonb_object_agg(id, song) from quiz.player where game_id = g.id and song is not null), '{}'),
    'canRejoin', coalesce((select jsonb_agg(id) from quiz.player where game_id = g.id and can_rejoin), '[]'),
    'played', coalesce((select jsonb_agg(jsonb_build_object('questionId', question_id, 'playerId', player_id, 'revealed', revealed))
      from quiz.game_question where game_id = g.id), '[]'),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('id', a.respondent_id, 'value', a.value, 'points', a.points,
        'detail', a.detail, 'by', (select b.name from quiz.player b where b.id = a.by_player)))
      from quiz.answer a where a.game_id = g.id and a.question_id = g.question_id), '[]'));
end $$;

create function public.host_phase(p_key text, p_code text, p_phase text,
  p_moment uuid default null, p_question uuid default null, p_player uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game; v_q quiz.question;
begin
  perform quiz.require_admin(p_key);
  g := quiz.lock_game(p_code);
  if p_phase = 'reveal' then raise exception 'Facit visas genom att frågan rättas'; end if;
  if p_question is not null then
    select q.* into v_q from quiz.question q join quiz.moment m on m.id = q.moment_id
      where q.id = p_question and m.quiz_id = g.quiz_id;
    if v_q.id is null then raise exception 'Frågan finns inte'; end if;
    p_moment := v_q.moment_id;
  end if;
  if p_phase = 'open' then
    if v_q.id is null then raise exception 'Ingen fråga vald'; end if;
    if v_q.type = 'whose' and not exists (
      select 1 from quiz.player where id = p_player and game_id = g.id and song is not null) then
      raise exception 'Välj vems låt som ska spelas';
    end if;
    insert into quiz.game_question (game_id, question_id, player_id) values (g.id, v_q.id, p_player)
      on conflict (game_id, question_id) do update set player_id = excluded.player_id, revealed = false;
    -- Öppnas en rättad fråga igen räknas dess poäng om från början.
    delete from quiz.score where game_id = g.id and question_id = v_q.id;
    update quiz.answer set points = null, detail = null where game_id = g.id and question_id = v_q.id;
  end if;
  update quiz.game set phase = p_phase, moment_id = coalesce(p_moment, moment_id),
    question_id = coalesce(p_question, question_id) where id = g.id;
  perform quiz.bump(g.id);
end $$;

create function public.host_teams(p_key text, p_code text, p_moment uuid, p_count int, p_random boolean default true)
returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game;
begin
  perform quiz.require_admin(p_key);
  g := quiz.lock_game(p_code);
  if p_count not between 2 and 6 then raise exception 'Antalet lag ska vara 2 till 6'; end if;
  if not exists (select 1 from quiz.moment where id = p_moment and quiz_id = g.quiz_id and mode = 'team') then
    raise exception 'Momentet är inget lagmoment';
  end if;
  delete from quiz.team where game_id = g.id and moment_id = p_moment;
  insert into quiz.team (game_id, moment_id, position, name, color)
  select g.id, p_moment, i, (array['Lag Gul', 'Lag Blå', 'Lag Röd', 'Lag Grön', 'Lag Lila', 'Lag Orange'])[i],
    (array['gul', 'bla', 'rod', 'gron', 'lila', 'orange'])[i]
  from generate_series(1, p_count) i;
  if p_random then
    insert into quiz.team_member (team_id, player_id)
    select t.id, p.id
    from (select id, row_number() over (order by random()) n from quiz.player where game_id = g.id) p
    join quiz.team t on t.game_id = g.id and t.moment_id = p_moment and t.position = 1 + (p.n - 1) % p_count;
  end if;
  update quiz.game set phase = 'teams', moment_id = p_moment, question_id = null where id = g.id;
  perform quiz.bump(g.id);
end $$;

create function public.host_team_move(p_key text, p_code text, p_player uuid, p_team uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game; v_moment uuid;
begin
  perform quiz.require_admin(p_key);
  g := quiz.lock_game(p_code);
  select moment_id into v_moment from quiz.team where id = p_team and game_id = g.id;
  if v_moment is null or not exists (select 1 from quiz.player where id = p_player and game_id = g.id) then
    raise exception 'Laget eller deltagaren finns inte';
  end if;
  delete from quiz.team_member m using quiz.team t
    where m.team_id = t.id and m.player_id = p_player and t.game_id = g.id and t.moment_id = v_moment;
  insert into quiz.team_member (team_id, player_id) values (p_team, p_player);
  perform quiz.bump(g.id);
end $$;

-- p_results: [{ "id": respondent, "points": 1, "detail": {...} }]. Kan köras igen för att ändra en rättning.
create function public.host_grade(p_key text, p_code text, p_question uuid, p_results jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game;
begin
  perform quiz.require_admin(p_key);
  g := quiz.lock_game(p_code);
  if g.question_id is distinct from p_question or g.phase not in ('open', 'closed', 'reveal') then
    raise exception 'Frågan är inte aktiv längre';
  end if;
  insert into quiz.answer (game_id, question_id, respondent_id, points, detail)
  select g.id, p_question, r.id, r.points, r.detail
  from jsonb_to_recordset(p_results) r(id uuid, points int, detail jsonb)
  on conflict (game_id, question_id, respondent_id)
  do update set points = excluded.points, detail = excluded.detail;

  delete from quiz.score where game_id = g.id and question_id = p_question;
  insert into quiz.score (game_id, player_id, question_id, points)
  select g.id, p.id, p_question, r.points
  from jsonb_to_recordset(p_results) r(id uuid, points int)
  join quiz.player p on p.game_id = g.id
    and (p.id = r.id or p.id in (select m.player_id from quiz.team_member m where m.team_id = r.id))
  where r.points <> 0;

  update quiz.game_question set revealed = true where game_id = g.id and question_id = p_question;
  update quiz.game set phase = 'reveal' where id = g.id;
  perform quiz.bump(g.id);
end $$;

create function public.host_adjust(p_key text, p_code text, p_player uuid, p_points int) returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game;
begin
  perform quiz.require_admin(p_key);
  g := quiz.lock_game(p_code);
  insert into quiz.score (game_id, player_id, points)
  select g.id, id, p_points from quiz.player where id = p_player and game_id = g.id;
  perform quiz.bump(g.id);
end $$;

create function public.host_player(p_key text, p_code text, p_player uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game;
begin
  perform quiz.require_admin(p_key);
  g := quiz.lock_game(p_code);
  if p_action = 'remove' then
    delete from quiz.player where id = p_player and game_id = g.id;
  elsif p_action = 'rejoin' then
    update quiz.player set can_rejoin = not can_rejoin where id = p_player and game_id = g.id;
  else
    raise exception 'Okänd åtgärd';
  end if;
  perform quiz.bump(g.id);
end $$;

revoke all on all functions in schema quiz from public;

grant execute on function
  public.game_state, public.game_photo,
  public.player_join, public.player_state, public.player_answer, public.player_set_song,
  public.admin_check, public.admin_list, public.admin_quiz_get, public.admin_quiz_save, public.admin_quiz_delete,
  public.admin_game_create, public.admin_game_delete,
  public.host_state, public.host_phase, public.host_teams, public.host_team_move, public.host_grade,
  public.host_adjust, public.host_player
to anon, authenticated;
