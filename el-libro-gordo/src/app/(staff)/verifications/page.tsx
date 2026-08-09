import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth";
import { markResponseReviewed } from "./actions";

type Change = { from: unknown; to: unknown };
type Changes = {
  household?: Record<string, Change>;
  members?: Record<string, Record<string, Change>>;
};

function fmt(v: unknown): string {
  return v == null || v === "" ? "—" : String(v);
}

function DiffRows({ label, changes }: { label: string; changes: Record<string, Change> }) {
  return (
    <>
      {Object.entries(changes).map(([field, c]) => (
        <tr key={`${label}-${field}`} className="border-b border-slate-100 last:border-0">
          <td className="px-3 py-1.5 text-slate-500">{label}</td>
          <td className="px-3 py-1.5">{field.replace(/_/g, " ")}</td>
          <td className="px-3 py-1.5 text-red-600 line-through">{fmt(c.from)}</td>
          <td className="px-3 py-1.5 font-medium text-green-700">{fmt(c.to)}</td>
        </tr>
      ))}
    </>
  );
}

export default async function VerificationsPage() {
  await requireStaff();
  const supabase = await createClient();

  const { data: responses } = await supabase
    .from("verification_responses")
    .select(
      "id, submitted_at, confirmed_no_changes, changes, reviewed, client_ip, household_id, households(household_name), verification_links(purpose)"
    )
    .order("reviewed", { ascending: true })
    .order("submitted_at", { ascending: false })
    .limit(50);

  // Member names for readable diffs.
  const memberIds = new Set<string>();
  for (const r of responses ?? []) {
    const ch = r.changes as Changes | null;
    if (ch?.members) Object.keys(ch.members).forEach((id) => memberIds.add(id));
  }
  const { data: memberRows } = memberIds.size
    ? await supabase
        .from("clients")
        .select("id, first_name, last_name")
        .in("id", [...memberIds])
    : { data: [] as { id: string; first_name: string; last_name: string }[] };
  const memberName = new Map(
    (memberRows ?? []).map((m) => [m.id, `${m.first_name} ${m.last_name}`])
  );

  return (
    <div className="max-w-4xl">
      <h1 className="text-2xl font-bold">Verification responses</h1>
      <p className="mt-1 text-sm text-slate-500">
        Everything clients submit through their magic links, newest first. Apply any
        changes to the client record, then mark the response reviewed.
      </p>

      <ul className="mt-6 space-y-4">
        {(responses ?? []).map((r) => {
          const household = r.households as unknown as { household_name: string } | null;
          const link = r.verification_links as unknown as { purpose: string } | null;
          const changes = r.changes as Changes | null;
          return (
            <li
              key={r.id}
              className={`rounded-xl border p-4 shadow-sm ${
                r.reviewed ? "border-slate-200 bg-slate-50" : "border-blue-200 bg-white"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Link
                    href={`/households/${r.household_id}`}
                    className="font-semibold text-blue-700 hover:underline"
                  >
                    {household?.household_name ?? "Household"}
                  </Link>
                  <span className="ml-2 text-xs text-slate-400">
                    {link?.purpose.replace(/_/g, " ")} ·{" "}
                    {new Date(r.submitted_at).toLocaleString()}
                    {r.client_ip ? ` · ${r.client_ip}` : ""}
                  </span>
                </div>
                {r.reviewed ? (
                  <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
                    reviewed
                  </span>
                ) : (
                  <form action={markResponseReviewed.bind(null, r.id)}>
                    <button className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700">
                      Mark reviewed
                    </button>
                  </form>
                )}
              </div>

              {r.confirmed_no_changes ? (
                <p className="mt-2 text-sm text-green-700">
                  ✅ Client confirmed everything is up to date.
                </p>
              ) : (
                <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-1.5">Who</th>
                        <th className="px-3 py-1.5">Field</th>
                        <th className="px-3 py-1.5">Before</th>
                        <th className="px-3 py-1.5">After</th>
                      </tr>
                    </thead>
                    <tbody>
                      {changes?.household && (
                        <DiffRows label="Household" changes={changes.household} />
                      )}
                      {changes?.members &&
                        Object.entries(changes.members).map(([id, ch]) => (
                          <DiffRows
                            key={id}
                            label={memberName.get(id) ?? "Member"}
                            changes={ch}
                          />
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </li>
          );
        })}
        {(!responses || responses.length === 0) && (
          <li className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-400">
            No responses yet. Generate a verification link from a household page.
          </li>
        )}
      </ul>
    </div>
  );
}
