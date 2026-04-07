-- ============================================================
-- Fitness Studio Booking — Supabase Schema
-- Run this entire file in the Supabase SQL editor once.
-- ============================================================

-- Studios table
create table if not exists studios (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references auth.users(id),
  created_at timestamptz default now()
);

-- Classes table (booked_count is denormalized intentionally:
-- it lets us expose aggregate capacity to the public without
-- revealing which user made each booking.)
create table if not exists classes (
  id uuid primary key default gen_random_uuid(),
  studio_id uuid not null references studios(id) on delete cascade,
  title text not null,
  start_time timestamptz not null,
  end_time timestamptz not null,
  capacity integer not null default 10,
  booked_count integer not null default 0,
  created_at timestamptz default now()
);

-- Bookings table
create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references classes(id) on delete cascade,
  user_id uuid not null references auth.users(id),
  created_at timestamptz default now(),
  unique(class_id, user_id)   -- prevent double-booking
);

-- ============================================================
-- Trigger: atomic capacity check + booked_count increment
-- Uses FOR UPDATE to serialise concurrent inserts safely.
-- SECURITY DEFINER so the function bypasses RLS internally.
-- ============================================================
create or replace function handle_booking_insert()
returns trigger language plpgsql security definer as $$
declare
  cur_count integer;
  max_cap integer;
begin
  select booked_count, capacity
    into cur_count, max_cap
    from classes
   where id = new.class_id
     for update;          -- row lock prevents race conditions

  if cur_count >= max_cap then
    raise exception 'Class is full';
  end if;

  update classes
     set booked_count = booked_count + 1
   where id = new.class_id;

  return new;
end;
$$;

create trigger booking_insert_trigger
  before insert on bookings
  for each row execute function handle_booking_insert();

-- ============================================================
-- Trigger: decrement booked_count on cancellation
-- ============================================================
create or replace function handle_booking_delete()
returns trigger language plpgsql security definer as $$
begin
  update classes
     set booked_count = booked_count - 1
   where id = old.class_id;
  return old;
end;
$$;

create trigger booking_delete_trigger
  after delete on bookings
  for each row execute function handle_booking_delete();

-- ============================================================
-- Row Level Security
-- ============================================================
alter table studios enable row level security;
alter table classes  enable row level security;
alter table bookings enable row level security;

-- Studios: public read, owner write
create policy "studios_select" on studios for select using (true);
create policy "studios_insert" on studios for insert with check (owner_id = auth.uid());
create policy "studios_update" on studios for update using (owner_id = auth.uid());
create policy "studios_delete" on studios for delete using (owner_id = auth.uid());

-- Classes: public read (exposes booked_count, NOT booker identity),
--          owner-only write
create policy "classes_select" on classes for select using (true);
create policy "classes_insert" on classes for insert
  with check (exists (
    select 1 from studios where id = studio_id and owner_id = auth.uid()
  ));
create policy "classes_update" on classes for update
  using (exists (
    select 1 from studios where id = studio_id and owner_id = auth.uid()
  ));
create policy "classes_delete" on classes for delete
  using (exists (
    select 1 from studios where id = studio_id and owner_id = auth.uid()
  ));

-- Bookings: authenticated users see only their own rows.
--           Studio owner sees all bookings for their studio's classes.
--           This means a customer with modified client code still cannot
--           read another customer's booking row — the DB enforces it.
create policy "bookings_select_own" on bookings for select
  using (user_id = auth.uid());

create policy "bookings_select_owner" on bookings for select
  using (exists (
    select 1
      from classes c
      join studios s on s.id = c.studio_id
     where c.id = class_id
       and s.owner_id = auth.uid()
  ));

create policy "bookings_insert" on bookings for insert
  with check (user_id = auth.uid());

create policy "bookings_delete_own" on bookings for delete
  using (user_id = auth.uid());

create policy "bookings_delete_owner" on bookings for delete
  using (exists (
    select 1
      from classes c
      join studios s on s.id = c.studio_id
     where c.id = class_id
       and s.owner_id = auth.uid()
  ));

-- ============================================================
-- Realtime
-- Enable realtime on classes (safe: only aggregate count exposed)
-- Enable realtime on bookings (owner sees new rows per their policy)
-- ============================================================
alter publication supabase_realtime add table classes;
alter publication supabase_realtime add table bookings;
