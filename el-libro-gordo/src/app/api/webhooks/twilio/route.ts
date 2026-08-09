import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Twilio inbound webhook (SMS + WhatsApp). Point the Twilio number's
 * "A message comes in" webhook at POST {APP_URL}/api/webhooks/twilio.
 * Requests are verified against TWILIO_AUTH_TOKEN via X-Twilio-Signature.
 */
export async function POST(request: NextRequest) {
  const raw = await request.text();
  const params = new URLSearchParams(raw);

  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token) return NextResponse.json({ error: "not configured" }, { status: 503 });

  // Twilio signature: HMAC-SHA1(url + sorted(key+value)), base64.
  const url =
    (process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? `https://${request.headers.get("host")}`) +
    "/api/webhooks/twilio";
  const sorted = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
  const payload = url + sorted.map(([k, v]) => k + v).join("");
  const expected = createHmac("sha1", token).update(payload).digest("base64");
  const provided = request.headers.get("x-twilio-signature") ?? "";
  const valid =
    expected.length === provided.length &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
  if (!valid) return NextResponse.json({ error: "bad signature" }, { status: 403 });

  const from = params.get("From") ?? "";
  const to = params.get("To") ?? "";
  const body = params.get("Body") ?? "";
  const sid = params.get("MessageSid");
  const isWhatsApp = from.startsWith("whatsapp:");
  const fromPhone = from.replace(/^whatsapp:/, "");

  const admin = createAdminClient();

  // Match the sender to a client by the last 10 digits of their phone.
  const last10 = fromPhone.replace(/\D/g, "").slice(-10);
  let clientId: string | null = null;
  if (last10.length === 10) {
    const { data: matches } = await admin
      .from("clients")
      .select("id, phone, whatsapp_phone")
      .or(`phone.ilike.%${last10},whatsapp_phone.ilike.%${last10}`)
      .limit(1);
    clientId = matches?.[0]?.id ?? null;
  }

  const { error } = await admin.from("messages").insert({
    client_id: clientId,
    channel: isWhatsApp ? "whatsapp" : "sms",
    direction: "inbound",
    from_address: fromPhone,
    to_address: to.replace(/^whatsapp:/, ""),
    body,
    message_ref: sid,
    status: "delivered",
    read: false,
  });
  if (error) console.error("inbound message insert failed:", error.message);

  // Empty TwiML: acknowledge without auto-replying.
  return new NextResponse('<?xml version="1.0" encoding="UTF-8"?><Response></Response>', {
    headers: { "Content-Type": "text/xml" },
  });
}
