"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { DEFAULT_LINK_EXPIRY_DAYS } from "@/lib/verification";
import { field } from "@/lib/clients";

const PURPOSES = ["renewal", "income_update", "new_client_intake"] as const;

export async function createVerificationLink(householdId: string, formData: FormData) {
  await requireStaff();
  const supabase = await createClient();

  const purposeRaw = field(formData, "purpose");
  const purpose = (PURPOSES as readonly string[]).includes(purposeRaw)
    ? purposeRaw
    : "renewal";
  const days = Number(field(formData, "expires_days")) || DEFAULT_LINK_EXPIRY_DAYS;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await supabase
    .from("verification_links")
    .insert({ household_id: householdId, purpose, expires_at: expiresAt })
    .select("id")
    .single();
  if (error || !data) {
    redirect(`/households/${householdId}?error=${encodeURIComponent(error?.message ?? "link failed")}`);
  }

  await logAudit("create", "verification_link", data.id, { purpose, household_id: householdId });
  revalidatePath(`/households/${householdId}`);
  redirect(`/households/${householdId}`);
}

export async function revokeVerificationLink(linkId: string, householdId: string) {
  await requireStaff();
  const supabase = await createClient();
  await supabase
    .from("verification_links")
    .update({ status: "expired" })
    .eq("id", linkId)
    .eq("status", "active");
  await logAudit("update", "verification_link", linkId, { op: "revoke" });
  revalidatePath(`/households/${householdId}`);
}

export async function markResponseReviewed(responseId: string) {
  const staff = await requireStaff();
  const supabase = await createClient();

  const { data: response } = await supabase
    .from("verification_responses")
    .select("id, household_id")
    .eq("id", responseId)
    .single();
  if (!response) redirect("/verifications");

  await supabase
    .from("verification_responses")
    .update({ reviewed: true, reviewed_by: staff.id })
    .eq("id", responseId);

  // Close the auto-generated review task(s) for this household.
  await supabase
    .from("tasks")
    .update({ status: "done" })
    .eq("household_id", response.household_id)
    .eq("type", "verification_review")
    .eq("status", "open");

  await logAudit("update", "verification_response", responseId, { op: "reviewed" });
  revalidatePath("/verifications");
  revalidatePath("/dashboard");
  revalidatePath("/tasks");
}
