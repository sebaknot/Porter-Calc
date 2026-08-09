"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  CONSENT_TEXT,
  HOUSEHOLD_PUBLIC_FIELDS,
  MAX_DOB_ATTEMPTS,
  MEMBER_PUBLIC_FIELDS,
  getLinkByToken,
  isVerifiedCookieValid,
  linkBlockedReason,
  logLinkAudit,
  makeVerifiedCookie,
  verifiedCookieName,
} from "@/lib/verification";

function back(token: string, params: Record<string, string>): never {
  const qs = new URLSearchParams(params).toString();
  redirect(`/verify/${token}${qs ? `?${qs}` : ""}`);
}

export async function verifyDob(token: string, formData: FormData) {
  const link = await getLinkByToken(token);
  if (!link || linkBlockedReason(link)) back(token, {});

  const admin = createAdminClient();
  const dob = String(formData.get("dob") ?? "").trim();
  const lang = String(formData.get("lang") ?? "");

  const { data: members } = await admin
    .from("clients")
    .select("id, dob")
    .eq("household_id", link.household_id);

  const match = dob && (members ?? []).some((m) => m.dob === dob);

  if (!match) {
    const attempts = link.dob_attempts + 1;
    await admin
      .from("verification_links")
      .update({
        dob_attempts: attempts,
        ...(attempts >= MAX_DOB_ATTEMPTS ? { status: "locked" } : {}),
      })
      .eq("id", link.id);
    await logLinkAudit("link_opened", link.id, { dob_ok: false, attempts });
    back(token, { error: "dob", ...(lang ? { lang } : {}) });
  }

  await logLinkAudit("link_opened", link.id, { dob_ok: true });
  const store = await cookies();
  const cookie = makeVerifiedCookie(link.id);
  store.set(verifiedCookieName(link.id), cookie.value, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: `/verify/${token}`,
    maxAge: cookie.maxAge,
  });
  back(token, lang ? { lang } : {});
}

type Change = { from: unknown; to: unknown };

export async function submitVerification(token: string, formData: FormData) {
  const link = await getLinkByToken(token);
  if (!link || linkBlockedReason(link)) back(token, {});

  const store = await cookies();
  if (!isVerifiedCookieValid(link.id, store.get(verifiedCookieName(link.id))?.value)) {
    back(token, {});
  }

  const lang = String(formData.get("lang") ?? "") === "en" ? "en" : "es";
  if (formData.get("consent") !== "on") back(token, { error: "consent", lang });

  const admin = createAdminClient();
  const [{ data: household }, { data: members }] = await Promise.all([
    admin.from("households").select("*").eq("id", link.household_id).single(),
    admin
      .from("clients")
      .select("id, first_name, last_name, dob, phone, whatsapp_phone, email")
      .eq("household_id", link.household_id)
      .order("is_primary", { ascending: false }),
  ]);
  if (!household) back(token, {});

  const norm = (v: unknown) => {
    const s = v == null ? "" : String(v).trim();
    return s === "" ? null : s;
  };

  const householdChanges: Record<string, Change> = {};
  for (const f of HOUSEHOLD_PUBLIC_FIELDS) {
    const submitted = norm(formData.get(`h_${f}`));
    const current = norm(household[f]);
    if (submitted !== current) householdChanges[f] = { from: current, to: submitted };
  }

  const memberChanges: Record<string, Record<string, Change>> = {};
  for (const m of members ?? []) {
    for (const f of MEMBER_PUBLIC_FIELDS) {
      const key = `m_${m.id}_${f}`;
      if (!formData.has(key)) continue;
      const submitted = norm(formData.get(key));
      const current = norm(m[f as keyof typeof m]);
      if (submitted !== current) {
        (memberChanges[m.id] ??= {})[f] = { from: current, to: submitted };
      }
    }
  }

  const hasChanges =
    Object.keys(householdChanges).length > 0 || Object.keys(memberChanges).length > 0;

  const h = await headers();
  const ip =
    h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;

  const { error: insertError } = await admin.from("verification_responses").insert({
    verification_link_id: link.id,
    household_id: link.household_id,
    confirmed_no_changes: !hasChanges,
    changes: hasChanges ? { household: householdChanges, members: memberChanges } : null,
    client_ip: ip,
    user_agent: h.get("user-agent"),
    consent_text_shown: CONSENT_TEXT[lang],
    consent_checked: true,
  });
  if (insertError) {
    console.error("verification_responses insert failed:", insertError.message);
    back(token, { error: "save", lang });
  }

  const useCount = link.use_count + 1;
  await admin
    .from("verification_links")
    .update({
      use_count: useCount,
      ...(useCount >= link.max_uses ? { status: "used" } : {}),
    })
    .eq("id", link.id);

  await admin.from("tasks").insert({
    household_id: link.household_id,
    title: `Review verification response — ${household.household_name}`,
    detail: hasChanges
      ? "Client submitted changes through their verification link."
      : "Client confirmed their information is unchanged.",
    type: "verification_review",
    auto_generated: true,
  });

  if (link.campaign_id) {
    await admin
      .from("renewal_pipeline")
      .update({ stage: "responded", last_contact_at: new Date().toISOString() })
      .eq("campaign_id", link.campaign_id)
      .eq("household_id", link.household_id)
      .neq("stage", "completed");
  }

  await logLinkAudit("link_submitted", link.id, {
    household_id: link.household_id,
    confirmed_no_changes: !hasChanges,
  });

  store.delete(verifiedCookieName(link.id));
  back(token, { submitted: "1", lang });
}
