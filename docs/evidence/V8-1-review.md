# V8.1 — Tiếp nối Codex và evidence QA cục bộ

**2026-12-12 · `V81-01` · IN_PROGRESS**. Scope: working tree V8.1 tiếp nối phiên Codex `Inspect MarCom OS workspace`, nền `a5418ac`, không phải bản đã deploy. Dùng ứng dụng Adport đã adopt (R01, [source audit](../integrations/SOURCE_AUDIT.md)) và engine hiện hữu; không thêm upstream hoặc dịch vụ. Workbook nguồn và artifact có thể chứa PII không thuộc bộ evidence này.

## Acceptance đang kiểm tra

- Không suy diễn giao dịch trả đủ học phí từ snapshot L8; phân biệt thu dương, đóng một phần và trả đủ; không tự điền ngày mốc hay các cấp trước đó. Thiếu dữ liệu chi tiêu là unknown, không phải 0.
- Overview/BI/Ads cùng phạm vi phân tích và khoảng thời gian hợp lệ; so sánh hai kỳ tương thích, không hiển thị chênh lệch thiếu căn cứ. Khôi phục cấu hình URL/lưu an toàn, giữ chế độ chart được hỗ trợ.
- Chính sách KPI có tenant scope và trả trạng thái đúng khi không tìm thấy bản ghi. Xác nhận migration và quyền trên DB test cô lập trước khi đề xuất apply.
- Còn phải đối soát workbook/Ads trên nguồn được cấp quyền, kiểm thử browser có xác thực và nhận Owner UAT; không suy từ fixture sang live.

## Evidence trước khi hợp nhất sửa lỗi

- `python -B -m pytest -q -p no:cacheprovider tests/test_server_defects.py -k V81ScopedAdsBridge`: **2 passed**. Loopback HTTP thật, engine BI/Ads được stub: query/export dùng chung membership, phạm vi không hỗ trợ prior comparison, tiền chưa phân bổ là JSON `null` hoặc ô CSV trống, bearer đúng nhưng tenant sai nhận 403 trước khi dispatch. Không kiểm chứng Next proxy, PostgreSQL hay RLS bằng fixture này.
- `python -B -m pytest -q -p no:cacheprovider tests/test_*.py`: **53 passed, 1 failed** lúc bắt đầu sửa. `tests/test_server_origin.py` bị `ConnectionAbortedError: [WinError 10053]` khi đọc phản hồi trên loopback Windows. Chạy riêng `tests/test_server_origin.py` gặp cùng lỗi socket nhưng ở ca Origin khác (**4 passed, 1 failed**). Chưa kết luận đây là lỗi logic origin hoặc bỏ qua gate.
- Review frontend trước sửa: `tsc --noEmit --incremental false` thất bại `TS7053` tại `business-trend.tsx`; kiểm thử cũ Overview còn assertion về markup đã bị thay đổi.
- Codex ghi Docker/PostgREST bị treo ở cuối phiên; phiên này xác nhận `docker version --format '{{.Server.Version}}'` không trả lời trong 12 giây. Chưa chạy được migration/RLS test trên PostgreSQL cô lập. Health check portal/engine không cho biết V8.1 đã được nạp hay kết nối DB còn hoạt động. Không khởi động lại runtime chung, không apply migration lên DB live, không truy cập workbook/provider thật.
- Xem [evidence phân loại và đối soát còn thiếu](V8-1-classification.md) của lượt trước và [ADR-0015](../adr/0015-v81-business-reporting-and-kpi-evidence.md) (đề xuất). Chưa replay import hoặc đổi khóa giao dịch/bucket.

## Evidence sau khi tích hợp

