# ADR-0005 — Local dashboard and provisional pilot defaults

Date 2026-12-03. Status accepted for the local slice. Production rollout and the pilot revenue policy await owner confirmation.

Adopt Bootstrap 5.3.8 CSS for forms, tables and responsive components. Serve a compact dashboard from Python on loopback and reuse Supabase RLS, PostgREST, the SQL reporting views and the existing CSV parser. Tabler and AdminLTE were considered as full dashboard templates. Bootstrap covers the current component needs with one CSS asset. Metabase remains a separate private BI decision. [Source and license review](../evidence/P0-002.md)

A local operator uses a short-lived Supabase user session. The dashboard keeps the bearer token in process memory and sends the browser an HttpOnly, SameSite=Strict session cookie. The signed user session and PostgreSQL RLS enforce tenant authorization on every read and CSV commit. The disposable launcher seeds a fixture-only session and stays on loopback. Approval of a shared deployment, externally accessible URL or provider write-back is a separate release gate.

New organizations default to VND and Asia/Ho_Chi_Minh. Existing organization settings are preserved. A CSV connection can be explicitly provisioned as fixture data. Actual imported exports keep the `Imported CSV` label. Provider connections awaiting verification display their status and never promote CSV data to live.

Net revenue includes eligible paid orders and subtracts known cumulative refunds. Cancelled orders do not enter the total. MER uses aligned first-party net revenue and advertising spend. Currency conversion, recognition and treatment of shipping/fees outside the CSV contract require owner confirmation. Contribution profit is a management metric. The Ads view presents platform conversion value separately. First-party attribution remains unknown until evidence-based order attribution exists.

Reuse Adport's published Meta read module and the Shopee SDK. Native provider output stays outside CSV-only reporting until a verified canonical writer and reconciliation policy exist.
