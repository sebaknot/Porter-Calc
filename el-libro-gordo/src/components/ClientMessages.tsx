import { createClient } from "@/lib/supabase/server";
import { STATUS_BADGE } from "@/components/badges";
import { sendClientMessage } from "@/app/(staff)/messages/actions";

/** Message thread + composer shown on the client profile. */
export default async function ClientMessages({ clientId }: { clientId: string }) {
  const supabase = await createClient();

  const { data: messages } = await supabase
    .from("messages")
    .select("id, created_at, channel, direction, body, status, users(full_name)")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(30);

  const sendAction = sendClientMessage.bind(null, clientId);

  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold">Messages</h2>

      <form action={sendAction} className="mt-3 flex items-start gap-2">
        <select name="channel" className="rounded-md border border-slate-300 px-2 py-2 text-sm">
          <option value="sms">sms</option>
          <option value="whatsapp">whatsapp</option>
          <option value="email">email</option>
        </select>
        <textarea
          name="body"
          required
          rows={2}
          placeholder="Type a message…"
          className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
        />
        <button className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          Send
        </button>
      </form>

      <ul className="mt-3 space-y-2">
        {(messages ?? []).map((m) => {
          const sender = m.users as unknown as { full_name: string } | null;
          return (
            <li
              key={m.id}
              className={`max-w-[85%] rounded-lg border p-3 text-sm ${
                m.direction === "outbound"
                  ? "ml-auto border-blue-200 bg-blue-50"
                  : "border-slate-200 bg-white"
              }`}
            >
              {m.body && <p className="whitespace-pre-wrap">{m.body}</p>}
              <p className="mt-1 text-xs text-slate-400">
                {m.channel} · {new Date(m.created_at).toLocaleString()}
                {sender && ` · ${sender.full_name}`} {STATUS_BADGE(m.status)}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