- `python -B -m pytest -q -p no:cacheprovider tests/test_*.py`: **63 passed** (bao gồm Origin). Các test mới phân biệt tiền thu với trạng thái L7/L8, bỏ qua dấu vết suy diễn cũ từ L8new, và kiểm tra thiếu spend theo kênh/ngày, so sánh kỳ thiếu dữ liệu và zero quan sát được. Chưa replay hoặc sửa dữ liệu lịch sử.
- Sonnet chạy 14 migration và `supabase/tests/v81_kpi_policy_bands.sql` trên PostgreSQL 17.11 native cô lập, không dùng DB chia sẻ (`inet_server_addr() IS NULL`); kết quả **`FIXTURE_ROLLBACK_VERIFIED`**. Update/delete không tìm thấy bản ghi trả `P0002`; kiểm tra tenant và tính tương thích policy legacy. Đây không phải kết quả full Supabase suite hay thử quy trình restore qua Docker.
- Tại `apps/adport/apps/cloud`: `npm.cmd exec tsc -- --noEmit --incremental false` **PASS**; `npm.cmd exec vitest -- run --cache=false test/v81-report-restore.test.tsx test/v81-kpi-value.test.tsx test/marcom-pages.test.tsx` **15 passed**. Overview nối so sánh kỳ đã xác thực; Ads theo phạm vi BI không hiện so sánh chưa được engine hỗ trợ. Chưa kiểm chứng browser.
- Full Cloud Vitest (trước khi sửa assertion Overview): **1099 passed, 5 failed, 187 skipped; 20 file fail**, gồm setup DB timeout và lỗi assertion/runtime ở Overview, MCP catalog, dashboard approval, Matomo và PDF cover. Không suy rằng các lỗi ngoài Overview do V8.1 hay do môi trường nếu chưa khoanh vùng. Chỉ giao sửa assertion Overview đã đối chiếu với scope V8.1. Sau sửa, rerun `npm.cmd exec tsc -- --noEmit --incremental false` và `npm.cmd exec vitest -- run --cache=false test/v5-ads-intelligence.test.tsx test/v81-report-restore.test.tsx test/v81-kpi-value.test.tsx test/marcom-pages.test.tsx`: **28 passed / 4 files**. `git diff --check` exit 0 (cảnh báo chuẩn hóa line endings).
- Full Cloud Vitest rerun with `NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co ADPORT_CLOUD_BASE_URL=https://app.adport.test ADPORT_RUN_DATABASE_TESTS=0`: **1113 passed, 187 skipped, 1 failed / 170 files** in **65.95s**. The sole failure is `test/media-cover.test.ts` (`Document preview unavailable` from `lib/cloud/pdf-cover.ts` worker); all V8.1-focused and fixture-scoped suites passed. This is not a full DB/integration or authenticated-browser result.

- Khoanh vùng tiếp trên Cloud: chạy riêng MCP catalog, dashboard approval, Matomo và PDF cover với cấu hình mặc định của phiên: **10 pass / 4 fail**. MCP CSP nhận URL Supabase cục bộ thay vì URL fixture; approval và Matomo trả 403. Với `NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co ADPORT_CLOUD_BASE_URL=https://app.adport.test ADPORT_RUN_DATABASE_TESTS=0 npm.cmd exec vitest -- run --cache=false test/v5-ads-intelligence.test.tsx test/v81-report-restore.test.tsx test/v81-kpi-value.test.tsx test/marcom-pages.test.tsx test/mcp-full-catalog.test.ts test/dashboard-approval-route.test.ts test/matomo-connection.test.ts`: **38 pass / 7 files**, không đổi code. PDF cover chạy lại riêng với cùng URL fixture (`test/media-cover.test.ts`): **3 pass / 1 fail**, vẫn `Document preview unavailable` từ worker. Lỗi này không nằm trong lượt 38 test; nguyên nhân chưa xác định. Full Cloud suite và DB integration chưa đạt cổng.

- Root cause PDF: `path.join` kết thúc bằng `\` trên Windows, trong khi PDF.js 6.5.438 yêu cầu `/` ở cuối đường dẫn tài nguyên. Sửa hai đường dẫn trong `apps/adport/apps/cloud/lib/cloud/pdf-cover-worker.mjs`; scoped test **4/4 pass** với bản worker đóng gói tạm thời. Bản đóng gói sinh trước khi sửa trả **3/4**, nên phải chạy lại `node scripts/prepare-pdf-renderer.mjs` trước lượt kiểm thử trên checkout.
- Browser fixture: `python -B scripts/local_dashboard.py --test --browser --port 4174` không có output, đã dừng; không có bằng chứng browser pass. Docker server probe trước đó không phản hồi; không khởi động lại môi trường chung.

`V8-07` vẫn REVIEW (Owner UAT). `V7-07` vẫn BLOCKED_EXTERNAL (không có quyền ghi Ads). Không archive goal từ evidence fixture.

### Rerun sau sửa PDF trên working tree

- Tại Cloud: `node scripts/prepare-pdf-renderer.mjs && NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co ADPORT_CLOUD_BASE_URL=https://app.adport.test ADPORT_RUN_DATABASE_TESTS=0 ./node_modules/.bin/vitest run --reporter=dot` — exit 0, **1114 pass / 187 skip / 0 fail**, 149 file pass, 21 file skip, 64,25 giây. `./node_modules/.bin/tsc --noEmit --incremental false` và `git diff --check` pass (chỉ có cảnh báo chuẩn hóa line endings). Chưa thay thế DB integration, browser có xác thực, đối soát live hay Owner UAT.

### Remote staging verification — 2026-12-12

