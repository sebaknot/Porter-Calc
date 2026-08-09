import { createClient } from "@/lib/supabase/server";
import { appBaseUrl, DEFAULT_LINK_EXPIRY_DAYS, LINK_COLUMNS } from "@/lib/verification";
import { STATUS_BADGE } from "@/components/badges";
import CopyButton from "@/components/CopyButton";
import {
  createVerificationLink,
  revokeVerificationLink,
} from "@/app/(staff)/verifications/actions";

/** Staff-facing section on the household page: generate, copy, revoke links. */
export default async function VerificationLinks({ householdId }: { householdId: string }) {
  const supabase = await createClient();
  const base = await appBaseUrl();

  const { data: links } = await supabase
    .from("verification_links")
    .select(LINK_COLUMNS)
    .eq("household_id", householdId)
    .order("created_at", { ascending: false })
    .limit(10);

  const createAction = createVerificationLink.bind(null, householdId);

  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold">Verification links</h2>

      <form action={createAction} className="mt-3 flex flex-wrap items-center gap-2">
        <select name="purpose" className="rounded-md border border-slate-300 px-2 py-2 text-sm">
          <option value="renewal">renewal</option>
          <option value="income_update">income update</option>
          <option value="new_client_intake">new client intake</option>
        </select>
        <label className="flex items-center gap-1 text-sm text-slate-600">
          expires in
          <input
            name="expires_days"
            type="number"
            min="1"
            max="60"
            defaultValue={DEFAULT_LINK_EXPIRY_DAYS}
            className="w-16 rounded-md border border-slate-300 px-2 py-2 text-sm"
          />
          days
        </label>
        <button className="rounded-md bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          + New link
        </button>
      </form>

      {links && links.length > 0 && (
        <ul className="mt-3 space-y-2">
          {links.map((l) => {
            const url = `${base}/verify/${l.token}`;
            const active = l.status === "active" && new Date(l.expires_at) > new Date();
            return (
              <li
                key={l.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3 text-sm"
              >
                {STATUS_BADGE(active ? l.status : l.status === "active" ? "expired" : l.status)}
                <span className="text-xs text-slate-500">
                  {l.purpose.replace(/_/g, " ")} · {l.use_count}/{l.max_uses} uses · expires{" "}
                  {new Date(l.expires_at).toLocaleDateString()}
                </span>
                <input
                  readOnly
                  value={url}
                  className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-600"
                />
                <CopyButton text={url} />
                {active && (
                  <form action={revokeVerificationLink.bind(null, l.id, householdId)}>
                    <button className="rounded-md border border-red-200 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50">
                      Revoke
                    </button>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
