-- Deltagarna väljer sig själva i en lista i stället för att ange en kod, och deltävlingar är individuella om inget annat väljs.

alter table quiz.moment alter column mode set default 'individual';

-- Ny token gör att den förra mobilen kopplas bort. Namn, bild, svar och poäng hör till personen och följer med.
create function public.player_pick(p_code text, p_player uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g quiz.game; v_token uuid;
begin
  g := quiz.lock_game(p_code);
  update quiz.player set token = gen_random_uuid()
    where game_id = g.id and id = p_player returning token into v_token;
  if v_token is null then raise exception 'Deltagaren finns inte längre. Välj en annan eller gå med som ny.'; end if;
  perform quiz.bump(g.id);
  return v_token;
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
    raise exception 'Namnet är upptaget. Är det du? Tryck på "Jag är redan med" och välj dig själv.';
  end if;
  if (select count(*) from quiz.player where game_id = g.id) >= 40 then raise exception 'Spelet är fullt'; end if;
  insert into quiz.player (game_id, name, photo, song, code)
  values (g.id, v_name, p_photo, quiz.clean_song(p_song), quiz.new_player_code(g.id)) returning * into p;
  perform quiz.place_in_team(g, p.id);
  perform quiz.bump(g.id);
  return p.token;
end $$;

grant execute on function public.player_pick to anon, authenticated;