- VPS `ubuntu-3vcpu-6gb-1-0bu89` (`14.225.44.137`), workspace `/srv/marcom-os`, user `marcomdev`; source snapshot based on `a5418ac723d906641adc519f1b7251be5e497d8d`. Protected workbooks, handoff, screenshots ZIP, `.claude` worktrees, `.turbo`, `.next`, `node_modules` and env files were excluded from transfer; runtime env was created server-side with mode `600`.
- `pnpm install --frozen-lockfile`: PASS. Cloud production build: PASS (62 static pages). Cloud typecheck after build: PASS. Focused Cloud Vitest (`v81-report-restore`, `v81-kpi-value`, `v5-ads-intelligence`): **24/24 PASS**. Python focused suite (`test_v81_kpi`, `test_v81_performance`, `test_v8_1_ad_classification`, `test_v6_business_intelligence`, `test_v5_reporting`, `test_server_defects`): **48 passed, 2 subtests passed**.
- Runtime staging process listens only on loopback `127.0.0.1:3301`; `/login` returned HTTP 200. Unauthenticated `/dashboard/marcom`, `/bi`, `/explorer` and `/optimization` each returned HTTP 307 to the auth return path. Port `3300` duplicate process was stopped; no public deployment.
- Read-only Supabase REST probe returned HTTP 401 with the configured publishable key. No secret-key probe, migration, mutation, or fabricated authenticated session was performed. Authenticated browser UAT and DB/RLS acceptance remain open; owner must verify the publishable key/session and authorize the test window.
- A full Cloud Vitest attempt on VPS with fixture env produced 17 failures outside V8.1 (OAuth lifecycle fixtures expected provider origins while `ADPORT_CLOUD_BASE_URL` was the fixture URL); this is an environment/fixture contract mismatch, not a verified V8.1 defect. It was not used as acceptance evidence and no source was changed for it.
- Remote resources after verification: approximately 5.0 GiB RAM available and 33 GiB disk available. `V81-01` remains `IN_PROGRESS`; no production deploy, live write, or owner UAT claim.

## Remote staging verification — project02 VPS (2026-12-12)

- Target verified as `ubuntu-3vcpu-6gb-1-0bu89`, development user `marcomdev`, workspace `/srv/marcom-os`. Filtered source snapshot SHA matched during transfer; protected PII workbooks, handoff, screenshots, secrets, `.claude` worktrees and generated dependencies/caches were excluded.
- Cloud build and typecheck passed on VPS; focused Cloud Vitest passed 24/24 and Python focused regression passed 48 tests plus 2 subtests. Runtime is loopback-only at `127.0.0.1:3301`; `/login` returned 200 and MarCom routes returned 307 auth redirects with correct return paths.
- Supabase Session Pooler connected over verified TLS using the server-only credential. The target database was empty before initialization. The 14 ordered MarCom migrations applied successfully; final ledger `20261212000100`, 31 public tables, 31 RLS-enabled tables and 31 policies. KPI, business-contact, Ads and optimization objects exist. Read-only rollback probe passed and KPI row count remained zero.
- No provider sync, PII import, ad write, billing mutation, production deploy or fabricated user session was performed. Authenticated browser UAT and Owner sign-off remain open. Secrets are not recorded in this evidence.

## Product staging configuration — project02 (2026-12-12)

- Configured the staged Cloud product with the Supabase project URL, publishable key, server-only secret and IPv4 Session Pooler DB URL. The DB URL uses TLS verification and is stored only in the VPS runtime env file with mode 600; values are intentionally omitted from evidence.
- Restarted Cloud on loopback-only `127.0.0.1:3301`. `/login` returned HTTP 200; `/dashboard/marcom`, `/dashboard/marcom/bi`, `/dashboard/marcom/explorer` and `/dashboard/marcom/optimization` returned HTTP 307 auth redirects. Runtime log secret scan passed.
- No user session was fabricated, no provider sync/write, billing mutation, PII import or production deploy was performed. Authenticated browser UAT and Owner sign-off remain open.

## Public staging HTTPS deployment — 2026-12-12

- DNS `marcom.os.losa247.vn` resolves to `14.225.44.137`. Nginx reverse proxy was installed on the project02 VPS and forwards only to Cloud loopback `127.0.0.1:3301`.
- Let’s Encrypt certificate for `marcom.os.losa247.vn` was issued successfully and expires 2027-03-12. Certbot renewal timer is enabled; `certbot renew --dry-run` passed.
- Public checks: HTTP redirects 301 to HTTPS; HTTPS `/login` returns 200; protected `/dashboard/marcom` returns 307 to the auth path. Security headers include CSP, HSTS is intentionally not asserted yet, X-Frame-Options DENY, X-Content-Type-Options nosniff and strict referrer policy.
- This is a public staging/development endpoint, not an Owner-approved production release. No provider writes, billing mutation, PII import or production deployment was performed.
