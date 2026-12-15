-- Office hours are 10 AM to 7 PM (8 working hours plus a 1 hour lunch).
-- Migration 0020 seeded 6 PM. Change the default and the live row.
-- HR can still change the hours in Check-in settings.
alter table public.attendance_settings alter column shift_end set default '19:00';
update public.attendance_settings set shift_end = '19:00' where id = 1 and shift_end = '18:00';
