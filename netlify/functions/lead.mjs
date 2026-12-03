// POST /api/lead — price-book quotes. Builds the shared intake payload (lib/intake.mjs) and posts it
// to the GHL "LD – Lead Intake Router" webhook (env GHL_INTAKE_WEBHOOK_URL). Same-origin only.
// Every lead is logged so nothing is lost if GHL is down (Netlify → Logs → Functions → lead).
import { buildPayload, postIntake } from "./lib/intake.mjs";

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const b = await req.json().catch(() => null);
  if (!b) return json(400, { error: "Body was not valid JSON." });
  const name = String(b.name || "").trim();
  if (!name) return json(400, { error: "Customer name is required." });
  if (!String(b.email || "").trim() && !String(b.phone || "").trim())
    return json(400, { error: "Phone or email is needed to send the quote to the CRM." });

  const interests = Array.isArray(b.interests) ? b.interests.slice(0, 10).map(String) : [];
  const payload = buildPayload("pricebook", {
    name, email: b.email, phone: b.phone,
    src: b.src,
    interests,
    quote_number: b.quoteNumber,
    quote_amount: b.total,
    summary: [b.models && `Selections: ${String(b.models).slice(0, 3000)}`, b.summary && String(b.summary)].filter(Boolean).join("\n\n"),
    notes: b.notes,
    sms_consent: b.sms_consent,
    page_url: b.page_url,
    utm_source: b.utm_source, utm_medium: b.utm_medium, utm_campaign: b.utm_campaign,
  });
  console.log("LEAD", JSON.stringify(payload));
  const res = await postIntake(payload);
  if (res.crm === "fail") console.error("LEAD CRM FAIL", res.crmError);
  return json(200, { ok: true, crm: res.crm, ...(res.crm === "fail" ? { crmError: res.crmError } : {}) });
};

export const config = { path: "/api/lead" };
