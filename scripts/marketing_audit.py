"""Project a Claude Ads AccountSnapshot into read-only dashboard results."""

import json
import os
import sys
from pathlib import Path


def main():
    payload = json.load(sys.stdin)
    result = {"coverage": payload["coverage"], "provenance": payload["provenance"],
              "health_score": None, "wasted_spend": None, "anomalies": [], "recommendations": []}
    snapshot = payload["snapshot"]
    if snapshot is None:
        result["status"] = "insufficient_data"
    elif snapshot["account"]["platform"] not in ("google", "meta"):
        # The pinned Claude Ads registry evaluates Tier-1 controls for Google and Meta.
        result["status"] = "unsupported_platform"
    elif not os.environ.get("MARCOM_CLAUDE_ADS_ROOT"):
        result["status"] = "diagnostics_unavailable"
    else:
        root = Path(os.environ["MARCOM_CLAUDE_ADS_ROOT"]).resolve(strict=True)
        sys.path.insert(0, str(root / "plugins" / "paid-ads"))
        from claude_ads_core.control_registry import load_control_registry
        from claude_ads_core.diagnostics import run_diagnostics
        from claude_ads_core.policy_root import resolve_policy_root

        report = run_diagnostics(snapshot, registry=load_control_registry(resolve_policy_root(root)))
        score = report.get("scoring", {}).get("health_score")
        findings = [item for item in report["findings"] if item["status"] == "fail"]
        missing = [item for item in report["findings"] if item["status"] == "unknown"]
        result.update(status="evaluated" if score is not None else "insufficient_data", health_score=score,
                      anomalies=[item["observation"] for item in findings][:8],
                      recommendations=list(dict.fromkeys(item["recommendation"] for item in findings + missing))[:6])
    print(json.dumps(result))


if __name__ == "__main__":
    main()
