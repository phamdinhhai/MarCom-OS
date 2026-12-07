"""Application HTTP assertions against signed sessions and real RLS/RPC."""

import csv
from decimal import Decimal
from http.cookiejar import CookieJar
from io import StringIO
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, Request, build_opener, urlopen
from uuid import UUID

ROOT = Path(__file__).resolve().parents[1]


def verify(base, rest, operator, viewer, other_user, tenant, other_tenant, other_connection, admin, pending_meta):
    def send(client, path, data=None, status=200, origin=None):
        headers = {"Origin": origin or base} if data is not None else {}
        request = Request(base + path, data=data, headers=headers)
        try:
            response = client.open(request, timeout=10)
        except HTTPError as exc:
            response = exc
        with response:
            assert response.status == status, (path, response.status, status)
            return response.read().decode()

    def login(token):
        client = build_opener(HTTPCookieProcessor(CookieJar()))
        send(client, "/login", urlencode({"token": token}).encode())
        return client

    anonymous = build_opener()
    health = send(anonymous, "/healthz")
    assert json.loads(health) == {"service": "marcom-analytics", "status": "ok", "contract": "reporting-v1"}
    reporting_request = Request(base + "/reporting/summary?tenant=" + tenant + "&from=2026-12-01&to=2026-12-01&compare=1",
                                headers={"Authorization": "Bearer " + operator})
    with anonymous.open(reporting_request, timeout=10) as response:
        report = json.loads(response.read().decode())
    assert report["period"]["current"]["net_revenue"] == 470000000
    assert report["period"]["current"]["mer"] == 4.7
    assert report["period"]["previous"] is not None
    assert report["provenance"] == "CSV fixture"
    connections_request = Request(base + "/reporting/connections?tenant=" + tenant,
                                   headers={"Authorization": "Bearer " + operator})
    with anonymous.open(connections_request, timeout=10) as response:
        connection_health = json.loads(response.read().decode())
    assert connection_health["tenant"] == tenant
    meta_health = next(row for row in connection_health["connections"] if row["provider"] == "meta")
    assert meta_health["id"] == str(UUID(int=0x1001))
    assert all("auth_ref" not in row and "credentials" not in row for row in connection_health["connections"])
    wrong_token_connections = Request(base + "/reporting/connections?tenant=" + tenant,
                                      headers={"Authorization": "Bearer wrong-token"})
    try:
        anonymous.open(wrong_token_connections, timeout=10)
        raise AssertionError("connection health accepted an invalid bearer")
    except HTTPError as exc:
        assert exc.code == 403
    denied_connections = Request(base + "/reporting/connections?tenant=" + other_tenant,
                                 headers={"Authorization": "Bearer " + operator})
    try:
        anonymous.open(denied_connections, timeout=10)
        raise AssertionError("connection health scope crossed tenant")
    except HTTPError as exc:
        assert exc.code == 403
    commerce_request = Request(base + "/reporting/commerce?tenant=" + tenant + "&from=2026-12-01&to=2026-12-01",
                               headers={"Authorization": "Bearer " + operator})
    with anonymous.open(commerce_request, timeout=10) as response:
        commerce = json.loads(response.read().decode())
    assert len(commerce["orders"]) == 4 and len(commerce["returns"]) == 4
    assert any(row["external_id"] == "order-001" and row["items"][0]["itemId"] == "661" for row in commerce["orders"])
    assert commerce["totals"]["settled_revenue"] is None
    denied_commerce = Request(base + "/reporting/commerce?tenant=" + other_tenant,
                              headers={"Authorization": "Bearer " + operator})
    try:
        anonymous.open(denied_commerce, timeout=10)
        raise AssertionError("commerce reporting scope crossed tenant")
    except HTTPError as exc:
        assert exc.code == 403
    audit_request = Request(base + "/reporting/audit?tenant=" + tenant + "&connection=" + str(UUID(int=0x1001)) + "&account=123&day=2026-12-01",
                            headers={"Authorization": "Bearer " + operator})
    with anonymous.open(audit_request, timeout=20) as response:
        audit_report = json.loads(response.read().decode())
    assert audit_report["status"] in ("insufficient_data", "evaluated", "diagnostics_unavailable")
    denied = Request(base + "/reporting/summary?tenant=" + other_tenant, headers={"Authorization": "Bearer " + operator})
    try:
        anonymous.open(denied, timeout=10)
        raise AssertionError("reporting scope crossed tenant")
    except HTTPError as exc:
        assert exc.code == 403
    assert "Use an authorized" in send(anonymous, "/")
    assert "470,000,000" not in send(anonymous, "/?tenant=" + tenant)
    client = login(operator)
    health_body = json.loads(send(client, "/provider-connection-health?tenant=" + tenant + "&connection=" + str(UUID(int=0x1001))))
    assert health_body["tenant"] == tenant and health_body["connections"][0]["connection"]["provider"] == "meta"
    assert health_body["connections"][0]["assets"][0]["asset_id"] == "123"
    assert send(login(viewer), "/provider-connection-health?tenant=" + tenant, status=403)
    assert send(login(other_user), "/provider-connection-health?tenant=" + tenant, status=403)
    page = send(client, "/?day=2026-12-01&tenant=" + tenant)
    for value in ("CSV fixture", "100,000,000", "470,000,000", "4.70×", "80,000,000"):
        assert value in page, value
    assert "Provider advertising" in page and "Provider fixture" in page
    assert "Revenue and spend trend" in page and "Revenue by sales channel" in page
    chart = json.loads(page.split('id="overview-data" type="application/json">', 1)[1].split("</script>", 1)[0])
    assert chart["trends"][0]["revenue"] == 470_000_000 and chart["trends"][0]["spend"] == 100_000_000
    assert chart["revenue"] == [{"channel": "synthetic-pos", "value": 470_000_000}]
    for value in ("321000.25", "202500.125001", "125000"):
        assert value in page, value
    for view, marker in {
        "advertising": "Platform conversions", "commerce": "order-001",
        "profitability": "Contribution profit", "integrations": "Granted scopes",
        "import": "Commit valid rows", "sync": "fixture.ads", "settings": "Provisional",
    }.items():
        page = send(client, f"/?view={view}&tenant={tenant}&day=2026-12-01")
        assert marker in page, (view, marker)
        assert "private.fixture" not in page
        if view == "advertising":
            assert "Fixture Meta campaign" in page and "Google Ads" in page and "TikTok Ads" in page
        elif view == "commerce":
            for value in ("Shopee", "TikTok Shop", "KiotViet", "876543", "54321", "93000.125", "268000", "Settled amount"):
                assert value in page, value
            assert "Product activity by source" in page and "Rows with quantity" in page
            assert "Line item evidence" in page and "fixture-item-1" in page and "661" in page
        elif view == "integrations":
            assert "Read adapter ready" not in page
            assert "Fixture only · Live authorization required" in page
            assert "Provider approval pending" in page and "Sync Meta Ads fixture" in page
            assert "Last fixture sync" in page and "Last live sync" in page
        elif view == "profitability":
            assert "Net COGS" in page and "Contribution margin" in page and "17.0%" in page
    unknown = send(client, "/?day=2026-12-04&tenant=" + tenant)
    assert "470,000,000" not in unknown and "—" in unknown
    send(client, "/?tenant=" + other_tenant, status=403)
    comparison = send(client, f"/?tenant={tenant}&day=2026-12-02&compare=1")
    assert "Previous period · 2026-12-01 to 2026-12-01" in comparison and "470,000,000" in comparison
    range_page = send(client, f"/?tenant={tenant}&from=2026-12-01&day=2026-12-02")
    assert "471,000,000" in range_page and "80,000,000" not in range_page
    assert "Period totals require data for each selected day" in range_page
    export = f"/?download=csv&view=profitability&tenant={tenant}&day=2026-12-02&compare=1"
    reports = list(csv.DictReader(StringIO(send(client, export))))
    assert [row["period"] for row in reports] == ["selected", "previous"]
    assert reports[0]["contribution_profit"] == "" and reports[0]["mer"] == ""
    assert reports[1]["provenance"] == "CSV fixture" and reports[1]["currency"] == "VND"
    assert Decimal(reports[1]["spend"]) == 100_000_000
    assert Decimal(reports[1]["net_revenue"]) == 470_000_000
    assert Decimal(reports[1]["mer"]) == Decimal("4.70")
    assert Decimal(reports[1]["contribution_profit"]) == 80_000_000
    assert send(login(viewer), export) == send(client, export)
    send(anonymous, export, status=403)
    send(client, export.replace(tenant, other_tenant), status=403)
    send(client, f"/?tenant={tenant}&from=2026-12-02&day=2026-12-01", status=400)
    ads_range = send(client, f"/?tenant={tenant}&view=advertising&from=2026-12-01&day=2026-12-02")
    assert "2026-12-01" in ads_range and "2026-12-02" in ads_range
    scoped_commerce = send(client, f"/?tenant={tenant}&view=commerce&day=2026-12-01&provider=shopee&store=10")
    assert "876543" in scoped_commerce and "54321" in scoped_commerce and "93000.125" not in scoped_commerce
    empty_campaign_page = send(client, f"/?tenant={tenant}&view=advertising&day=2026-12-01&page=2")
    assert "Page 2" in empty_campaign_page and "Previous" in empty_campaign_page

    file = (ROOT / "tests" / "fixtures" / "csv" / "ads.csv").read_bytes()
    key = "?kind=ads&tenant=" + tenant
    path = "/csv/preview" + key
    assert json.loads(send(client, path, file))["valid_count"] == 3
    send(client, path, file, status=403, origin="http://example.invalid")
    update = b"date,source,account,timezone,currency,spend\n2026-12-01,synthetic-meta,act_001,Asia/Ho_Chi_Minh,VND,99000000\n"
    send(client, "/csv/preview" + key, update)
    assert "100,000,000" in send(client, "/?day=2026-12-01")
    assert json.loads(send(client, "/csv/commit" + key, update))["changed_rows"] == 1
    assert "99,000,000" in send(client, "/?day=2026-12-01")
    assert json.loads(send(client, "/csv/commit" + key, update))["changed_rows"] == 0
    assert json.loads(send(client, "/csv/commit" + key, file))["changed_rows"] == 1
    send(client, "/csv/commit?kind=ads&tenant=" + other_tenant, file, status=403)
    send(login(viewer), "/csv/commit" + key, file, status=403)
    other = login(other_user)
    page = send(other, "/?tenant=" + other_tenant)
    assert "Imported CSV" in page and "470,000,000" not in page
    assert "321000.25" not in page and "876543" not in page
    send(other, "/?tenant=" + tenant, status=403)

    fixture_form = urlencode({"tenant": tenant, "connection": str(UUID(int=0x1001))}).encode()
    sync_path = "/provider-fixture/sync"
    send(login(viewer), sync_path, fixture_form, status=403)
    send(other, sync_path, fixture_form, status=403)
    send(client, sync_path, fixture_form, status=403, origin="http://example.invalid")
    assert "Last successful sync" in send(client, sync_path, fixture_form)

    direct_path = "/provider-direct-read"
    def direct(browser, connection, asset, operation, status=200, org=tenant, origin=None, **extra):
        data = urlencode(dict(tenant=org, connection=connection, asset=asset, operation=operation, **extra)).encode()
        return json.loads(send(browser, direct_path, data, status=status, origin=origin))

    def persisted(token):
        snapshot = []
        for path, columns in (("sync_jobs", "id,updated_at"), ("provider_evidence", "external_id,ingested_at")):
            request = Request(rest + f"/{path}?select={columns}&tenant_id=eq.{tenant}&order={columns}",
                              headers={"Authorization": "Bearer " + token})
            with urlopen(request, timeout=5) as response:
                snapshot.append(json.load(response))
        return snapshot

    before = persisted(operator)
    meta = str(UUID(int=0x1001))
    shopee = str(UUID(int=0x1004))
    tiktok_shop = str(UUID(int=0x1005))
    assert direct(client, meta, "123", "test")["health"] == "Reachable"
    result = direct(client, meta, "123", "campaign", record="8877")
    assert result["provenance"] == "Provider fixture" and result["rows"][0]["id"] == "8877"
    assert direct(client, meta, "123", "performance")["rows"][0]["clicks"] is None
    campaign_report = direct(client, meta, "123", "campaign_performance")
    assert campaign_report["rows"][0]["spend"] == "72000" and campaign_report["rows"][0]["campaignId"] == "8877"
    assert campaign_report["rows"][0]["platformConversions"] is None and campaign_report["rows"][0]["cpa"] is None
    assert campaign_report["rows"][0]["ctr"] == "2.50%" and campaign_report["rows"][0]["cpc"] == "3,600.00"
    audit_body = urlencode(dict(tenant=tenant, connection=meta, account="123", day="2026-12-01")).encode()
    audit = json.loads(send(client, "/marketing-audit", audit_body))
    assert audit["provenance"] == "Provider fixture" and audit["coverage"] == 0.75
    assert audit["health_score"] is None and audit["wasted_spend"] is None
    assert json.loads(send(client, "/marketing-audit", audit_body)) == audit
    unsupported_body = urlencode(dict(tenant=tenant, connection=str(UUID(int=0x1003)),
                                      account="1001", day="2026-12-01")).encode()
    unsupported = json.loads(send(client, "/marketing-audit", unsupported_body))
    assert unsupported["status"] == "unsupported_platform"
    assert unsupported["health_score"] is None and unsupported["wasted_spend"] is None
    send(login(viewer), "/marketing-audit", audit_body, status=403)
    send(other, "/marketing-audit", audit_body, status=403)
    assert direct(client, str(UUID(int=0x1002)), "1234567890", "discover")["rows"][0]["id"] == "1234567890"
    assert direct(client, str(UUID(int=0x1003)), "1001", "discover")["rows"][0]["id"] == "1001"
    assert direct(client, str(UUID(int=0x1006)), "77", "orders")["rows"][0]["id"] == "731"
    assert direct(client, shopee, "10", "discover")["rows"][0]["region"] == "VN"
    assert direct(client, shopee, "10", "products")["rows"] == [{"id": "661", "status": "NORMAL"}]
    result = direct(client, shopee, "10", "order", record="order-001")["rows"][0]
    assert result["reportedOrderValue"] == "876543" and result["paymentRecordedAt"]
    assert all(result[key] is None for key in ("paidRevenue", "netSales", "settledRevenue"))
    result = direct(client, tiktok_shop, "fixture-shop", "discover")["rows"]
    assert result == [{"id": "fixture-shop", "name": "Fixture TikTok Shop", "region": "VN"}]
    assert direct(client, tiktok_shop, "fixture-shop", "order",
                  record="9007199254740993556")["rows"][0]["id"] == "9007199254740993556"
    assert persisted(operator) == before
    direct(login(viewer), meta, "123", "campaigns", status=403)
    direct(other, meta, "123", "campaigns", status=403)
    direct(client, meta, "not-approved", "campaigns", status=403)
    direct(client, meta, "123", "campaigns", status=403, origin="http://example.invalid")
    direct(client, meta, "123", "disconnect", status=403)

    administrator = login(admin)
    pending_page = f"/?view=integrations&tenant={other_tenant}"
    page = send(administrator, pending_page)
    assert "Read adapter ready" not in page
    assert "Not configured · No provisioned connection or owner profile" in page
    assert "Owner profile configured · Activation pending" in page
    assert "Live verification pending" in page and "Verified live" not in page
    assert "vault:synthetic-contract-only" not in page
    activation = Request(rest + "/rpc/set_integration_connection", data=json.dumps(dict(
        p_tenant_id=other_tenant, p_connection_id=pending_meta, p_asset_id="999", p_connect=True,
    )).encode(), headers={"Authorization": "Bearer " + other_user, "Content-Type": "application/json"})
    try:
        urlopen(activation, timeout=5)
    except HTTPError as error:
        assert error.code == 403
    else:
        raise AssertionError("Operator bypassed admin activation through PostgREST")
    direct(other, pending_meta, "999", "connect", status=403, org=other_tenant)
    direct(administrator, pending_meta, "999", "connect", status=403)
    assert direct(administrator, pending_meta, "999", "connect", org=other_tenant)["reload"]
    direct(administrator, pending_meta, "999", "test", status=403, org=other_tenant)
    assert "Live verification pending" in send(administrator, pending_page)
    assert direct(administrator, pending_meta, "999", "disconnect", org=other_tenant)["reload"]
    assert "Revoked" in send(administrator, pending_page)
    direct(administrator, pending_meta, "999", "connect", status=403, org=other_tenant)
    assert direct(administrator, meta, "123", "disconnect")["reload"]
    direct(client, meta, "123", "campaigns", status=403)
    send(client, sync_path, fixture_form, status=403)

    request = Request(rest + "/v_provider_ads_daily?tenant_id=eq." + tenant,
                      headers={"Authorization": "Bearer " + other_user})
    with urlopen(request, timeout=5) as response:
        assert json.load(response) == []

    payload = json.dumps(dict(p_connection_id=other_connection, p_kind="ads", p_rows=[{}])).encode()
    request = Request(rest + "/rpc/import_csv_rows", data=payload, headers={
        "Authorization": "Bearer " + operator, "Content-Type": "application/json",
    })
    try:
        urlopen(request, timeout=5)
    except HTTPError as exc:
        assert exc.code == 403
    else:
        raise AssertionError("Cross-tenant RPC write was allowed")

    send(client, "/logout", b"")
    assert "Use an authorized" in send(client, "/")
    print("PASS: 8 dashboard screens, six provider fixture displays, manual sync gates, CSV reconciliation and tenant isolation")
    print("PASS: provider direct reads without ingestion, pending activation, tenant and role denial, local disconnect")
