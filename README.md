# Leisure Depot — Price Book

Internal rep tool: search Lloyd Flanders, Casual Comfort, Telescope and Frankford, build a quote with up to 20% discount, and send it.

- **Prices** come from the published Google Sheet (see `CONFIG` in `index.html`). Update the sheet, not this repo.
- **Send** posts the quote to this site's own `/api/lead` function (`netlify/functions/lead.mjs`), which sends the shared Leisure Depot lead payload (`netlify/functions/lib/intake.mjs`, identical in all three tool repos) to the GHL "LD – Lead Intake Router" inbound webhook, then opens the customer email.
- **Env var:** `GHL_INTAKE_WEBHOOK_URL` (Netlify → Project configuration → Environment variables). Until it is set, the CRM step reports "CRM not connected yet."
- **Source:** defaults to `pricebook`; a safe `?src=` on the URL (e.g. `?src=expo`) wins. The rep ticks "Customer agreed to texts" only if the customer said yes.
- Deploys from `main` on Netlify (project `leisuredepot-pricebook`), no build step; functions in `netlify/functions`.
