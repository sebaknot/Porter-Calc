import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { STATUS_BADGE } from "@/components/badges";
import { providerConfigured } from "@/lib/messaging";
import { markMessageRead } from "./actions";

export default async function MessagesPage() {
  await requireStaff();
  const supabase = await createClient();
  const { t } = await getDict();

  const { data: messages } = await supabase
    .from("messages")
    .select(
      "id, created_at, channel, direction, from_address, to_address, body, read, status, client_id, clients(first_name, last_name), users(full_name)"
    )
    .order("created_at", { ascending: false })
    .limit(100);

  const smsReady = providerConfigured("sms");
  const waReady = providerConfigured("whatsapp");

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-bold">{t.messages}</h1>
      <p className="mt-1 text-sm text-slate-500">
        SMS {smsReady ? "✅ connected" : "— not configured (outbound messages are logged only)"} ·
        WhatsApp {waReady ? "✅ connected" : "— not configured"}
      </p>

      <ul className="mt-6 space-y-2">
        {(messages ?? []).map((m) => {
          const client = m.clients as unknown as { first_name: string; last_name: string } | null;
          const sender = m.users as unknown as { full_name: string } | null;
          const inboundUnread = m.direction === "inbound" && !m.read;
          return (
            <li
              key={m.id}
              className={`rounded-lg border p-3 text-sm shadow-sm ${
                inboundUnread ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-white"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{m.direction === "inbound" ? "⬅️" : "➡️"}</span>
                {client ? (
                  <Link href={`/clients/${m.client_id}`} className="font-medium text-blue-700 hover:underline">
                    {client.first_name} {client.last_name}
                  </Link>
                ) : (
                  <span className="font-medium text-slate-500">
                    {m.direction === "inbound" ? m.from_address : m.to_address}
                  </span>
                )}
                <span className="text-xs text-slate-400">
                  {m.channel} · {new Date(m.created_at).toLocaleString()}
                  {sender && ` · ${sender.full_name}`}
                </span>
                {STATUS_BADGE(m.status)}
                {inboundUnread && (
                  <form action={markMessageRead.bind(null, m.id, true)} className="ml-auto">
                    <button className="rounded-md border border-blue-300 px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100">
                      Mark read
                    </button>
                  </form>
                )}
              </div>
              {m.body && <p className="mt-1 whitespace-pre-wrap text-slate-700">{m.body}</p>}
            </li>
          );
        })}
        {(!messages || messages.length === 0) && (
          <li className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-400">
            No messages yet.
          </li>
        )}
      </ul>
    </div>
  );
}
