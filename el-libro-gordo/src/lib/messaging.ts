import "server-only";
import { createClient } from "@/lib/supabase/server";

export type Channel = "sms" | "whatsapp" | "email";
export type MessageStatus = "logged" | "queued" | "sent" | "delivered" | "failed";

/** {{variable}} substitution for message templates. Unknown variables become "". */
export function renderTemplate(body: string, vars: Record<string, string | null | undefined>): string {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_, key: string) => vars[key.toLowerCase()] ?? "");
}

export const TEMPLATE_VARIABLES = [
  "first_name",
  "last_name",
  "household_name",
  "link",
  "plan_year",
  "agent_name",
] as const;

/** Keep only digits; prefix +1 for bare 10-digit US numbers. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  if (raw.trim().startsWith("+") && digits.length >= 8) return `+${digits}`;
  return null;
}

// ---------------------------------------------------------------------------
// Twilio (SMS + WhatsApp). No SDK — one form POST with basic auth.
// Configure TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN plus TWILIO_FROM_NUMBER
// (SMS) and/or TWILIO_WHATSAPP_FROM (e.g. "whatsapp:+14155238886").
// Without credentials the app still works: messages are stored as 'logged'.
// ---------------------------------------------------------------------------

function twilioFrom(channel: Channel): string | null {
  if (channel === "sms") return process.env.TWILIO_FROM_NUMBER ?? null;
  if (channel === "whatsapp") return process.env.TWILIO_WHATSAPP_FROM ?? null;
  return null;
}

export function providerConfigured(channel: Channel): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && twilioFrom(channel)
  );
}

async function twilioSend(
  channel: "sms" | "whatsapp",
  to: string,
  body: string
): Promise<{ sid: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const token = process.env.TWILIO_AUTH_TOKEN!;
  const from = twilioFrom(channel)!;
  const toAddr = channel === "whatsapp" ? `whatsapp:${to}` : to;

  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ From: from, To: toAddr, Body: body }),
    }
  );
  const json = (await res.json()) as { sid?: string; message?: string };
  if (!res.ok || !json.sid) {
    throw new Error(json.message ?? `Twilio error (HTTP ${res.status})`);
  }
  return { sid: json.sid };
}

export type SendResult = {
  status: MessageStatus;
  ref: string | null;
  error: string | null;
};

/**
 * Send a message through the configured provider and record it in `messages`.
 * Runs in the staff session (RLS applies). Never throws: failures are recorded
 * with status 'failed' so the log always reflects what happened.
 */
export async function sendAndLog(args: {
  clientId: string | null;
  channel: Channel;
  to: string;
  body: string;
  staffId: string;
}): Promise<SendResult> {
  let result: SendResult;
  let toAddress = args.to;

  if (args.channel === "email" || !providerConfigured(args.channel)) {
    result = { status: "logged", ref: null, error: null };
  } else {
    const normalized = normalizePhone(args.to);
    if (!normalized) {
      result = { status: "failed", ref: null, error: `Invalid phone number: ${args.to}` };
    } else {
      toAddress = normalized;
      try {
        const { sid } = await twilioSend(args.channel, normalized, args.body);
        result = { status: "sent", ref: sid, error: null };
      } catch (e) {
        result = { status: "failed", ref: null, error: e instanceof Error ? e.message : String(e) };
      }
    }
  }

  const supabase = await createClient();
  const { error } = await supabase.from("messages").insert({
    client_id: args.clientId,
    channel: args.channel,
    direction: "outbound",
    from_address: twilioFrom(args.channel) ?? "agency",
    to_address: toAddress,
    body: args.body,
    sent_by: args.staffId,
    message_ref: result.ref,
    status: result.status,
    read: true,
  });
  if (error) console.error("messages insert failed:", error.message);

  return result;
}
