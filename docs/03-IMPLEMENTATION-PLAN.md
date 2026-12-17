# 03. Kế hoạch Triển khai (Implementation Plan)

Lộ trình dựng framework được chia làm **5 Phase** theo thứ tự ưu tiên từ lõi dùng chung → pilot service thực tế → CI/CD → New Relic → công cụ tự động hóa mở rộng.

---

## Phase 1: Khởi tạo Core Foundation & TypeScript Setup

**Mục tiêu:** Dựng khung dự án TypeScript chạy trực tiếp được bằng `k6` mà không cần Webpack, kèm hệ thống Config & Profiles dùng chung.

- **Công việc cụ thể:**
  1. Khởi tạo `package.json`, `tsconfig.json` (`strict: true`, `@types/k6`, ESLint/Prettier), `.gitignore` (`reports/`, `node_modules/`).
  2. Xây dựng `core/config/`:
     - `types.ts`: Interface chuẩn cho `ServiceConfig`, `EnvConfig`, `LoadProfileName`, `AuthConfig`, `ThresholdMap`.
     - `loader.ts`: Hàm hợp nhất cấu hình 3 tầng (`defaults` → `service` → `env` → `__ENV` override).
  3. Xây dựng `core/profiles/load-profiles.ts`:
     - Định nghĩa sẵn 6 profile: `vu1` (Baseline 1 user), `smoke` (3 VUs), `load` (30–50 VUs), `stress` (bậc thang tìm trần), `spike` (sốc đột biến), `soak` (chạy bền 1–2 giờ).
     - Cho phép mỗi service ghi đè số VUs/duration theo profile trong config riêng.
  4. Xây dựng `core/data/loader.ts`: Helper bọc `SharedArray` để nạp file JSON hoặc CSV (kèm CSV parser nhẹ tương thích k6).
- **Tiêu chí nghiệm thu (DoD):**
  - Chạy `npx tsc --noEmit` không có lỗi type.
  - Chạy thử `k6 run` với một file `.ts` mẫu nạp được config theo `-e ENV=dev -e PROFILE=smoke`.

---

## Phase 2: Base HTTP Client, Auth Strategies, Metrics & Reporters

**Mục tiêu:** Đảm bảo mọi service dùng chung 1 cơ chế gọi API chuẩn, tự động đo `Server-Timing`, xử lý `429` và xuất HTML Report.

- **Công việc cụ thể:**
  1. Xây dựng `core/metrics/registry.ts`:
     - `backend_app_dur` (`Trend` đọc `Server-Timing: app;dur=...`).
     - `rate_limited_429` (`Counter`).
     - `sla_pass_rate` (`Rate`).
  2. Xây dựng `core/clients/http-client.ts`:
     - Tự động ghép `baseUrl`, chèn headers chung & Auth header.
     - Gắn tags `{ service, env, flow, kind, name }` vào mọi request.
     - Hỗ trợ `expectedRateLimit` (`http.expectedStatuses({ min: 200, max: 299 }, 429)`).
     - Logger JSON có cấu trúc khi gặp `status >= 500` hoặc check fail (không spam log khi chạy tải cao).
  3. Xây dựng `core/auth/token-provider.ts`: Hỗ trợ `none`, `static-bearer`, `login-once-setup`, `per-vu-login`.
  4. Xây dựng `core/reporters/summary-reporter.ts`:
     - Cài đặt hàm `buildSummaryHandler(service, env, profile)` cho `handleSummary(data)`:
       - Xuất `stdout` (console table có màu).
       - Xuất `reports/<service>/<service>-<env>-<profile>-<timestamp>-summary.json`.
       - Xuất `reports/<service>/<service>-<env>-<profile>-<timestamp>-report.html` (template HTML tiếng Việt tùy biến có biểu đồ SVG, `p(95)`/`p(99)` và đánh giá SLA theo từng flow).
- **Tiêu chí nghiệm thu (DoD):**
  - Tự động sinh đủ cả Console + JSON + HTML sau mỗi lần `k6 run`.
  - Hỗ trợ song song `K6_WEB_DASHBOARD=true` khi dev muốn xem realtime tại `:5665`.

---

## Phase 3: Xây dựng `_template` & Pilot Service đầu tiên (`rapdem-api`)

