/*
  Leisure Depot lead intake -> GoHighLevel inbound webhook ("LD – Lead Intake Router").
  The same file lives in leisuredepot-spa, leisuredepot-wizard and leisuredepot-pricebook; keep them identical.

  Env (Netlify -> Project configuration -> Environment variables):
    GHL_INTAKE_WEBHOOK_URL   the Router workflow's inbound webhook URL.
                             While it is unset, callers fall back to the older direct-API sync
                             (lib/ghl.mjs) where one exists, so nothing breaks before the cutover.

  Every tool sends the same payload shape (see buildPayload). The browser never sees the URL.
*/

export const CATEGORIES = ["Spas", "Furniture", "Pools", "Saunas & Cold Plunges"];

// tool id -> name stored in "LD Tool Used" (same names the older sync used) and fixed category.
// The tool id is also the default source when the page URL has no valid ?src=.
export const TOOLS = {
  "spa-tool": { name: "Spa Studio", category: "Spas" },
  "expo-page": { name: "Expo Browse", category: null }, // category comes from what they picked
  "wizard": { name: "Design Your Space", category: "Furniture" },
  "pricebook": { name: "Price Book", category: "Furniture" },
};
// Older clients (a cached page) send the display name instead of the id.
const LEGACY_TOOL = { "Spa Studio": "spa-tool", "Expo Browse": "expo-page", "Design Your Space": "wizard", "Price Book": "pricebook" };
export const toolIdFrom = (b, fallback) =>
  TOOLS[b?.tool_id] ? b.tool_id : LEGACY_TOOL[b?.tool] || fallback;

const SRC_RE = /^[a-z0-9-]{1,30}$/;
/** ?src= value if it is safe (lowercase letters, digits, hyphens, max 30), else the fallback. */
export function cleanSource(raw, fallback) {
  const v = String(raw ?? "").trim().toLowerCase();
  return SRC_RE.test(v) ? v : fallback;
}

const INTEREST_CATEGORY = [
  [/swim\s*spa|hot\s*tub|\bspas?\b/i, "Spas"],
  [/sauna|cold\s*plunge|plunge/i, "Saunas & Cold Plunges"],
  [/pool/i, "Pools"],
  [/furniture|umbrella|shade|fire/i, "Furniture"],
];
/** First interest that maps to one of the four categories, in the order given. */
export function categoryFor(interests) {
  for (const i of interests || []) {
    for (const [re, cat] of INTEREST_CATEGORY) if (re.test(String(i))) return cat;
  }
  return "";
}

const clean = (v, max = 200) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const cleanMultiline = (v, max) => String(v ?? "").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ").trim().slice(0, max);
const cleanUrl = (v, max = 500) => {
  const s = clean(v, max);
  try { const u = new URL(s); return u.protocol === "https:" || u.protocol === "http:" ? u.href.slice(0, max) : ""; }
  catch { return ""; }
};
const money = (v) => {
  const n = typeof v === "string" ? Number(v.replace(/[$,\s]/g, "")) : Number(v);
  return v !== "" && v !== null && v !== undefined && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : "";
};
const yes = (v) => v === true || v === "true" || v === "on" || v === "yes" || v === "1";

export function splitName(full = "") {
  const parts = clean(full, 120).split(/\s+/).filter(Boolean);
  return { first_name: parts.shift() || "", last_name: parts.join(" ") };
}

/**
 * Build the one payload shape every tool sends.
 * f: { name | first_name+last_name, email, phone, zip, src, interests[], quote_number, quote_link,
 *      quote_amount, summary, notes, timeline, visit_preference, sms_consent, page_url, utm_* }
 * Every key is always present ("" when empty) so the GHL field mapping stays stable.
 */
export function buildPayload(toolId, f = {}, now = new Date()) {
  const tool = TOOLS[toolId];
  if (!tool) throw new Error("unknown tool " + toolId);
  const nm = f.first_name || f.last_name
    ? { first_name: clean(f.first_name, 60), last_name: clean(f.last_name, 60) }
    : splitName(f.name);
  const interests = (Array.isArray(f.interests) ? f.interests : []).map((i) => clean(i, 40)).filter(Boolean).slice(0, 10);
  const summary = cleanMultiline(f.summary, 8000);
  const custNotes = cleanMultiline(f.notes, 2000);
  const notes = [summary, custNotes && "Customer notes: " + custNotes].filter(Boolean).join("\n\n").slice(0, 9000);
  const visit = clean(f.visit_preference, 20).toLowerCase();
  return {
    first_name: nm.first_name,
    last_name: nm.last_name,
    email: clean(f.email, 120).toLowerCase(),
    phone: clean(f.phone, 30),
    zip: clean(f.zip, 10),
    source: cleanSource(f.src, toolId),
    tool: tool.name,
    product_category: tool.category || categoryFor(interests),
    product_interests: interests.join(", "),
    quote_number: clean(f.quote_number, 60),
    quote_link: cleanUrl(f.quote_link),
    quote_amount: money(f.quote_amount),
    notes,
    timeline: clean(f.timeline, 80),
    visit_preference: visit === "in-store" || visit === "at-home" ? visit : "",
    sms_consent: yes(f.sms_consent),
    page_url: cleanUrl(f.page_url),
    utm_source: clean(f.utm_source, 100),
    utm_medium: clean(f.utm_medium, 100),
    utm_campaign: clean(f.utm_campaign, 100),
    submitted_at: now.toISOString(),
  };
}

export const intakeConfigured = () => !!process.env.GHL_INTAKE_WEBHOOK_URL;

/** POST the payload to the Router webhook. Never throws; reports { crm: "ok" | "skipped" | "fail" }. */
export async function postIntake(payload, { fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const url = process.env.GHL_INTAKE_WEBHOOK_URL;
  if (!url) return { crm: "skipped", crmError: "GHL_INTAKE_WEBHOOK_URL not set" };
  try {
    const r = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (r.ok) return { crm: "ok", via: "webhook" };
    return { crm: "fail", crmError: "Intake webhook HTTP " + r.status };
  } catch (e) {
    return { crm: "fail", crmError: "Intake webhook: " + (e?.name === "TimeoutError" ? "timed out" : e?.message || String(e)) };
  }
}
