import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth";
import { STATUS_BADGE } from "@/components/badges";
import { providerConfigured } from "@/lib/messaging";
import {
  addAllHouseholds,
  sendCampaignLinks,
  setPipelineStage,
  togglePipelinePriority,
} from "../actions";

const STAGES = [
  "not_contacted",
  "contacted",
  "link_sent",
  "responded",
  "needs_changes",
  "completed",
  "unresponsive",
] as const;

export default async function CampaignDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaff();
  const { id } = await params;
  const sp = await searchParams;
  const supabase = await createClient();

  const { data: campaign } = await supabase
    .from("enrollment_campaigns")
    .select("*")
    .eq("id", id)
    .single();
  if (!campaign) notFound();

  const [{ data: rows }, { data: templates }] = await Promise.all([
    supabase
      .from("renewal_pipeline")
      .select(
        "id, household_id, stage, last_contact_at, auto_reminder_count, priority, households(household_name, preferred_channel, preferred_language)"
      )
      .eq("campaign_id", id)
      .order("priority", { ascending: false })
      .order("stage"),
    supabase
      .from("message_templates")
      .select("id, name, channel, language")
      .order("name"),
  ]);

  const stageCounts = new Map<string, number>();
  for (const r of rows ?? []) stageCounts.set(r.stage, (stageCounts.get(r.stage) ?? 0) + 1);

  const smsReady = providerConfigured("sms");
  const waReady = providerConfigured("whatsapp");

  return (
    <div className="max-w-5xl">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">{campaign.name}</h1>
          <p className="mt-1 text-sm text-slate-500">
            Plan year {campaign.plan_year}
            {campaign.starts_at && ` · ${new Date(campaign.starts_at).toLocaleDateString()}`}
            {campaign.ends_at && ` → ${new Date(campaign.ends_at).toLocaleDateString()}`}
          </p>
        </div>
        <form action={addAllHouseholds.bind(null, id)}>
          <button className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium hover:bg-slate-50">
            + Add all households
          </button>
        </form>
      </div>

      {typeof sp.error === "string" && (
        <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{sp.error}</p>
      )}
      {typeof sp.result === "string" && (
        <p className="mt-3 rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">
          Links sent: {sp.result}
        </p>
      )}

      <div className="mt-6 flex flex-wrap gap-2">
        {STAGES.map((s) => (
          <span key={s} className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm">
            {STATUS_BADGE(s)}
            <span className="font-semibold">{stageCounts.get(s) ?? 0}</span>
          </span>
        ))}
      </div>

      <form
        action={sendCampaignLinks.bind(null, id)}
        className="mt-6 flex flex-wrap items-end gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4"
      >
        <div>
          <label className="block text-xs font-medium text-slate-600">Template</label>
          <select name="template_id" required className="rounded-md border border-slate-300 px-2 py-2 text-sm">
            {(templates ?? []).map((tp) => (
              <option key={tp.id} value={tp.id}>
                {tp.name} ({tp.channel}/{tp.language})
              </option>
            ))}
          </select>
        </div>
        <fieldset className="flex items-center gap-3 text-sm text-slate-700">
          <legend className="text-xs font-medium text-slate-600">Send to stages</legend>
          {(["not_contacted", "contacted", "link_sent"] as const).map((s) => (
            <label key={s} className="flex items-center gap-1">
              <input type="checkbox" name="stages" value={s} defaultChecked={s === "not_contacted"} />
              {s.replace(/_/g, " ")}
            </label>
          ))}
        </fieldset>
        <button
          className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          disabled={!templates || templates.length === 0}
        >
          Send verification links
        </button>
        <p className="w-full text-xs text-slate-500">
          {templates && templates.length > 0
            ? `Creates a magic link per household and sends it via the household's preferred channel. Re-sending to "link sent" counts as a reminder. ${
                smsReady ? "SMS ready." : "SMS not configured — messages will be logged only."
              } ${waReady ? "WhatsApp ready." : "WhatsApp not configured — falls back to logged."}`
            : "Create a message template first (Templates page) to send links."}
        </p>
      </form>

      <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Household</th>
              <th className="px-4 py-2">Stage</th>
              <th className="px-4 py-2">Last contact</th>
              <th className="px-4 py-2">Reminders</th>
              <th className="px-4 py-2">Channel</th>
              <th className="px-4 py-2">Priority</th>
            </tr>
          </thead>
          <tbody>
            {(rows ?? []).map((r) => {
              const h = r.households as unknown as {
                household_name: string;
                preferred_channel: string | null;
                preferred_language: string;
              };
              return (
                <tr key={r.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                  <td className="px-4 py-2">
                    <Link
                      href={`/households/${r.household_id}`}
                      className="font-medium text-blue-700 hover:underline"
                    >
                      {h.household_name}
                    </Link>
                  </td>
                  <td className="px-4 py-2">
                    <form action={setPipelineStage.bind(null, r.id, id)} className="flex items-center gap-1">
                      <select
                        name="stage"
                        defaultValue={r.stage}
                        className="rounded-md border border-slate-300 px-1.5 py-1 text-xs"
                      >
                        {STAGES.map((s) => (
                          <option key={s} value={s}>
                            {s.replace(/_/g, " ")}
                          </option>
                        ))}
                      </select>
                      <button className="rounded-md border border-slate-300 px-1.5 py-1 text-xs hover:bg-slate-100">
                        Set
                      </button>
                    </form>
                  </td>
                  <td className="px-4 py-2 text-slate-500">
                    {r.last_contact_at ? new Date(r.last_contact_at).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-4 py-2">{r.auto_reminder_count}</td>
                  <td className="px-4 py-2 text-slate-500">
                    {h.preferred_channel ?? "sms"} / {h.preferred_language}
                  </td>
                  <td className="px-4 py-2">
                    <form action={togglePipelinePriority.bind(null, r.id, id, !r.priority)}>
                      <button
                        className={`text-lg ${r.priority ? "" : "opacity-30 grayscale"}`}
                        title={r.priority ? "Unmark priority" : "Mark priority"}
                      >
                        ⭐
                      </button>
                    </form>
                  </td>
                </tr>
              );
            })}
            {(!rows || rows.length === 0) && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                  No households in this campaign yet — use “Add all households”.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
