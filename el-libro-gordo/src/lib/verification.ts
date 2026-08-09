import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

export const MAX_DOB_ATTEMPTS = 5;
export const DEFAULT_LINK_EXPIRY_DAYS = 14;
/** How long a successful DOB check stays valid before the visitor must re-verify. */
export const VERIFIED_COOKIE_MINUTES = 30;

export type VerificationLink = {
  id: string;
  household_id: string;
  token: string;
  purpose: "renewal" | "income_update" | "new_client_intake";
  expires_at: string;
  max_uses: number;
  use_count: number;
  dob_attempts: number;
  status: "active" | "used" | "expired" | "locked";
  campaign_id: string | null;
};

export const LINK_COLUMNS =
  "id, household_id, token, purpose, expires_at, max_uses, use_count, dob_attempts, status, campaign_id";

export async function getLinkByToken(token: string): Promise<VerificationLink | null> {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return null;
  const admin = createAdminClient();
  const { data } = await admin
    .from("verification_links")
    .select(LINK_COLUMNS)
    .eq("token", token)
    .single();
  return (data as VerificationLink | null) ?? null;
}

/** Why a link can't be used right now, or null if it can. */
export function linkBlockedReason(
  link: VerificationLink
): "expired" | "locked" | "used" | null {
  if (link.status === "locked") return "locked";
  if (link.status === "used" || link.use_count >= link.max_uses) return "used";
  if (link.status === "expired" || new Date(link.expires_at) <= new Date()) return "expired";
  return null;
}

// ---------------------------------------------------------------------------
// DOB-verified cookie: HMAC-signed, short-lived, scoped to one link.
// ---------------------------------------------------------------------------

function hmacSecret(): string {
  // Server-only secret that already exists in every deployment.
  return process.env.SUPABASE_SERVICE_ROLE_KEY!;
}

function sign(payload: string): string {
  return createHmac("sha256", hmacSecret()).update(payload).digest("hex");
}

export function verifiedCookieName(linkId: string): string {
  return `vl_${linkId.replace(/-/g, "")}`;
}

export function makeVerifiedCookie(linkId: string): { value: string; maxAge: number } {
  const expires = Date.now() + VERIFIED_COOKIE_MINUTES * 60 * 1000;
  return {
    value: `${expires}.${sign(`${linkId}.${expires}`)}`,
    maxAge: VERIFIED_COOKIE_MINUTES * 60,
  };
}

export function isVerifiedCookieValid(linkId: string, cookieValue: string | undefined): boolean {
  if (!cookieValue) return false;
  const dot = cookieValue.indexOf(".");
  if (dot < 1) return false;
  const expires = Number(cookieValue.slice(0, dot));
  if (!Number.isFinite(expires) || expires < Date.now()) return false;
  const expected = sign(`${linkId}.${expires}`);
  const actual = cookieValue.slice(dot + 1);
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(actual));
}

// ---------------------------------------------------------------------------
// Audit writes for the public (unauthenticated) flow. log_audit() requires a
// staff session, so these insert directly via the service-role client.
// ---------------------------------------------------------------------------

export async function logLinkAudit(
  action: "link_opened" | "link_submitted",
  linkId: string,
  metadata?: Record<string, unknown>
) {
  const admin = createAdminClient();
  const h = await headers();
  const ip =
    h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
  const { error } = await admin.from("audit_log").insert({
    actor_type: "client_link",
    action,
    entity_type: "verification_link",
    entity_id: linkId,
    metadata: metadata ?? null,
    ip_address: ip,
  });
  if (error) console.error("audit_log write failed:", error.message);
}

/** Base URL for building links staff hand to clients. */
export async function appBaseUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (configured) return configured.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

// ---------------------------------------------------------------------------
// Consent text shown to clients (recorded verbatim on every response).
// ---------------------------------------------------------------------------

export const CONSENT_TEXT: Record<"en" | "es", string> = {
  en: "I confirm that I am the person named on this form or an authorized member of this household, that the information I am submitting is accurate to the best of my knowledge, and I authorize this agency to use it to prepare and submit my health insurance application or renewal with the Health Insurance Marketplace.",
  es: "Confirmo que soy la persona nombrada en este formulario o un miembro autorizado de este hogar, que la información que envío es correcta a mi leal saber y entender, y autorizo a esta agencia a usarla para preparar y presentar mi solicitud o renovación de seguro médico en el Mercado de Seguros Médicos.",
};

/** Fields a client may update through the public form. */
export const HOUSEHOLD_PUBLIC_FIELDS = [
  "address_street",
  "address_city",
  "address_state",
  "address_zip",
  "annual_income",
  "household_size",
] as const;

export const MEMBER_PUBLIC_FIELDS = [
  "first_name",
  "last_name",
  "dob",
  "phone",
  "whatsapp_phone",
  "email",
] as const;
