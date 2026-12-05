# Adport MarCom fork manifest

This manifest keeps the customized main application reproducible without publishing a second remote. The fork remains in the local ForkLab checkout until the owner authorizes a dedicated repository and visibility.

| Field | Value |
|---|---|
| Upstream repository | `https://github.com/ynnickw/adport.git` |
| Upstream pin | `be2b4d0e37a814b817b02eb2f49314f86f6dc2e8` (`v0.19.1`, Apache-2.0) |
| Fork checkout | `D:/AI-for-Enterprise/MarCom-OS-ForkLab/adport-marcom` |
| Fork branch | `marcom-north-star` |
| Latest fork commit | `e2ba7d05` |
| Custom scope | MarCom Analytics, Commerce and Attribution routes, server-side bridge and sidebar entries |
| Required owner decision | Authorize a dedicated repository and choose private visibility before publishing the fork |

## Reproduce the fork

```powershell
git clone https://github.com/ynnickw/adport.git adport-marcom
Set-Location adport-marcom
git checkout be2b4d0e37a814b817b02eb2f49314f86f6dc2e8
git switch -c marcom-north-star
Get-ChildItem ..\MarCom-OS\docs\integrations\adport-marcom-patches\*.patch |
  Sort-Object Name | ForEach-Object { git am $_.FullName }
corepack.cmd pnpm install --frozen-lockfile
corepack.cmd pnpm --filter @adport/cloud typecheck
corepack.cmd pnpm --filter @adport/cloud build
```

The patch series is pinned under [adport-marcom-patches](adport-marcom-patches/). The upstream lockfile and license remain authoritative. Do not copy `.env.local`, Supabase state or credentials into the fork repository. Patch `0009-standalone-static-and-sharp-runtime.patch` keeps Windows standalone native image assets reproducible. Patch `0010-connection-catalog.patch` exposes native OAuth readiness and the existing server-profile Commerce paths. Patch `0011-commerce-operations-link.patch` connects Commerce cards to the existing operations route. Patch `0012-deterministic-mcp-client.patch` adds the official SDK-backed read-only MCP client.

## Runtime configuration

Copy `apps/cloud/.env.example` to an ignored `.env.local`. Configure the existing Adport Supabase local project, `ADPORT_CLOUD_BASE_URL`, and the server-side MarCom bridge values. `MARCOM_REPORTING_TENANT_MAP` maps an Adport organization ID to a MarCom tenant ID. Keep reporting tokens server-side.

The MarCom engine runs separately at `http://127.0.0.1:4173`. The Adport fork uses its own authenticated session and calls the MarCom reporting contracts server-side. No session token is put in a URL or browser storage.

## Startup and shutdown

From the fork checkout, follow `docs/cloud/local-development.md` and run `pnpm --filter @adport/cloud dev`. Stop with `Ctrl+C`. Stop only the Supabase project created for this checkout with `supabase stop`.

Start the MarCom fixture engine from the root with `python -B scripts/local_dashboard.py --port 4173`. Its disposable Docker resources are cleaned up when the process exits. Do not reset or remove another project database.

## Verification boundary

The fork build, typecheck and focused bridge tests are verified. Root SQL and fixture browser tests are verified. Authenticated cross-application Adport UAT and owner sign-off remain separate acceptance gates.
