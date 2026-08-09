"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { field } from "@/lib/clients";
import { sendAndLog, type Channel } from "@/lib/messaging";

export async function sendClientMessage(clientId: string, formData: FormData) {
  const staff = await requireStaff();
  const supabase = await createClient();

  const channelRaw = field(formData, "channel");
  const channel: Channel = ["sms", "whatsapp", "email"].includes(channelRaw)
    ? (channelRaw as Channel)
    : "sms";
  const body = field(formData, "body").trim();
  if (!body) redirect(`/clients/${clientId}`);

  const { data: client } = await supabase
    .from("clients")
    .select("id, phone, whatsapp_phone, email")
    .eq("id", clientId)
    .single();
  if (!client) redirect("/clients");

  const to =
    channel === "whatsapp"
      ? client.whatsapp_phone || client.phone
      : channel === "email"
        ? client.email
        : client.phone;
  if (!to) {
    redirect(`/clients/${clientId}?error=${encodeURIComponent(`No ${channel} address on file`)}`);
  }

  const result = await sendAndLog({ clientId, channel, to, body, staffId: staff.id });
  await logAudit("create", "message", clientId, { channel, status: result.status });

  revalidatePath(`/clients/${clientId}`);
  redirect(
    result.status === "failed"
      ? `/clients/${clientId}?error=${encodeURIComponent(result.error ?? "send failed")}`
      : `/clients/${clientId}`
  );
}

export async function markMessageRead(messageId: string, read: boolean) {
  await requireStaff();
  const supabase = await createClient();
  await supabase.from("messages").update({ read }).eq("id", messageId);
  revalidatePath("/messages");
  revalidatePath("/dashboard");
}
