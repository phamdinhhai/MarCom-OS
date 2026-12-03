# SRC-01 source audit evidence

Date: 2026-12-03
Scope: R01-R09, R12-R14, R18-R20, R30-R32

## Commands and outcome

```text
git ls-remote https://github.com/<owner>/<repo>.git HEAD
git ls-remote https://github.com/ynnickw/adport.git 'refs/tags/*0.19.0*'
curl.exe -H 'Accept: application/vnd.github+json' https://api.github.com/repos/<owner>/<repo>/license?ref=<commit>
curl.exe -fsSL https://raw.githubusercontent.com/<owner>/<repo>/<commit>/package.json
npm.cmd install --ignore-scripts --no-audit --no-fund --save-exact adport@0.19.0
node node_modules/adport/dist/index.js --version
node node_modules/adport/dist/index.js --help
```

`git ls-remote` returned an immutable HEAD for every repository candidate below. GitHub license metadata and pinned source files were inspected without credentials. Adport `0.19.0` installed in a temporary directory and returned version `0.19.0` plus the CLI help. The peeled tag `v0.19.0^{}` matched the audited commit. The smoke test used the published npm package and exercised the CLI entry point only.

| ID | Pinned commit | License evidence | Relevant path / result | Decision |
|---|---|---|---|---|
| R01 Adport | `02c8a12cd7ec783b8a78452d154c582f0c3f8bf8` | `LICENSE`, top-level Apache-2.0 | `package.json`, CLI `accounts`/`report`; smoke pass, runtime requires Node >=22.13 | ADAPT after file-level license review |
| R02 Meta MCP | `52fa3417b0695a96409e61333ab0eb0a5a6f9a13` | `LICENSE`, `NOTICE`, Apache-2.0 | `package.json`; no auth/live smoke | FALLBACK candidate |
| R03 Google MCP | `bac137c8060fdc76dc7d5de44c715cc99c8ee8ae` | `LICENSE`, `NOTICE`, Apache-2.0 | `package.json`; no auth/live smoke | FALLBACK candidate |
| R04 TikTok MCP | `1de86b0e41e2dca9a79db3abd949a7e871238bee` | `LICENSE`, `NOTICE`, Apache-2.0 | `package.json`; no auth/live smoke | FALLBACK candidate |
| R05 Meta Business SDK | `46fb58375a4cc0858ab435e6a7cf23f9d03e2985` | `LICENSE`, Meta custom platform SDK terms, no SPDX | `package.json`; official SDK fallback, legal review required | REFERENCE pending legal review |
| R06 Google Ads Python | `6ae994bbbb751e28c3be55ad4759c6cc5298708d` | `LICENSE`, Apache-2.0 | `pyproject.toml`; Python fallback, no credential smoke | ADOPT candidate |
| R07 Google Ads TS | `e2ad5a949edf7856d454a9eae8dff1ac93e61b82` | `LICENSE`, MIT | `package.json`; community API-version review required | ADOPT candidate |
| R08 TikTok Business SDK | `f809c396520df2d7b201a9ccc5378d822b728ed3` | `LICENSE.md`, MIT | `js_sdk/package.json`; endpoint and scope review required | ADOPT candidate |
| R09 Google Ads MCP | `c4fd32e9b9dbfce0a4a119c43be3a72704fddb36` | Apache-2.0 license text | `pyproject.toml`, version `0.0.6`; P1 fallback | DEFER to provider spike |
| R12 Shopee SDK | `5fa8dafa20daaa47a1e87d4e756cf69a59b80589` | `LICENSE`, MIT | `package.json`; signing and scope smoke pending | ADOPT candidate |
| R13 Shopee MCP | `b1ea49769cc41adf44a6ba7dd7d6590d5fc30e5d` | `LICENSE`, MIT | `package.json`; auth callback review pending | ADAPT candidate |
| R14 TikTok Shop SDKs | `7d884889d2edacf9435f7aab1ad977cafd0ff4c3` | `LICENSE`, MIT | generated SDK directories; current Partner API review pending | ADAPT candidate |
| R18 KiotViet SDK | `13f873c87a29dd48b5936db156d67a7a5bc77dab` | `LICENSE`, MIT | `package.json`; account and order smoke pending | ADOPT candidate |
| R19 Sapo MCP | `65a7af8c3b1d5fd2702d834d17fb848a9e239da5` | `LICENSE`, MIT | `package.json`; private-app and tenant isolation review pending | ADAPT candidate |
| R20 Pancake docs | official docs URL returned HTTP 200 | no repository license | official API docs only, no SDK copied | REFERENCE |
| R30 n8n | `4233092c8cbe0d1fe60f5dee25627a28c1f1fbc5` | `LICENSE.md`, Sustainable Use License with `.ee` restrictions | `package.json`, version `3.5.0`; no approved internal instance | ADOPT only after commercial-use review |
| R31 Metabase | `17c8d46bb1565996aa396d8f11346a68e99efa6b` | `LICENSE.txt`, AGPL outside `enterprise`, commercial enterprise paths | private BI candidate; no instance verified | ADOPT only after license/access review |
| R32 dbt Ad Reporting | `7da04ec4caeb36e086194aa86a9c00c64a2a9d85` | Apache-2.0 | `dbt_project.yml` version `2.9.1`, account/campaign models inspected | ADAPT semantics only |

## Limitations and fallback

GitHub API tree requests for some later candidates were rate-limited with HTTP 403, so the record relies on successful `git ls-remote`, license endpoint or raw pinned file checks above. No source was copied into the application. No candidate is marked live-read verified. AUTH-01 is blocked by missing authorized accounts and credentials. CSV-01 is the active fallback.
