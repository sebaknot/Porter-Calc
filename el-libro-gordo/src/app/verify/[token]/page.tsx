import Link from "next/link";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  CONSENT_TEXT,
  getLinkByToken,
  isVerifiedCookieValid,
  linkBlockedReason,
  verifiedCookieName,
} from "@/lib/verification";
import { submitVerification, verifyDob } from "./actions";

const TEXT = {
  en: {
    title: "Verify your information",
    intro:
      "Your insurance agent asked you to review the information we have on file for your household. It only takes a minute.",
    dobPrompt: "To protect your privacy, enter the date of birth of anyone in your household:",
    dobError: "That date of birth doesn't match our records. Please try again.",
    continue: "Continue",
    household: "Household information",
    members: "Household members",
    street: "Street address",
    city: "City",
    state: "State",
    zip: "ZIP code",
    income: "Annual household income (USD)",
    size: "People in household",
    firstName: "First name",
    lastName: "Last name",
    dob: "Date of birth",
    phone: "Phone",
    whatsapp: "WhatsApp",
    email: "Email",
    reviewHint:
      "Review each field. If something changed (new address, income, phone…), correct it here. If everything is correct, just check the consent box and submit.",
    consentError: "Please check the consent box to submit.",
    saveError: "Something went wrong saving your answers. Please try again.",
    submit: "Submit",
    thanksTitle: "Thank you!",
    thanks: "Your information was sent to your agent. You can close this page.",
    expired: "This link has expired. Please contact your agent for a new one.",
    locked:
      "This link was locked after too many incorrect attempts. Please contact your agent.",
    used: "This link was already used. Please contact your agent if you need to make another change.",
    language: "Español",
  },
  es: {
    title: "Verifique su información",
    intro:
      "Su agente de seguros le pidió revisar la información que tenemos registrada de su hogar. Solo toma un minuto.",
    dobPrompt:
      "Para proteger su privacidad, ingrese la fecha de nacimiento de cualquier persona de su hogar:",
    dobError: "Esa fecha de nacimiento no coincide con nuestros registros. Intente de nuevo.",
    continue: "Continuar",
    household: "Información del hogar",
    members: "Miembros del hogar",
    street: "Dirección",
    city: "Ciudad",
    state: "Estado",
    zip: "Código postal",
    income: "Ingreso anual del hogar (USD)",
    size: "Personas en el hogar",
    firstName: "Nombre",
    lastName: "Apellido",
    dob: "Fecha de nacimiento",
    phone: "Teléfono",
    whatsapp: "WhatsApp",
    email: "Correo electrónico",
    reviewHint:
      "Revise cada campo. Si algo cambió (nueva dirección, ingreso, teléfono…), corríjalo aquí. Si todo está correcto, solo marque la casilla de consentimiento y envíe.",
    consentError: "Marque la casilla de consentimiento para enviar.",
    saveError: "Ocurrió un error al guardar sus respuestas. Intente de nuevo.",
    submit: "Enviar",
    thanksTitle: "¡Gracias!",
    thanks: "Su información fue enviada a su agente. Puede cerrar esta página.",
    expired: "Este enlace ha vencido. Comuníquese con su agente para recibir uno nuevo.",
    locked:
      "Este enlace se bloqueó después de demasiados intentos incorrectos. Comuníquese con su agente.",
    used: "Este enlace ya fue utilizado. Comuníquese con su agente si necesita hacer otro cambio.",
    language: "English",
  },
} as const;

const input =
  "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none";
const label = "block text-xs font-medium text-slate-500";

function Shell({
  children,
  langToggleHref,
  toggleLabel,
}: {
  children: React.ReactNode;
  langToggleHref: string;
  toggleLabel: string;
}) {
  return (
    <div className="min-h-screen bg-slate-100 px-4 py-8">
      <div className="mx-auto max-w-2xl">
        <div className="mb-3 flex justify-end">
          <Link href={langToggleHref} className="text-sm text-blue-700 hover:underline">
            🌐 {toggleLabel}
          </Link>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          {children}
        </div>
      </div>
    </div>
  );
}

