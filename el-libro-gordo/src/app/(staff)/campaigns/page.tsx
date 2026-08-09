import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { createCampaign } from "./actions";

const input =
  "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none";

export default async function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaff();
  const sp = await searchParams;
  const supabase = await createClient();
  const { t } = await getDict();

  const [{ data: campaigns }, { data: pipeline }] = await Promise.all([
    supabase.from("enrollment_campaigns").select("*").order("plan_year", { ascending: false }),
    supabase.from("renewal_pipeline").select("campaign_id, stage"),
  ]);

  const counts = new Map<string, { total: number; completed: number; responded: number }>();
  for (const row of pipeline ?? []) {
    const c = counts.get(row.campaign_id) ?? { total: 0, completed: 0, responded: 0 };
    c.total++;
    if (row.stage === "completed") c.completed++;
    if (row.stage === "responded" || row.stage === "needs_changes") c.responded++;
    counts.set(row.campaign_id, c);
  }

  const currentYear = new Date().getFullYear();

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-bold">{t.campaigns}</h1>

      {typeof sp.error === "string" && (
        <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{sp.error}</p>
      )}

      <form
        action={createCampaign}
        className="mt-6 flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div>
          <label className="block text-xs font-medium text-slate-500">Name</label>
          <input name="name" required placeholder={`AEP ${currentYear + 1}`} className={input} />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Plan year</label>
          <input name="plan_year" type="number" required defaultValue={currentYear + 1} className={`${input} w-28`} />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Starts</label>
          <input name="starts_at" type="date" className={input} />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500">Ends</label>
          <input name="ends_at" type="date" className={input} />
        </div>
        <button className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          + New campaign
        </button>
      </form>

      <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2">Campaign</th>
              <th className="px-4 py-2">Plan year</th>
              <th className="px-4 py-2">Window</th>
              <th className="px-4 py-2">Households</th>
              <th className="px-4 py-2">Responded</th>
              <th className="px-4 py-2">Completed</th>
            </tr>
          </thead>
          <tbody>
            {(campaigns ?? []).map((c) => {
              const n = counts.get(c.id) ?? { total: 0, completed: 0, responded: 0 };
              return (
                <tr key={c.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50">
                  <td className="px-4 py-2">
                    <Link href={`/campaigns/${c.id}`} className="font-medium text-blue-700 hover:underline">
                      {c.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2">{c.plan_year}</td>
                  <td className="px-4 py-2 text-slate-500">
                    {c.starts_at ? new Date(c.starts_at).toLocaleDateString() : "—"} →{" "}
                    {c.ends_at ? new Date(c.ends_at).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-4 py-2">{n.total}</td>
                  <td className="px-4 py-2">{n.responded}</td>
                  <td className="px-4 py-2">{n.completed}</td>
                </tr>
              );
            })}
            {(!campaigns || campaigns.length === 0) && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                  No campaigns yet — create one above to start the renewal season.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
