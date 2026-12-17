# Scalable Multi-Service Performance Testing Framework (k6 + GitHub Actions + New Relic)

Framework kiểm thử hiệu năng được thiết kế để quản lý, chạy độc lập và mở rộng nhanh cho **nhiều microservice** trên nền **Grafana k6 (TypeScript)**, tự động hóa qua **GitHub Actions** và đẩy metric thời gian thực lên **New Relic**.

---

## 1. Tech Stack & Kiến trúc cốt lõi

| Thành phần | Lựa chọn | Vai trò |
| :--- | :--- | :--- |
| **Load Engine** | **Grafana k6 (v0.57+ / v2.x)** | Chạy native file `.ts` (tích hợp sẵn `esbuild`), Web Dashboard realtime (`:5665`), xuất OTLP trực tiếp. |
| **Ngôn ngữ** | **TypeScript** (`@types/k6`) | Type-safe cho Config/Env giữa nhiều service; bắt lỗi tĩnh qua `npm run typecheck` trước khi chạy. |
| **Kiến trúc** | **Layered + Service-Registry** | Tách biệt `core/` (dùng chung) và `services/<service-name>/` (độc lập config, env, data, flows, SLA). |
| **Config & Env** | **3-Tier Hierarchical** | `core defaults` → `services/<name>/config/index.ts (envs)` → `__ENV` override (`BASE_URL`, `VUS`, `API_TOKEN`). |
| **CI/CD** | **GitHub Actions** | `Reusable Workflow` + `Matrix` chạy song song nhiều service (`fail-fast: false`). |
| **Observability** | **New Relic (OTLP Native)** | Đẩy metric realtime qua `-o opentelemetry` (`otlp.nr-data.net:4318`) để đối chiếu với Backend APM. |
| **Reporting** | **Multi-Output** | Tự động xuất `Console` + `reports/*.json` + `reports/*.html` (có bảng thống kê `< 200ms`). |

---

## 2. Cấu trúc thư mục thực tế

```text
k6-performance-testing/
├── .github/workflows/
│   ├── reusable-k6-perf.yml          # Workflow lõi dùng chung cho mọi service
│   ├── perf-manual.yml               # Chạy tay theo service / env / profile
│   └── perf-nightly.yml              # Matrix chạy tự động hàng đêm
├── core/                             # Tầng lõi dùng chung
│   ├── auth/token-provider.ts        # none | static-bearer | login-once-setup
│   ├── clients/http-client.ts        # Wrapper k6/http (tag, Server-Timing, 429, error log)
│   ├── config/                       # types.ts, defaults.ts, loader.ts
│   ├── data/loader.ts                # SharedArray loaders (JSON / CSV)
│   ├── metrics/registry.ts           # backend_app_dur, rate_limited_429, sla_pass_rate
│   ├── profiles/load-profiles.ts     # vu1, smoke, load, load30, load100, load150, stress, spike, soak
│   └── reporters/                    # html-template.ts + summary-reporter.ts
├── services/                         # Mỗi service là một thư mục độc lập
│   ├── _template/                    # Mẫu chuẩn để nhân bản service mới
│   └── rapdem-api/                   # Service mẫu (Rạp Đêm API)
│       ├── config/index.ts           # Nơi khai báo ENV (dev/staging/uat/prod) & thresholds của service
│       ├── data/                     # Test data JSON/CSV
│       ├── flows/                    # Các luồng nghiệp vụ tách nhỏ
│       └── scenarios/main.test.ts    # Entry point chạy k6 của service
├── resources/                        # Tài nguyên đầu vào (OpenAPI JSON, Postman, sample payloads)
│   ├── openapi/                      # Đặt file OpenAPI/Swagger tại đây (vd: openapi_rapdem.json)
│   ├── postman/                      # Export Postman Collection (nếu có)
│   └── samples/                      # Payload mẫu / CSV gốc / tài liệu tham chiếu
├── scripts/new-service.mjs           # CLI sinh service mới (hỗ trợ đọc OpenAPI JSON)
├── docs/                             # Bộ tài liệu kiến trúc, flow & hướng dẫn chi tiết
├── prompts/                          # Prompt mẫu để AI Agent onboard / update service
├── reports/                          # Output HTML & JSON tách riêng theo từng service: reports/<service>/ (gitignored)
├── package.json
└── tsconfig.json
```

---

## 3. Hướng dẫn cho người mới clone dự án về (Quick Start)

### Bước 1: Cài công cụ tiên quyết (chỉ làm 1 lần trên máy)
1. **Node.js (>= 20)** (dùng để check TypeScript & chạy CLI generator).
2. **Grafana k6 (>= v0.57 / khuyến nghị v2.x)**:
   - Windows (PowerShell): `winget install k6 --source winget`
   - macOS: `brew install k6`
   - Linux: theo hướng dẫn cài đặt chính thức của Grafana k6.

### Bước 2: Clone repo & cài dependencies
```bash
git clone <repo-url>
cd k6-performance-testing
npm install
npm run typecheck
```
> Nếu vừa cài `k6` xong, mở lại terminal mới để nhận lệnh `k6 version`.

