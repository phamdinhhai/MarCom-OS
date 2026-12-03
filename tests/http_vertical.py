"""Application HTTP assertions against signed sessions and real RLS/RPC."""

from http.cookiejar import CookieJar
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPCookieProcessor, Request, build_opener, urlopen

ROOT = Path(__file__).resolve().parents[1]


def verify(base, rest, operator, viewer, other_user, tenant, other_tenant, other_connection):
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
    assert "Use an authorized" in send(anonymous, "/")
    assert "470,000,000" not in send(anonymous, "/?tenant=" + tenant)
    client = login(operator)
    page = send(client, "/?day=2026-12-01&tenant=" + tenant)
    for value in ("CSV fixture", "100,000,000", "470,000,000", "4.70×", "80,000,000"):
        assert value in page, value
    for view, marker in {
        "advertising": "Platform conversions", "commerce": "order-001",
        "profitability": "Contribution profit", "integrations": "Granted scopes",
        "import": "Commit valid rows", "sync": "fixture.ads", "settings": "Provisional",
    }.items():
        page = send(client, f"/?view={view}&tenant={tenant}&day=2026-12-01")
        assert marker in page, (view, marker)
        assert "private.fixture" not in page
    unknown = send(client, "/?day=2026-12-04&tenant=" + tenant)
    assert "470,000,000" not in unknown and "—" in unknown
    send(client, "/?tenant=" + other_tenant, status=403)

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
    send(other, "/?tenant=" + tenant, status=403)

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
    print("PASS: 8 dashboard screens, SQL reconciliation, import preview/commit/replay, signed-role and tenant isolation")
