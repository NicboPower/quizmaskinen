-- Nyhetsmomentet: suddig bild med buzzer, och bilder till frågor.

-- Bilder till frågor. config.imageId pekar hit. TV:n får bara bilden medan frågan spelas.
create table quiz.image (
  id uuid primary key default gen_random_uuid(),
  data text not null,
  created_at timestamptz not null default now()
);
alter table quiz.image enable row level security;

-- Bildens klocka. Den går när running_since är satt och står still efter en buzz.
-- buzz_by är laget (eller deltagaren i individuella moment), buzz_player den som tryckte.
-- locked: { respondent: klockans millisekund då spärren släpper }. Spärren står alltså också still vid en buzz.
alter table quiz.game_question
  add column elapsed_ms int not null default 0,
  add column running_since timestamptz,
  add column buzz_by uuid,
  add column buzz_player uuid references quiz.player on delete set null,
  add column locked jsonb not null default '{}';
create index on quiz.game_question (buzz_player);

create function quiz.buzz_elapsed(gq quiz.game_question) returns int
language sql stable set search_path = '' as $$
  select gq.elapsed_ms
    + coalesce((extract(epoch from clock_timestamp() - gq.running_since) * 1000)::int, 0)
$$;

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

create or replace function public.player_answer(p_token uuid, p_question uuid, p_value jsonb) returns void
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
  if (select type from quiz.question where id = p_question) = 'blur' then
    raise exception 'Buzza och svara muntligt på den här frågan';
  end if;
  v_resp := quiz.respondent_of(g, p.id);
  if v_resp is null then raise exception 'Du är inte med i något lag'; end if;
  insert into quiz.answer (game_id, question_id, respondent_id, value, by_player)
  values (g.id, p_question, v_resp, p_value, p.id)
  on conflict (game_id, question_id, respondent_id)
  do update set value = excluded.value, by_player = excluded.by_player, updated_at = now();
  perform quiz.bump(g.id);
end $$;

create or replace function public.host_phase(p_key text, p_code text, p_phase text,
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
    -- Klockan startar strax efter att frågan visas, så att bilden hinner laddas.
    update quiz.game_question set elapsed_ms = 0, buzz_by = null, buzz_player = null, locked = '{}',
      running_since = case when v_q.type = 'blur' then now() + interval '1.5 seconds' end
    where game_id = g.id and question_id = v_q.id;
    -- Öppnas en rättad fråga igen räknas dess poäng om från början.
    delete from quiz.score where game_id = g.id and question_id = v_q.id;
    update quiz.answer set points = null, detail = null where game_id = g.id and question_id = v_q.id;
  end if;
  update quiz.game set phase = p_phase, moment_id = coalesce(p_moment, moment_id),
    question_id = coalesce(p_question, question_id) where id = g.id;
  perform quiz.bump(g.id);
end $$;

create function public.player_buzz(p_token uuid, p_question uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game; p quiz.player; gq quiz.game_question; v_resp uuid; v_elapsed int;
begin
  select * into p from quiz.player where token = p_token;
  if p.id is null then raise exception 'Du är inte med i spelet längre'; end if;
  -- Låset avgör vem som var först när två trycker samtidigt.
  select * into g from quiz.game where id = p.game_id for update;
  if g.phase <> 'open' or g.question_id is distinct from p_question then
    raise exception 'Frågan är stängd';
  end if;
  select * into gq from quiz.game_question where game_id = g.id and question_id = p_question;
  if gq.running_since is null then return; end if; -- någon annan hann före
  v_resp := quiz.respondent_of(g, p.id);
  if v_resp is null then raise exception 'Du är inte med i något lag'; end if;
  v_elapsed := greatest(0, quiz.buzz_elapsed(gq));
  if v_elapsed < coalesce((gq.locked ->> v_resp::text)::int, 0) then return; end if;
  update quiz.game_question set elapsed_ms = v_elapsed, running_since = null, buzz_by = v_resp, buzz_player = p.id
    where game_id = g.id and question_id = p_question;
  perform quiz.bump(g.id);
end $$;

-- Fel svar eller ångrad buzz: bilden fortsätter. Rätt svar går via host_grade.
create function public.host_buzz_resume(p_key text, p_code text, p_question uuid, p_lock boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare g quiz.game; gq quiz.game_question; v_seconds numeric;
begin
  perform quiz.require_admin(p_key);
  g := quiz.lock_game(p_code);
  if g.phase <> 'open' or g.question_id is distinct from p_question then
    raise exception 'Frågan är inte aktiv längre';
  end if;
  select * into gq from quiz.game_question where game_id = g.id and question_id = p_question;
  if gq.buzz_by is null then return; end if;
  select coalesce((config ->> 'lockSeconds')::numeric, 5) into v_seconds from quiz.question where id = p_question;
  update quiz.game_question set running_since = now(), buzz_by = null, buzz_player = null,
    locked = case when p_lock
      then gq.locked || jsonb_build_object(gq.buzz_by::text, gq.elapsed_ms + (v_seconds * 1000)::int)
      else gq.locked end
    where game_id = g.id and question_id = p_question;
  perform quiz.bump(g.id);
end $$;

create function public.game_image(p_code text, p_image uuid) returns text
language sql stable security definer set search_path = '' as $$
  select i.data from quiz.game g
  join quiz.question q on q.id = g.question_id and q.config ->> 'imageId' = p_image::text
  join quiz.image i on i.id = p_image
  where g.code = upper(trim(p_code)) and g.phase in ('open', 'closed', 'reveal')
$$;

create function public.admin_image_get(p_key text, p_image uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  perform quiz.require_admin(p_key);
  return (select data from quiz.image where id = p_image);
end $$;

create function public.admin_image_save(p_key text, p_data text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform quiz.require_admin(p_key);
  if length(p_data) > 1200000 or p_data !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' then
    raise exception 'Bilden kunde inte användas, välj en annan';
  end if;
  -- Städar bilder som ingen fråga använder. Dygnet ger redigeraren tid att spara frågan.
  delete from quiz.image i where i.created_at < now() - interval '1 day'
    and not exists (select 1 from quiz.question q where q.config ->> 'imageId' = i.id::text);
  insert into quiz.image (data) values (p_data) returning id into v_id;
  return v_id;
end $$;

revoke all on function quiz.buzz_elapsed(quiz.game_question) from public;
grant execute on function
  public.player_buzz, public.host_buzz_resume, public.game_image, public.admin_image_get, public.admin_image_save
to anon, authenticated;
