-- Deltävlingar, deltagarkoder och poängjustering för lag.
-- Tabellen quiz.moment är det som i appen heter deltävling.

-- Koden låter en deltagare komma tillbaka från en annan mobil. Bara spelledaren ser den.
create function quiz.new_player_code(p_game uuid) returns text
language plpgsql volatile set search_path = '' as $$
declare v text;
begin
  loop
    v := (1000 + floor(random() * 9000))::int::text;
    exit when not exists (select 1 from quiz.player where game_id = p_game and code = v);
  end loop;
  return v;
end $$;

alter table quiz.player add column code text;
do $$
declare p record;
begin
  for p in select id, game_id from quiz.player loop
    update quiz.player set code = quiz.new_player_code(p.game_id) where id = p.id;
  end loop;
end $$;
alter table quiz.player alter column code set not null, drop column can_rejoin;
create unique index on quiz.player (game_id, code);

create or replace function quiz.public_state(g quiz.game) returns jsonb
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
        'number', (select count(*) from quiz.moment o where o.quiz_id = m.quiz_id and o.position <= m.position
                   and (o.id = m.id or exists (select 1 from quiz.question q where q.moment_id = o.id))),
        'count', (select count(*) from quiz.moment o where o.quiz_id = m.quiz_id
                  and (o.id = m.id or exists (select 1 from quiz.question q where q.moment_id = o.id))),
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
          where a.game_id = g.id and a.question_id = q.id and a.value is not null), '[]'),
        'buzz', case when q.type = 'blur' then (
          select jsonb_build_object('elapsed', quiz.buzz_elapsed(gq), 'running', gq.running_since is not null,
            'by', gq.buzz_by, 'playerId', gq.buzz_player, 'locked', gq.locked)
          from quiz.game_question gq where gq.game_id = g.id and gq.question_id = q.id) end)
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

create or replace function public.host_state(p_key text, p_code text, p_rev int default null) returns jsonb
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
    'playerCodes', coalesce((select jsonb_object_agg(id, code) from quiz.player where game_id = g.id), '{}'),
    'canRejoin', '[]'::jsonb, -- läses bara av spelledarsidor som öppnades före deltagarkoderna
    'played', coalesce((select jsonb_agg(jsonb_build_object('questionId', question_id, 'playerId', player_id, 'revealed', revealed))
      from quiz.game_question where game_id = g.id), '[]'),
    'answers', coalesce((select jsonb_agg(jsonb_build_object('id', a.respondent_id, 'value', a.value, 'points', a.points,
        'detail', a.detail, 'by', (select b.name from quiz.player b where b.id = a.by_player)))
      from quiz.answer a where a.game_id = g.id and a.question_id = g.question_id), '[]'));
end $$;

