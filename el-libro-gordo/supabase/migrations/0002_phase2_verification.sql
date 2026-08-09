-- El Libro Gordo — Phase 2: magic-link verification flow
-- Run after 0001_schema.sql. Tables already exist; this adds indexes only.

create index if not exists verification_links_household_idx
  on public.verification_links (household_id);

create index if not exists verification_responses_household_idx
  on public.verification_responses (household_id);

-- The review queue lists unreviewed responses; keep that lookup cheap.
create index if not exists verification_responses_unreviewed_idx
  on public.verification_responses (submitted_at)
  where not reviewed;
