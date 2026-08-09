"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { field } from "@/lib/clients";
import { appBaseUrl, DEFAULT_LINK_EXPIRY_DAYS } from "@/lib/verification";
import { renderTemplate, sendAndLog, type Channel } from "@/lib/messaging";

export async function createCampaign(formData: FormData) {
  await requireStaff();
  const name = field(formData, "name").trim();
  const planYear = Number(field(formData, "plan_year"));
  if (!name || !Number.isInteger(planYear) || planYear < 2020 || planYear > 2100) {
    redirect("/campaigns?error=Campaign+needs+a+name+and+a+valid+plan+year");
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("enrollment_campaigns")
    .insert({
      name,
      plan_year: planYear,
      starts_at: field(formData, "starts_at") || null,
      ends_at: field(formData, "ends_at") || null,
    })
    .select("id")
    .single();
  if (error || !data) redirect(`/campaigns?error=${encodeURIComponent(error?.message ?? "failed")}`);

  await logAudit("create", "enrollment_campaign", data.id, { name, plan_year: planYear });
  revalidatePath("/campaigns");
  redirect(`/campaigns/${data.id}`);
}

/** Add every household not yet in the campaign to the pipeline. */
export async function addAllHouseholds(campaignId: string) {
  await requireStaff();
  const supabase = await createClient();

  const [{ data: households }, { data: existing }] = await Promise.all([
    supabase.from("households").select("id"),
    supabase.from("renewal_pipeline").select("household_id").eq("campaign_id", campaignId),
  ]);
  const present = new Set((existing ?? []).map((r) => r.household_id));
  const rows = (households ?? [])
    .filter((h) => !present.has(h.id))
    .map((h) => ({ campaign_id: campaignId, household_id: h.id }));

  if (rows.length > 0) {
    const { error } = await supabase.from("renewal_pipeline").insert(rows);
    if (error) redirect(`/campaigns/${campaignId}?error=${encodeURIComponent(error.message)}`);
    await logAudit("update", "enrollment_campaign", campaignId, { op: "add_households", count: rows.length });
  }
  revalidatePath(`/campaigns/${campaignId}`);
}

const STAGES = [
  "not_contacted",
  "contacted",
  "link_sent",
  "responded",
  "needs_changes",
  "completed",
  "unresponsive",
] as const;

export async function setPipelineStage(rowId: string, campaignId: string, formData: FormData) {
  await requireStaff();
  const stage = field(formData, "stage");
  if (!(STAGES as readonly string[]).includes(stage)) redirect(`/campaigns/${campaignId}`);

  const supabase = await createClient();
  await supabase
    .from("renewal_pipeline")
    .update({ stage, last_contact_at: new Date().toISOString() })
    .eq("id", rowId);
  await logAudit("update", "renewal_pipeline", rowId, { stage });
  revalidatePath(`/campaigns/${campaignId}`);
}

export async function togglePipelinePriority(rowId: string, campaignId: string, priority: boolean) {
  await requireStaff();
  const supabase = await createClient();
  await supabase.from("renewal_pipeline").update({ priority }).eq("id", rowId);
  revalidatePath(`/campaigns/${campaignId}`);
}

/**
 * Bulk send: for every household in the selected stages, create a verification
 * link, render the chosen template, send it on the household's preferred
 * channel (SMS fallback), and advance the pipeline to link_sent.
 */
export async function sendCampaignLinks(campaignId: string, formData: FormData) {
  const staff = await requireStaff();
  const supabase = await createClient();

  const templateId = field(formData, "template_id");
  const stages = (formData.getAll("stages") as string[]).filter((s) =>
    (STAGES as readonly string[]).includes(s)
  );
  if (!templateId || stages.length === 0) {
    redirect(`/campaigns/${campaignId}?error=Pick+a+template+and+at+least+one+stage`);
  }

  const [{ data: template }, { data: campaign }, { data: rows }] = await Promise.all([
    supabase.from("message_templates").select("*").eq("id", templateId).single(),
    supabase.from("enrollment_campaigns").select("*").eq("id", campaignId).single(),
    supabase
      .from("renewal_pipeline")
      .select(
        "id, household_id, stage, auto_reminder_count, households(household_name, preferred_channel, preferred_language)"
      )
      .eq("campaign_id", campaignId)
      .in("stage", stages),
  ]);
  if (!template || !campaign) redirect(`/campaigns/${campaignId}?error=Template+not+found`);

  const base = await appBaseUrl();
  const expiresAt = new Date(
    Date.now() + DEFAULT_LINK_EXPIRY_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  let sent = 0;
  let logged = 0;
  let skipped = 0;

  for (const row of rows ?? []) {
    const household = row.households as unknown as {
      household_name: string;
      preferred_channel: string | null;
      preferred_language: string;
    };

    // Recipient: the household's primary member (fallback: first with a phone).
    const { data: members } = await supabase
      .from("clients")
      .select("id, first_name, last_name, phone, whatsapp_phone")
      .eq("household_id", row.household_id)
      .order("is_primary", { ascending: false });
    const channel: Channel = household.preferred_channel === "whatsapp" ? "whatsapp" : "sms";
    const recipient = (members ?? []).find((m) =>
      channel === "whatsapp" ? m.whatsapp_phone || m.phone : m.phone
    );
    const to = recipient
      ? (channel === "whatsapp" ? recipient.whatsapp_phone || recipient.phone : recipient.phone)
      : null;
    if (!recipient || !to) {
      skipped++;
      continue;
    }

    const { data: link, error: linkError } = await supabase
      .from("verification_links")
      .insert({
        household_id: row.household_id,
        purpose: "renewal",
        expires_at: expiresAt,
        campaign_id: campaignId,
      })
      .select("id, token")
      .single();
    if (linkError || !link) {
      skipped++;
      continue;
    }
    await logAudit("create", "verification_link", link.id, {
      campaign_id: campaignId,
      household_id: row.household_id,
    });

    const body = renderTemplate(template.body, {
      first_name: recipient.first_name,
      last_name: recipient.last_name,
      household_name: household.household_name,
      link: `${base}/verify/${link.token}`,
      plan_year: String(campaign.plan_year),
      agent_name: staff.full_name,
    });

    const result = await sendAndLog({
      clientId: recipient.id,
      channel,
      to,
      body,
      staffId: staff.id,
    });
    if (result.status === "sent") sent++;
    else logged++;

    const isReminder = row.stage === "link_sent";
    await supabase
      .from("renewal_pipeline")
      .update({
        stage: "link_sent",
        last_contact_at: new Date().toISOString(),
        ...(isReminder ? { auto_reminder_count: row.auto_reminder_count + 1 } : {}),
      })
      .eq("id", row.id);
  }

  revalidatePath(`/campaigns/${campaignId}`);
  redirect(
    `/campaigns/${campaignId}?result=${encodeURIComponent(
      `${sent} sent, ${logged} logged (no provider), ${skipped} skipped (no phone)`
    )}`
  );
}