export default async function VerifyPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const sp = await searchParams;
  const link = await getLinkByToken(token);

  const admin = createAdminClient();
  const household = link
    ? (
        await admin
          .from("households")
          .select(
            "id, household_name, address_street, address_city, address_state, address_zip, annual_income, household_size, preferred_language"
          )
          .eq("id", link.household_id)
          .single()
      ).data
    : null;

  const lang: "en" | "es" =
    sp.lang === "en" || sp.lang === "es"
      ? sp.lang
      : household?.preferred_language === "en"
        ? "en"
        : "es";
  const t = TEXT[lang];
  const other = lang === "es" ? "en" : "es";
  const toggleHref = `/verify/${token}?lang=${other}${sp.submitted ? "&submitted=1" : ""}`;

  const shellProps = { langToggleHref: toggleHref, toggleLabel: TEXT[lang].language };

  if (sp.submitted === "1") {
    return (
      <Shell {...shellProps}>
        <h1 className="text-2xl font-bold">✅ {t.thanksTitle}</h1>
        <p className="mt-3 text-slate-600">{t.thanks}</p>
      </Shell>
    );
  }

  const blocked = !link || !household ? "expired" : linkBlockedReason(link);
  if (!link || !household || blocked) {
    const msg = blocked === "locked" ? t.locked : blocked === "used" ? t.used : t.expired;
    return (
      <Shell {...shellProps}>
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <p className="mt-3 text-slate-600">{msg}</p>
      </Shell>
    );
  }

  const store = await cookies();
  const verified = isVerifiedCookieValid(
    link.id,
    store.get(verifiedCookieName(link.id))?.value
  );

  if (!verified) {
    const dobAction = verifyDob.bind(null, token);
    return (
      <Shell {...shellProps}>
        <h1 className="text-2xl font-bold">{t.title}</h1>
        <p className="mt-3 text-slate-600">{t.intro}</p>
        <form action={dobAction} className="mt-6 space-y-4">
          <input type="hidden" name="lang" value={lang} />
          <div>
            <label className={label} htmlFor="dob">
              {t.dobPrompt}
            </label>
            <input id="dob" type="date" name="dob" required className={`${input} mt-1`} />
          </div>
          {sp.error === "dob" && <p className="text-sm text-red-600">{t.dobError}</p>}
          <button className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700">
            {t.continue}
          </button>
        </form>
      </Shell>
    );
  }

  const { data: members } = await admin
    .from("clients")
    .select("id, first_name, last_name, dob, phone, whatsapp_phone, email, is_primary")
    .eq("household_id", link.household_id)
    .order("is_primary", { ascending: false })
    .order("dob");

  const submitAction = submitVerification.bind(null, token);

  return (
    <Shell {...shellProps}>
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p className="mt-3 text-sm text-slate-600">{t.reviewHint}</p>

      <form action={submitAction} className="mt-6 space-y-8">
        <input type="hidden" name="lang" value={lang} />

        <section>
          <h2 className="text-lg font-semibold">{t.household}</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className={label}>{t.street}</label>
              <input name="h_address_street" defaultValue={household.address_street ?? ""} className={input} />
            </div>
            <div>
              <label className={label}>{t.city}</label>
              <input name="h_address_city" defaultValue={household.address_city ?? ""} className={input} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={label}>{t.state}</label>
                <input name="h_address_state" maxLength={2} defaultValue={household.address_state ?? ""} className={input} />
              </div>
              <div>
                <label className={label}>{t.zip}</label>
                <input name="h_address_zip" maxLength={10} defaultValue={household.address_zip ?? ""} className={input} />
              </div>
            </div>
            <div>
              <label className={label}>{t.income}</label>
              <input name="h_annual_income" type="number" min="0" step="1" defaultValue={household.annual_income ?? ""} className={input} />
            </div>
            <div>
              <label className={label}>{t.size}</label>
              <input name="h_household_size" type="number" min="1" step="1" defaultValue={household.household_size ?? ""} className={input} />
            </div>
          </div>
        </section>

        <section>
          <h2 className="text-lg font-semibold">{t.members}</h2>
          <div className="mt-3 space-y-4">
            {(members ?? []).map((m) => (
              <fieldset key={m.id} className="rounded-xl border border-slate-200 p-4">
                <legend className="px-1 text-sm font-medium text-slate-700">
                  {m.first_name} {m.last_name}
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className={label}>{t.firstName}</label>
                    <input name={`m_${m.id}_first_name`} defaultValue={m.first_name} className={input} />
                  </div>
                  <div>
                    <label className={label}>{t.lastName}</label>
                    <input name={`m_${m.id}_last_name`} defaultValue={m.last_name} className={input} />
                  </div>
                  <div>
                    <label className={label}>{t.dob}</label>
                    <input name={`m_${m.id}_dob`} type="date" defaultValue={m.dob ?? ""} className={input} />
                  </div>
                  <div>
                    <label className={label}>{t.phone}</label>
                    <input name={`m_${m.id}_phone`} defaultValue={m.phone ?? ""} className={input} />
                  </div>
                  <div>
                    <label className={label}>{t.whatsapp}</label>
                    <input name={`m_${m.id}_whatsapp_phone`} defaultValue={m.whatsapp_phone ?? ""} className={input} />
                  </div>
                  <div>
                    <label className={label}>{t.email}</label>
                    <input name={`m_${m.id}_email`} type="email" defaultValue={m.email ?? ""} className={input} />
                  </div>
                </div>
              </fieldset>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-blue-200 bg-blue-50 p-4">
          <label className="flex items-start gap-3 text-sm text-slate-700">
            <input type="checkbox" name="consent" className="mt-1" required />
            <span>{CONSENT_TEXT[lang]}</span>
          </label>
        </section>

        {sp.error === "consent" && <p className="text-sm text-red-600">{t.consentError}</p>}
        {sp.error === "save" && <p className="text-sm text-red-600">{t.saveError}</p>}

        <button className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700">
          {t.submit}
        </button>
      </form>
    </Shell>
  );
}
