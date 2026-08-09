import { createClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/auth";
import { getDict } from "@/lib/i18n";
import { TEMPLATE_VARIABLES } from "@/lib/messaging";
import { createTemplate, deleteTemplate, updateTemplate } from "./actions";

const input =
  "rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none";

function TemplateFields({
  defaults,
}: {
  defaults?: { name: string; channel: string; language: string; body: string };
}) {
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <input
          name="name"
          required
          placeholder="Renewal link (ES)"
          defaultValue={defaults?.name}
          className={`${input} flex-1`}
        />
        <select name="channel" defaultValue={defaults?.channel ?? "sms"} className={input}>
          <option value="sms">sms</option>
          <option value="whatsapp">whatsapp</option>
          <option value="email">email</option>
        </select>
        <select name="language" defaultValue={defaults?.language ?? "es"} className={input}>
          <option value="es">es</option>
          <option value="en">en</option>
        </select>
      </div>
      <textarea
        name="body"
        required
        rows={3}
        placeholder="Hola {{first_name}}, es hora de renovar su seguro médico para {{plan_year}}. Confirme su información aquí: {{link}} — {{agent_name}}"
        defaultValue={defaults?.body}
        className={`${input} mt-2 w-full`}
      />
    </>
  );
}

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireStaff();
  const sp = await searchParams;
  const supabase = await createClient();
  const { t } = await getDict();

  const { data: templates } = await supabase
    .from("message_templates")
    .select("*")
    .order("name");

  return (
    <div className="max-w-3xl">
      <h1 className="text-2xl font-bold">{t.templates}</h1>
      <p className="mt-1 text-sm text-slate-500">
        Variables: {TEMPLATE_VARIABLES.map((v) => `{{${v}}}`).join(", ")}
      </p>

      {typeof sp.error === "string" && (
        <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{sp.error}</p>
      )}

      <form
        action={createTemplate}
        className="mt-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <h2 className="mb-3 text-sm font-semibold text-slate-700">New template</h2>
        <TemplateFields />
        <button className="mt-3 rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          + Create
        </button>
      </form>

      <ul className="mt-6 space-y-4">
        {(templates ?? []).map((tp) => (
          <li key={tp.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <form action={updateTemplate.bind(null, tp.id)}>
              <TemplateFields defaults={tp} />
              <div className="mt-3 flex gap-2">
                <button className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
                  {t.save}
                </button>
              </div>
            </form>
            <form action={deleteTemplate.bind(null, tp.id)} className="mt-2">
              <button className="text-xs text-red-600 hover:underline">Delete</button>
            </form>
          </li>
        ))}
        {(!templates || templates.length === 0) && (
          <li className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-400">
            No templates yet. Campaigns need at least one to send links.
          </li>
        )}
      </ul>
    </div>
  );
}
