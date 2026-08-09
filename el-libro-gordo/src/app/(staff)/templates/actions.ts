"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { field } from "@/lib/clients";

function parseTemplate(formData: FormData) {
  const name = field(formData, "name").trim();
  const channel = field(formData, "channel");
  const language = field(formData, "language");
  const body = field(formData, "body").trim();
  if (
    !name ||
    !body ||
    !["sms", "whatsapp", "email"].includes(channel) ||
    !["en", "es"].includes(language)
  ) {
    return null;
  }
  return { name, channel, language, body };
}

export async function createTemplate(formData: FormData) {
  await requireStaff();
  const parsed = parseTemplate(formData);
  if (!parsed) redirect("/templates?error=Name%2C+channel%2C+language+and+body+are+required");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("message_templates")
    .insert(parsed)
    .select("id")
    .single();
  if (error || !data) redirect(`/templates?error=${encodeURIComponent(error?.message ?? "failed")}`);

  await logAudit("create", "message_template", data.id, { name: parsed.name });
  revalidatePath("/templates");
  redirect("/templates");
}

export async function updateTemplate(id: string, formData: FormData) {
  await requireStaff();
  const parsed = parseTemplate(formData);
  if (!parsed) redirect("/templates?error=Name%2C+channel%2C+language+and+body+are+required");

  const supabase = await createClient();
  const { error } = await supabase.from("message_templates").update(parsed).eq("id", id);
  if (error) redirect(`/templates?error=${encodeURIComponent(error.message)}`);

  await logAudit("update", "message_template", id);
  revalidatePath("/templates");
  redirect("/templates");
}

export async function deleteTemplate(id: string) {
  await requireStaff();
  const supabase = await createClient();
  await supabase.from("message_templates").delete().eq("id", id);
  await logAudit("delete", "message_template", id);
  revalidatePath("/templates");
}