create or replace function public.player_join(p_code text, p_name text, p_photo text default null, p_song jsonb default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare g quiz.game; v_name text := left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 24); p quiz.player;
begin
  g := quiz.lock_game(p_code);
  if v_name = '' then raise exception 'Skriv ditt namn'; end if;
  if p_photo is not null and (length(p_photo) > 400000 or p_photo !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$') then
    raise exception 'Bilden kunde inte användas, ta en ny';
  end if;
  if exists (select 1 from quiz.player where game_id = g.id and lower(name) = lower(v_name)) then
    raise exception 'Namnet är upptaget. Är det du? Gå in med din deltagarkod, den får du av spelledaren.';
  end if;
  if (select count(*) from quiz.player where game_id = g.id) >= 40 then raise exception 'Spelet är fullt'; end if;
  insert into quiz.player (game_id, name, photo, song, code)
  values (g.id, v_name, p_photo, quiz.clean_song(p_song), quiz.new_player_code(g.id)) returning * into p;
  perform quiz.place_in_team(g, p.id);
  perform quiz.bump(g.id);
  return p.token;
end $$;

-- Ny token gör att den gamla mobilen kopplas bort. Namn, lag, svar och poäng hör till personen och följer med.
create function public.player_rejoin(p_code text, p_player_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g quiz.game; v_token uuid;
begin
  g := quiz.lock_game(p_code);
  update quiz.player set token = gen_random_uuid()
    where game_id = g.id and code = trim(p_player_code) returning token into v_token;
  if v_token is null then raise exception 'Koden stämmer inte. Be spelledaren läsa upp den igen.'; end if;
  perform quiz.bump(g.id);
  return v_token;
end $$;

create or replace function public.host_teams(p_key text, p_code text, p_moment uuid, p_count int, p_random boolean default true)
returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game; v_count int; v_draw uuid[]; v_best uuid[]; v_repeats int; v_fewest int;
begin
  perform quiz.require_admin(p_key);
  g := quiz.lock_game(p_code);
  if p_count not between 2 and 6 then raise exception 'Antalet lag ska vara 2 till 6'; end if;
  if not exists (select 1 from quiz.moment where id = p_moment and quiz_id = g.quiz_id and mode = 'team') then
    raise exception 'Deltävlingen är individuell och har inga lag';
  end if;
  -- Aldrig fler lag än deltagare.
  v_count := greatest(2, least(p_count, (select count(*) from quiz.player where game_id = g.id)));
  if p_random then
    -- Av 30 slumpade indelningar vinner den där minst antal par redan har varit lagkamrater i spelet.
    for i in 1..30 loop
      select array_agg(id order by random()) into v_draw from quiz.player where game_id = g.id;
      select count(*) into v_repeats
      from quiz.team t
      join quiz.team_member a on a.team_id = t.id
      join quiz.team_member b on b.team_id = t.id and b.player_id > a.player_id
      where t.game_id = g.id
        and array_position(v_draw, a.player_id) % v_count = array_position(v_draw, b.player_id) % v_count;
      if v_fewest is null or v_repeats < v_fewest then
        v_fewest := v_repeats;
        v_best := v_draw;
      end if;
    end loop;
  end if;
  delete from quiz.team where game_id = g.id and moment_id = p_moment;
  insert into quiz.team (game_id, moment_id, position, name, color)
  select g.id, p_moment, i, (array['Lag Gul', 'Lag Blå', 'Lag Röd', 'Lag Grön', 'Lag Lila', 'Lag Orange'])[i],
    (array['gul', 'bla', 'rod', 'gron', 'lila', 'orange'])[i]
  from generate_series(1, v_count) i;
  if p_random then
    insert into quiz.team_member (team_id, player_id)
    select t.id, p.id
    from unnest(v_best) with ordinality p(id, n)
    join quiz.team t on t.game_id = g.id and t.moment_id = p_moment and t.position = 1 + p.n % v_count;
  end if;
  update quiz.game set phase = 'teams', moment_id = p_moment, question_id = null where id = g.id;
  perform quiz.bump(g.id);
end $$;

create or replace function public.host_player(p_key text, p_code text, p_player uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game;
begin
  perform quiz.require_admin(p_key);
  g := quiz.lock_game(p_code);
  if p_action = 'remove' then
    delete from quiz.player where id = p_player and game_id = g.id;
  else
    raise exception 'Okänd åtgärd';
  end if;
  perform quiz.bump(g.id);
end $$;

-- Ändrar poängen för alla i ett lag. host_adjust gör samma sak för en person.
create function public.host_adjust_team(p_key text, p_code text, p_team uuid, p_points int) returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game;
begin
  perform quiz.require_admin(p_key);
  g := quiz.lock_game(p_code);
  insert into quiz.score (game_id, player_id, points)
  select g.id, m.player_id, p_points from quiz.team_member m join quiz.team t on t.id = m.team_id
  where t.id = p_team and t.game_id = g.id;
  perform quiz.bump(g.id);
end $$;

revoke all on function quiz.new_player_code(uuid) from public;
grant execute on function public.player_rejoin, public.host_adjust_team to anon, authenticated;
