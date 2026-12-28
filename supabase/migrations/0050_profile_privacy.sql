-- Phase 0 (v2): staff can no longer read managers' and leadership's full profile.
-- RUN THIS ONLY AFTER the phase 0 app release is live on BA AND GA: the older app
-- reads manager names through this rule and would show them blank.
drop policy if exists "read managers and leadership" on public.profiles;
notify pgrst, 'reload schema';