**Mục tiêu:** Tạo mẫu chuẩn để nhân bản và chuyển đổi kịch bản Rạp Đêm hiện tại vào cấu trúc mới làm service mẫu chuẩn mực.

- **Công việc cụ thể:**
  1. Tạo `services/_template/` chứa đầy đủ cấu trúc chuẩn (`config/`, `data/`, `flows/`, `scenarios/main.test.ts`).
  2. Migrate kịch bản từ `rapdem_loadtest.js` vào `services/rapdem-api/`:
     - `config/index.ts`: khai báo `dev`, `staging` (chứa `baseUrl`, `thresholds` riêng cho `kind:api` và `kind:media`).
     - `flows/`: tách thành `system-home.flow.ts`, `movies.flow.ts`, `hls-stream.flow.ts`, `comments.flow.ts`, `ads.flow.ts`.
     - `scenarios/main.test.ts`: Lắp các flow, hỗ trợ cờ `-e SKIP_MEDIA=true` và `-e INCLUDE_REPORTS=true`.
  3. Onboard thêm 1–2 service tiếp theo của bạn theo `_template` để kiểm chứng tính linh hoạt (đặc biệt trường hợp service có Auth JWT).
- **Tiêu chí nghiệm thu (DoD):**
  - Chạy độc lập `rapdem-api` ở `vu1` và `smoke` đạt 100% checks pass, sinh report vào `reports/<service>/`.
  - Thêm mới 1 service thứ 2 chỉ mất < 15 phút và không sửa bất kỳ dòng nào trong `core/`.

---

## Phase 4: Tự động hóa CI/CD với GitHub Actions

**Mục tiêu:** Chạy kiểm thử tự động trên GitHub Actions cho từng service hoặc toàn bộ service qua Matrix.

- **Công việc cụ thể:**
  1. Tạo `.github/workflows/reusable-k6-perf.yml` (nhận `service`, `env`, `profile`, `enable-new-relic`, `skip-media`).
  2. Tạo `.github/workflows/perf-manual.yml` (`workflow_dispatch` chọn service/env/profile từ dropdown trên GitHub UI).
  3. Tạo `.github/workflows/perf-nightly.yml` (`schedule` + `matrix` chạy song song tất cả các service, `fail-fast: false`).
  4. Cấu hình GitHub Environments (`dev`, `staging`) và Secrets (`API_TOKEN_*`, `NEW_RELIC_LICENSE_KEY`).
  5. Upload artifact HTML & JSON với `if: always()` (giữ lại 14–30 ngày).
- **Tiêu chí nghiệm thu (DoD):**
  - Bấm `Run workflow` trên GitHub Actions chạy thành công 1 service bất kỳ, tải được file HTML report từ Artifacts, và job tự fail (đỏ) nếu cố tình hạ threshold để test Quality Gate.

---

## Phase 5: Tích hợp New Relic & Generator CLI

**Mục tiêu:** Đẩy telemetry realtime lên New Relic và rút ngắn thời gian thêm service mới bằng script tự động.

- **Công việc cụ thể:**
  1. Bật luồng `-o opentelemetry` (OTLP HTTP/protobuf tới `otlp.nr-data.net:4318`) trong cả local script lẫn GitHub Actions (`ENABLE_NEW_RELIC=true`).
  2. Cài đặt **k6 Quickstart Dashboard** (hoặc import NRQL widgets) trên New Relic để xem biểu đồ VUs, RPS, p95/p99, Errors lọc theo `service` và `env`.
  3. Thiết lập Alert trên New Relic (tùy chọn) hoặc đối chiếu cùng APM Server metrics khi chạy Stress/Spike.
  4. Viết `scripts/new-service.mjs` (hoặc `.ts`): Lệnh `npm run new-service -- --name <service> --openapi <path>` tự động copy `services/_template/`, đọc file OpenAPI JSON (nếu có) để sinh sẵn danh sách endpoints + entry point + gợi ý thêm vào GitHub Actions matrix.
- **Tiêu chí nghiệm thu (DoD):**
  - Thấy dữ liệu real-time của test run xuất hiện trên New Relic trong vòng 10–15 giây sau khi chạy `k6`.
  - Lệnh generator tạo được thư mục service mới sẵn sàng chạy Smoke Test ngay.
