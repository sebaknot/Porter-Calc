# El Libro Gordo — Phases 1–3

Insurance agency management platform. Phase 1 delivers the foundation and client
database: staff auth with mandatory TOTP 2FA, roles, the full database schema
with Row-Level Security, household/client CRUD, instant search, notes,
documents, an append-only audit log, full-book Excel export, and the one-time
book import script. Phase 2 adds the client-facing magic-link verification
flow; Phase 3 adds renewal campaigns, the pipeline board, message templates,
and SMS/WhatsApp messaging via Twilio.

Built per `El Libro Gordo — Technical Build Blueprint`. Stack: Next.js
(App Router) + TypeScript + Tailwind, Supabase (PostgreSQL + Auth + Storage),
SheetJS exports, Vercel hosting.

## Setup

1. **Create a Supabase project** (supabase.com → New project).
2. **Run the migrations**: open the SQL editor and run
   `supabase/migrations/0001_schema.sql`, then `0002_phase2_verification.sql`,
   then `0003_phase3_messaging.sql`, each in full. They create every table, RLS
   policies, the append-only audit log, pgcrypto SSN functions, trigram search
   indexes, and the private `documents` storage bucket.
3. **Configure env vars**: copy `.env.example` to `.env.local` and fill in the
   project URL, anon key, service-role key, and a generated
   `SSN_ENCRYPTION_KEY` (`openssl rand -base64 32`). Keep that key backed up —
   without it stored SSNs cannot be decrypted.
4. **Install & run**:
   ```bash
   npm install
   npm run dev
   ```
5. **Create the first staff account** (owner):
   ```bash
   npm run staff:create -- --email mom@example.com --name "Maria" --role owner --password "temp-password"
   ```
   On first sign-in she is forced through TOTP enrollment (Google
   Authenticator / 1Password) before any page loads. 2FA is not optional.

## Importing the book (day-one task)

```bash
# Preview without writing anything:
npm run import:book -- --file ./book.xlsx --dry-run

# Real import:
npm run import:book -- --file ./book.xlsx
```

The script groups rows by household, creates households → clients → carriers →
policies, encrypts SSNs, and writes `import-report-<timestamp>.json`. Any row
missing a DOB or phone (both required for Phase 2 magic links) gets an
auto-generated **data cleanup task** that shows on the dashboard.

Recognized columns (English/Spanish aliases, order-independent):
`first_name, last_name, dob, phone, email, ssn, household, address, city,
state, zip, annual_income, household_size, language, carrier, plan_name,
plan_year, policy_number, monthly_premium, subsidy`.

## Security notes

- **RLS everywhere** — staff membership and roles are enforced at the database
  level (`is_staff()` / `staff_role()`), not just in the UI.
- **SSNs**: encrypted with pgcrypto; the `ssn_encrypted` column has no
  SELECT/UPDATE grant for API roles, so it can never leak through a query.
  Reveal goes through a dedicated server action → `reveal_client_ssn()` RPC
  (owner/agent only) that writes an `audit_log` row on every call.
- **Audit log**: append-only; triggers reject UPDATE/DELETE, API roles have no
  write grants — rows are written via the `log_audit()` security-definer RPC.
- **Documents**: private bucket, 60-second signed URLs, downloads audited.
- **Exports**: server-generated, audit-logged, timestamped filenames.
- **HSTS + security headers** set in `next.config.mjs`.

## Deploying (Vercel)

Import the repo in Vercel with root directory `el-libro-gordo`, add the four
env vars, deploy. HTTPS is automatic.

## Phase 2 — magic-link verification

- **Generate links** from any household page (purpose: renewal / income update /
  new client intake; configurable expiry, 3 uses max). Copy the URL and send it
  to the client on any channel — or let a Phase 3 campaign send it for you.
- **Client experience** (`/verify/<token>`, no account needed, ES/EN toggle):
  a DOB gate (any household member's DOB; 5 wrong attempts locks the link),
  then a review form pre-filled with household + member info. The client
  either confirms everything is correct or edits fields, checks the consent
  box (text recorded verbatim), and submits.
- **CMS paper trail**: every submission is an append-only
  `verification_responses` row with IP, user agent, consent text, and a
  field-by-field diff. Link opens and submissions are audit-logged with
  `actor_type = 'client_link'`.
- **Review queue** (`/verifications`): staff see before/after diffs, apply
  changes to the record, and mark responses reviewed (which closes the
  auto-generated `verification_review` task).

## Phase 3 — campaigns, pipeline & messaging

- **Campaigns** (`/campaigns`): create one per plan year (e.g. "AEP 2027"),
  pull in every household with one click, and track stages:
  not contacted → contacted → link sent → responded → needs changes →
  completed / unresponsive, with priority stars and reminder counts.
- **Bulk link sending**: pick a template + target stages; the app creates a
  verification link per household and sends it via the household's preferred
  channel (WhatsApp if preferred, otherwise SMS). Re-sending to "link sent"
  households counts as a reminder. Submissions auto-advance the pipeline to
  "responded".
- **Templates** (`/templates`): per channel + language, with variables
  `{{first_name}}`, `{{last_name}}`, `{{household_name}}`, `{{link}}`,
  `{{plan_year}}`, `{{agent_name}}`.
- **Messaging**: per-client thread on the profile, agency-wide inbox at
  `/messages` with unread highlighting. Outbound goes through Twilio
  (SMS + WhatsApp); **without Twilio credentials everything still works** —
  messages are recorded with status `logged` instead of transmitted, so you
  can adopt messaging the day A2P 10DLC / WhatsApp Business approval lands.
- **Inbound**: point the Twilio number's "A message comes in" webhook at
  `POST {NEXT_PUBLIC_APP_URL}/api/webhooks/twilio` (signature-verified);
  replies are matched to clients by phone number and land in the inbox.

## Phase roadmap

Schema for Phases 4–5 (full pipeline automation, commissions reconciliation)
already ships in the migrations so later phases stay additive. Reminder:
Twilio A2P 10DLC and WhatsApp Business registration take weeks — start the
applications before AEP.
