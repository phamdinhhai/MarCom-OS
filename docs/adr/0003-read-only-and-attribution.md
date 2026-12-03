# ADR-0003 — Read-only by default, trustworthy revenue
Date: 2026-12-03. Status: Proposed architecture; safety constraints mandatory.

Decision: no live writes in pilot. Separate approval gateway and scoped worker for later mutation; evidence-based attribution, platform metrics separated from actual paid/eligible sales; unknown preserved. Consequences: reduced financial and data risks; some features unavailable until rights and tests pass. Reject AI-direct mutation or synthetic conversions. Revisit individual operation after T12/T13 and owner approval, not globally.
