import io
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "apps" / "web"), str(ROOT / "scripts")]

from v5_reporting import export_v5_csv, export_v5_xlsx
from v81_kpi import attach_kpis, evaluate_kpi


@pytest.mark.parametrize(("metric", "unit", "cases"), [
    ("pl_pct", "fraction", [("0.279999", "GOOD"), ("0.28", "WARNING"), ("0.30", "WARNING"), ("0.300001", "BAD")]),
    ("pl_pct", "percentage", [("27.9999", "GOOD"), (28, "WARNING"), (30, "WARNING"), ("30.0001", "BAD")]),
    ("cost_per_c2b", "VND", [(69_999, "GOOD"), (70_000, "WARNING"), (90_000, "WARNING"), (90_001, "BAD")]),
    ("cost_per_c3", "VND", [(179_999, "GOOD"), (180_000, "WARNING"), (200_000, "WARNING"), (200_001, "BAD")]),
])
def test_kpi_exact_inclusive_boundaries(metric, unit, cases):
    for value, expected in cases:
        result = evaluate_kpi(metric, value, unit=unit, denominator=1000, covered=True)
        assert result["status"] == expected


def test_kpi_null_zero_and_population_coverage():
    def classify(value=0, denominator=0, **overrides):
        return evaluate_kpi("cost_per_c3", value, unit="VND", denominator=denominator,
                            **{"spend": 1, "covered": True, **overrides})

    assert classify()["status"] == "UNAVAILABLE"
    assert classify()["warning"] == "NO_CONTACTS"
    assert classify(covered=False)["warning"] is None
    assert classify(covered=False)["status"] == "INSUFFICIENT_DATA"
    assert classify(denominator=None)["status"] == "UNAVAILABLE"
    assert classify(denominator=1, applicable=False)["status"] == "NOT_APPLICABLE"
    assert classify(float("nan"), denominator=1)["status"] == "UNAVAILABLE"
    assert classify(-1, denominator=1)["status"] == "UNAVAILABLE"
    assert classify(0, denominator=1, spend=0)["status"] == "GOOD"
    assert evaluate_kpi("pl_pct", 10, unit="VND", denominator=1, covered=True)["status"] == "UNAVAILABLE"


def test_scoped_kpi_precedence_and_effective_window():
    def policy(ident, **values):
        return {"id": ident, "kpi_code": "pl_pct", "unit": "%", "comparison_op": "lte",
                "target_value": 25, "warning_max": 26, "effective_from": "2026-12-01", **values}

    current = {"from": "2026-12-05", "to": "2026-12-10"}
    matched = policy("scoped", platform="meta", product_code="kaiwa", target_value=31, warning_max=32)
    policies = [policy("legacy", warning_max=None), policy("global"), matched,
                policy("provisional", platform="meta", is_provisional=True), policy("unmatched", platform="tiktok")]

    def classify(scope=None, dates=current, targets=policies):
        return evaluate_kpi("pl_pct", 0.30, unit="fraction", denominator=1, covered=True,
                            date_range=dates, scope=scope, policies=targets)

    assert classify()["status"] == "BAD"
    assert classify({"platform": "meta", "product_code": "kaiwa"})["policyId"] == "scoped"
    assert classify({"platform": "meta", "product_code": "kaiwa"})["status"] == "GOOD"
    assert classify(dates={"from": "2026-11-05", "to": "2026-11-30"})["policyId"] == "edura_v81"
    assert classify(dates={"from": "2026-11-30", "to": "2026-12-05"})["status"] == "INSUFFICIENT_DATA"
    assert classify(targets=[policy("a"), policy("b")])["status"] == "INSUFFICIENT_DATA"


def test_export_consumes_same_evaluations_and_keeps_numeric_cells():
    row = attach_kpis({"name": "Ad A", "pl_pct": 0.3, "c3": 1, "c2b": 12,
                       "cost_per_c3": 200_000.01, "cost_per_c2b": 1_001, "collected_revenue": 2,
                       "report_date": "2026-12-12", "entity_id": 123456789012345678}, coverage=True)
    cols = ["name", "pl_pct", "cost_per_c3", "cost_per_c2b", "report_date", "entity_id"]
    report = {"rows": [row]}
    xml_ns = {"s": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    assert "200000.01" in export_v5_csv(report, cols).decode("utf-8-sig")
    with zipfile.ZipFile(io.BytesIO(export_v5_xlsx(report, cols))) as xlsx:
        sheet = ElementTree.fromstring(xlsx.read("xl/worksheets/sheet1.xml"))
        styles = ElementTree.fromstring(xlsx.read("xl/styles.xml"))
        xfs = styles.find("s:cellXfs", xml_ns)
        fills = styles.find("s:fills", xml_ns)
        for col, value, bg in [("B", "0.3", "FFFFF3CD"), ("C", "200000.01", "FFFDE8E7"), ("D", "1001", "FFE5F4EA")]:
            cell = sheet.find(f".//s:c[@r='{col}2']", xml_ns)
            assert cell.findtext("s:v", namespaces=xml_ns) == value
            assert cell.get("t") is None
            fill = fills[int(xfs[int(cell.get("s"))].get("fillId"))]
            assert fill.find(".//s:fgColor", xml_ns).get("rgb") == bg
        report_day = sheet.find(".//s:c[@r='E2']", xml_ns)
        assert xfs[int(report_day.get("s"))].get("numFmtId") == "166"
        assert sheet.findtext(".//s:c[@r='F2']/s:is/s:t", namespaces=xml_ns) == "123456789012345678"
        assert "Vượt ngưỡng" in xlsx.read("xl/worksheets/sheet2.xml").decode()
