-- Air time: wheels up to wheels down.
--
-- The journey log wants two different durations for one flight. The timer
-- already gives the first -- start_at to end_at, which is close to what the
-- CARs call flight time, from moving under the aeroplane's own power to coming
-- to rest. The second is AIR TIME, from leaving the surface to touching it at
-- the next landing, and it is what counts toward time in service. The timer
-- cannot know it, so the pilot taps Wheels up and Wheels down on the running
-- flight screen.
--
-- A flight is a LIST of airborne stretches rather than two timestamps, because
-- this is a float plane: land on a lake, drift for lunch, take off again, all
-- on one timer. Air time is the sum of the stretches, and the count of them is
-- the number of landings.
--
-- Air time is a logbook figure only. Nothing here touches billed_hours,
-- est_tach_hours or the ledger, so a forgotten tap costs nobody anything --
-- the flight is billed from the timer exactly as before, and air time is
-- simply blank.

create table public.flight_airborne (
  id        uuid primary key default gen_random_uuid(),
  flight_id uuid not null references public.flight(id) on delete cascade,

  -- Wheels up defaults to the database's clock, like flight.start_at, so the
  -- moment comes from one clock however many phones are tapping.
  up_at     timestamptz not null default now(),

  -- Null while airborne.
  down_at   timestamptz,

  created_at timestamptz not null default now(),

  constraint flight_airborne_down_after_up
    check (down_at is null or down_at > up_at)
);

create index flight_airborne_flight_idx on public.flight_airborne (flight_id, up_at);

-- At most one stretch in the air per flight. A double tap on Wheels up then
-- hits this and the action treats it as success, the same way a double Start
-- hits flight_one_open_per_aircraft.
create unique index flight_airborne_one_open
  on public.flight_airborne (flight_id)
  where down_at is null;

-- Stretches of one flight cannot overlap: the aeroplane is either in the air or
-- it is not. btree_gist is already installed by the bookings migration.
alter table public.flight_airborne
  add constraint flight_airborne_no_overlap
  exclude using gist (
    flight_id with =,
    tstzrange(up_at, coalesce(down_at, 'infinity'::timestamptz), '[)') with &&
  );

comment on table public.flight_airborne is
  'Wheels up to wheels down, tapped by the pilot. Air time for the journey log; '
  'never billed.';

-- ---------------------------------------------------------------------------
-- Stopping the timer lands the aeroplane
-- ---------------------------------------------------------------------------
--
-- Nobody stops the timer in the air, so a stretch still open at Stop is a
-- missed Wheels down tap. Closing it at the stop time puts a plausible number
-- on the Confirm screen for the pilot to correct, instead of a flight that
-- cannot be saved. Done here rather than in the Stop action so that the iOS
-- Shortcut's timer_stop gets the same behaviour without knowing about it.

create function public.flight_close_airborne()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.flight_airborne a
     set down_at = greatest(new.end_at, a.up_at + interval '1 second')
   where a.flight_id = new.id
     and a.down_at is null;
  return new;
end;
$$;

create trigger flight_close_airborne
  after update of end_at on public.flight
  for each row
  when (old.end_at is null and new.end_at is not null)
  execute function public.flight_close_airborne();

-- ---------------------------------------------------------------------------
-- Wheels down, on the database's clock
-- ---------------------------------------------------------------------------
--
-- Wheels up needs no function: inserting a row takes up_at from now(). Wheels
-- down is an update, and an update sent through the API can only carry a time
-- the app server chose. If that clock ran a second behind this one, a quick
-- tap-tap would break flight_airborne_down_after_up. So both ends of a stretch
-- come from the same clock.
--
-- Returns whether anything landed: false means there was no open stretch --
-- a double tap, or another device got there first -- which the caller treats as
-- done. SECURITY INVOKER, so RLS decides whose flight this may touch.

create function public.flight_wheels_down(p_flight_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.flight_airborne a
     set down_at = greatest(now(), a.up_at + interval '1 second')
   where a.flight_id = p_flight_id
     and a.down_at is null;
  return found;
end;
$$;

revoke all on function public.flight_wheels_down(uuid) from public;
grant execute on function public.flight_wheels_down(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Replacing a flight's stretches from the Confirm screen
-- ---------------------------------------------------------------------------
--
-- Confirm edits the whole list at once -- times moved, a stretch added or
-- removed -- so saving is a replace. One function so the delete and the inserts
-- are one transaction: a half-applied save would leave a flight with some of
-- its landings missing.
--
-- SECURITY INVOKER (the default), so the policies below decide whose flight
-- this may touch; a crafted flight id belonging to someone else deletes and
-- inserts nothing.

create function public.flight_set_airborne(p_flight_id uuid, p_stretches jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Only a draft: a confirmed flight's log entry has been filed, and editing a
  -- filed flight is a later phase with its own screen.
  if not exists (
    select 1 from public.flight f where f.id = p_flight_id and f.status = 'draft'
  ) then
    raise exception 'flight % is not a draft', p_flight_id;
  end if;

  delete from public.flight_airborne where flight_id = p_flight_id;

  insert into public.flight_airborne (flight_id, up_at, down_at)
  select p_flight_id,
         (s ->> 'up_at')::timestamptz,
         (s ->> 'down_at')::timestamptz
  from jsonb_array_elements(coalesce(p_stretches, '[]'::jsonb)) as s;
end;
$$;

revoke all on function public.flight_set_airborne(uuid, jsonb) from public;
grant execute on function public.flight_set_airborne(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
--
-- Read like flight, not like flight_fix: a takeoff time says nothing about
-- where anybody lives, and a co-owner looking at the running flight should see
-- that the aeroplane is in the air. Written like flight: only the pilot of the
-- flight, or an admin.

alter table public.flight_airborne enable row level security;
revoke all on public.flight_airborne from anon;

create policy flight_airborne_select_members on public.flight_airborne
  for select to authenticated using (public.current_member_id() is not null);

create policy flight_airborne_write_own on public.flight_airborne
  for all to authenticated
  using (exists (
    select 1 from public.flight f
    where f.id = flight_id and f.pilot_member_id = public.current_member_id()
  ))
  with check (exists (
    select 1 from public.flight f
    where f.id = flight_id and f.pilot_member_id = public.current_member_id()
  ));

create policy flight_airborne_admin_all on public.flight_airborne
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
