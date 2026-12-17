# 02. Luồng Hoạt động Hệ thống (System Flow)

Tài liệu mô tả chi tiết luồng vận hành từ lúc kích hoạt bài test (Local hoặc GitHub Actions), luồng xử lý bên trong một HTTP request, đến luồng xuất báo cáo và telemetry lên New Relic.

---

## 1. Luồng Tổng thể (End-to-End Execution Flow)

```mermaid
flowchart TD
    Trigger["Trigger: Local CLI / GitHub Actions (Manual, PR, Nightly)"] --> Inputs["Tham số đầu vào: SERVICE, ENV, PROFILE, ENABLE_NR"]
    Inputs --> InitCtx["Init Context (k6): Nạp Config 3 tầng + SharedArray Data + Build Options (Stages & Thresholds)"]
    InitCtx --> SetupPhase["setup(): Khởi tạo Auth Token (nếu dùng login-once) & kiểm tra Health endpoint"]
    SetupPhase --> VUs["Khởi chạy Virtual Users song song theo Load Profile"]

    subgraph Execution["Vòng lặp VU (Default / Scenarios)"]
        VUs --> Flow1["Flow A (Browse / Read)"]
        VUs --> Flow2["Flow B (Core Action / Stream)"]
        VUs --> Flow3["Flow C (Write / Rate-limited)"]
        Flow1 --> HttpClient["core/clients/HttpClient"]
        Flow2 --> HttpClient
        Flow3 --> HttpClient
    end

    HttpClient -->|"Stream metric mỗi vài giây (nếu bật -o opentelemetry)"| NewRelic["New Relic OTLP Collector (otlp.nr-data.net:4318)"]
    HttpClient -->|"Nếu chạy local với K6_WEB_DASHBOARD=true"| LiveUI["Web Dashboard Realtime (http://127.0.0.1:5665)"]

    Execution --> Teardown["teardown(): Dọn dẹp dữ liệu test (nếu có)"]
    Teardown --> Summary["handleSummary(): Tạo báo cáo cuối bài"]
    Summary --> OutConsole["Console Summary + Threshold Gate (Exit Code 0 / !=0)"]
    Summary --> OutFiles["reports/<service>/<service>-<env>-<profile>.html & .json"]
    OutFiles --> CIArtifacts["GitHub Actions: Upload Artifacts (if: always)"]
```

---

## 2. Luồng Xử lý bên trong `core/clients/HttpClient` (Request Lifecycle)

Mỗi request trong các service đều đi qua wrapper dùng chung để đảm bảo **không lặp lại logic** đo `Server-Timing`, xử lý `429`, gắn tag và ghi log lỗi:

```mermaid
sequenceDiagram
    autonumber
    participant Flow as Service Flow (vd: Phim / Auth)
    participant Client as core/clients/HttpClient
    participant K6 as k6/http Engine
    participant Target as Target Service API
    participant Metrics as Custom Metrics & Logs

    Flow->>Client: request(method, path, { tagName, kind, expectedRateLimit, clientId })
    Client->>Client: Ghép baseUrl + path, chèn Auth Header / X-Client-Id
    Client->>Client: Gắn tags chuẩn { service, env, flow, kind, name }
    opt expectedRateLimit == true
        Client->>Client: Áp dụng http.expectedStatuses(2xx, 429)
    end
    Client->>K6: Gửi HTTP Request
    K6->>Target: HTTPS Request
    Target-->>K6: HTTP Response + Header Server-Timing (app;dur=...)
    K6-->>Client: Response Object (status, timings, body, headers)

    Client->>Metrics: Đọc Server-Timing -> ghi vào Trend backend_app_dur
    alt status == 429
        Client->>Metrics: Tăng Counter rate_limited_429
    else status >= 500 hoặc lỗi bất ngờ
        Client->>Metrics: Ghi structured JSON error log (stdout)
    end
    Client-->>Flow: Trả Response để chạy check() nghiệp vụ
```

---

## 3. Luồng Multi-Service CI/CD trên GitHub Actions

Khi có nhiều service (vd `rapdem-api`, `auth-service`, `billing-service`), GitHub Actions chạy theo mô hình **Caller Matrix + Reusable Workflow**:

```mermaid
flowchart LR
    subgraph Triggers["Các điểm kích hoạt"]
        T1["PR vào main (chỉ test service bị sửa + smoke)"]
        T2["workflow_dispatch (chọn SERVICE / ENV / PROFILE)"]
        T3["Cron 02:00 hàng đêm (chạy Load cho tất cả service)"]
    end

    Triggers --> Matrix["Matrix Strategy (fail-fast: false)"]

    Matrix --> J1["Job 1: rapdem-api -> reusable-k6-perf.yml"]
    Matrix --> J2["Job 2: auth-service -> reusable-k6-perf.yml"]
    Matrix --> J3["Job 3: billing-service -> reusable-k6-perf.yml"]

    subgraph Reusable["Bên trong reusable-k6-perf.yml"]
        S1["Checkout + Setup Node + tsc --noEmit"] --> S2["Setup k6 + Inject Env Secrets"]
        S2 --> S3["Run k6 (-o opentelemetry nếu bật New Relic)"]
        S3 --> S4["Upload HTML & JSON Artifacts (if: always)"]
        S3 --> S5{"Vượt Thresholds?"}
        S5 -->|Có| Fail["Fail Job (Chặn PR / Cảnh báo)"]
        S5 -->|Không| Pass["Pass Job"]
    end

    J1 -.-> Reusable
    J2 -.-> Reusable
    J3 -.-> Reusable
```

---

## 4. Luồng Dữ liệu Cấu hình (Config Resolution Flow)

```mermaid
flowchart LR
    D["core/config/defaults.ts (Mặc định toàn cục)"] --> Merge
    S["services/<name>/config/base.ts (SLA, endpoints, authType)"] --> Merge
    E["services/<name>/config/<ENV>.ts (baseUrl, VUs theo env)"] --> Merge
    CLI["__ENV overrides (VUS, DURATION, SKIP_MEDIA...)"] --> Merge
    Merge["ResolvedConfig (Read-only Runtime Config)"] --> K6Options["export const options = { stages, thresholds, tags }"]
    Merge --> Runtime["VUs thực thi kịch bản"]
```

---

## 5. Luồng Tương quan Dữ liệu trên New Relic (Observability Correlation)

1. **Client-side (từ k6 gửi qua OTLP):**
   - Số lượng VUs đang chạy, RPS (`k6_http_reqs`), tỷ lệ lỗi (`k6_http_req_failed`), độ trễ tổng `p90/p95/p99` (`k6_http_req_duration`), custom `backend_app_dur`.
   - Kèm thuộc tính tag: `service`, `env`, `profile`, `test_run_id` (lấy từ `GITHUB_RUN_ID` hoặc timestamp local).
2. **Server-side (từ New Relic APM / Infrastructure Agent gắn sẵn trên server):**
   - CPU, RAM, Node.js Event Loop Lag, số connection Postgres/Redis, câu truy vấn SQL chậm.
3. **Giá trị mang lại:**
   - Khi biểu đồ `k6_http_req_duration (p95)` tăng vọt tại phút thứ 3 của bài Stress Test, mở New Relic Dashboard cùng khung giờ đó để thấy ngay nguyên nhân (do DB CPU chạm 100%, Event Loop bị block, hay băng thông mạng bão hòa).
