-- El Libro Gordo — Phase 3: campaigns, renewal pipeline & messaging
-- Run after 0002_phase2_verification.sql.

-- Delivery state for outbound messages. 'logged' = recorded in the book but
-- not transmitted by a provider (e.g. Twilio not configured yet, or email).
alter table public.messages
  add column if not exists status text not null default 'logged'
  check (status in ('logged', 'queued', 'sent', 'delivered', 'failed'));

create index if not exists messages_client_created_idx
  on public.messages (client_id, created_at desc);

-- The inbox lists unread inbound messages; keep that lookup cheap.
create index if not exists messages_unread_inbound_idx
  on public.messages (created_at desc)
  where direction = 'inbound' and not read;

create index if not exists renewal_pipeline_campaign_idx
  on public.renewal_pipeline (campaign_id);

create index if not exists renewal_pipeline_household_idx
  on public.renewal_pipeline (household_id);
