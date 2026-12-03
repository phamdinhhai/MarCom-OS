# ADR-0001 — Reuse first, one runtime per provider
Date: 2026-12-03. Status: Proposed.

ADR-0009 supersedes the full-application selection guidance. Keep the one-sync-owner and provider scope decisions below. [ADR-0009](0009-fork-first-internal-product.md)

Context: urgent pilot, many overlapping GitHub candidates. Decision: start with independently running Adport; validate per-provider read capabilities. Choose Get MCP Ads or official SDK when a candidate fails. Adopt SDKs for commerce. Minimal adapters and canonical schema owned by product. No full fork or premature framework. Consequences: fewer services/code to maintain; upstream interfaces can change, so pin and test. Alternatives rejected for pilot: fork several full apps, universal engine from scratch. Gate: source audit and half-day spike; record license and live evidence. Revisit if runtime cannot isolate credentials or fails reconciliation.