### Bước 3: Chạy thử từ thư mục gốc `k6-performance-testing`
*(Luôn đứng ở thư mục gốc của repo để file report tự lưu vào `reports/`)*

```bash
# 1. Chạy Smoke Test cho service mẫu rapdem-api trên môi trường dev
npm run test:rapdem:smoke

# 2. Chạy Baseline 1 user (vu1) hoặc Load Test (30 VUs)
npm run test:rapdem:vu1
npm run test:rapdem:load

# 3. Chạy trực tiếp bằng k6 cho bất kỳ service / env / profile nào
k6 run -e ENV=dev -e PROFILE=smoke services/rapdem-api/scenarios/main.test.ts

# 4. Override nhanh số VUs & thời gian mà không cần sửa code
k6 run -e ENV=dev -e VUS=50 -e DURATION=2m services/rapdem-api/scenarios/main.test.ts

# 5. Nếu service cần Auth Token (static-bearer), truyền token qua -e (KHÔNG commit token vào git)
k6 run -e ENV=staging -e PROFILE=smoke -e API_TOKEN="your_jwt_token" services/<service>/scenarios/main.test.ts
```

### Bước 4: Xem kết quả & Giao diện Realtime
- **Sau khi chạy xong**: Mở thư mục `reports/<service>/` (ví dụ `reports/rapdem-movies-watch/`, `reports/rapdem-admin-movies/`) để xem file HTML trực quan (`reports/<service>/<service>-<env>-<profile>-<timestamp>-report.html`), bản mới nhất (`*-latest-report.html`), hoặc file JSON thô (`*-summary.json`). Nếu chạy nhiều mức VUs, có thể gộp thành 1 file tổng hợp bằng `node scripts/generate-suite-report.mjs` (hoặc `npm run report:rapdem:watch-suite`).
- **Xem biểu đồ Realtime trong lúc đang chạy**:
  - **Windows CMD**:
    ```cmd
    set K6_WEB_DASHBOARD=true
    k6 run -e ENV=dev -e PROFILE=load services/rapdem-api/scenarios/main.test.ts
    ```
  - **Windows PowerShell**:
    ```powershell
    $env:K6_WEB_DASHBOARD="true"
    k6 run -e ENV=dev -e PROFILE=load services/rapdem-api/scenarios/main.test.ts
    ```
  - **macOS / Linux**:
    ```bash
    K6_WEB_DASHBOARD=true k6 run -e ENV=dev -e PROFILE=load services/rapdem-api/scenarios/main.test.ts
    ```
  - Sau đó mở trình duyệt vào **`http://127.0.0.1:5665`**.

### Bước 5: Chạy kèm đẩy metric lên New Relic (tùy chọn)
```bash
K6_OTEL_EXPORTER_PROTOCOL=http/protobuf \
K6_OTEL_HTTP_EXPORTER_ENDPOINT=otlp.nr-data.net:4318 \
K6_OTEL_HEADERS="api-key=<NEW_RELIC_LICENSE_KEY>" \
  k6 run -o opentelemetry -e ENV=staging -e PROFILE=load services/rapdem-api/scenarios/main.test.ts
```

---

## 4. Bộ tài liệu thiết kế & hướng dẫn (`docs/`)

| STT | Tài liệu | Nội dung chính |
| :---: | :--- | :--- |
| 01 | [01-ARCHITECTURE-AND-DESIGN.md](./docs/01-ARCHITECTURE-AND-DESIGN.md) | Lý do chọn TypeScript, System Design phân lớp, phân cấp Env/Config, Auth & Metrics. |
| 02 | [02-SYSTEM-FLOW.md](./docs/02-SYSTEM-FLOW.md) | Sơ đồ Mermaid: Runtime Flow, Request Lifecycle, CI/CD Matrix & New Relic Correlation. |
| 03 | [03-IMPLEMENTATION-PLAN.md](./docs/03-IMPLEMENTATION-PLAN.md) | Lộ trình 5 Phase xây dựng & mở rộng framework. |
| 04 | [04-SERVICE-ONBOARDING-GUIDE.md](./docs/04-SERVICE-ONBOARDING-GUIDE.md) | Hướng dẫn chi tiết cách thêm service mới, khai báo `env` riêng của service, flows & CI matrix. |
| 05 | [05-CICD-AND-NEWRELIC-INTEGRATION.md](./docs/05-CICD-AND-NEWRELIC-INTEGRATION.md) | Cấu hình GitHub Actions, Secrets và tích hợp New Relic (OTLP & NRQL queries). |

### Bộ Prompt mẫu cho AI Agent (`prompts/`)
- [01-onboard-new-service.md](./prompts/01-onboard-new-service.md) — Prompt điền sẵn để AI tự động onboard 1 hệ thống / service mới vào framework.
- [02-update-existing-service.md](./prompts/02-update-existing-service.md) — Prompt để AI cập nhật API, env, SLA, data hoặc thêm flow cho service đã có.
