# 01. Kiến trúc & Thiết kế Hệ thống (Architecture & System Design)

Tài liệu này giải thích các quyết định kỹ thuật (Technology Choices & System Design Patterns) để xây dựng bộ framework k6 có khả năng mở rộng cho **nhiều service độc lập**, dễ bảo trì và tích hợp CI/CD + New Relic.

---

## 1. Nên viết bằng ngôn ngữ gì?

### Khuyến nghị: **TypeScript** (chạy trực tiếp bằng k6 v0.57+ / v2.x)

1. **Hỗ trợ Native không cần Webpack rườm rà:**
   - Trước đây, dùng TypeScript với k6 bắt buộc phải dựng pipeline Webpack/Rollup để biên dịch `.ts` → `.js` rồi mới chạy được.
   - Từ **Grafana k6 v0.57 trở lên** (bao gồm bản k6 v2.x hiện tại), k6 đã nhúng sẵn `esbuild` và hỗ trợ chạy trực tiếp file `.ts` bằng lệnh `k6 run script.ts`.
2. **Type Safety cho Multi-Service:**
   - Khi quản lý 10–20 service khác nhau, rất dễ sai tên trường trong config (`baseUrl`, `thresholds`, `stages`, `auth`). TypeScript giúp định nghĩa chặt chẽ `ServiceConfig`, `EnvConfig`, `LoadProfile` và bắt lỗi ngay lúc code hoặc ở bước `tsc --noEmit` trên GitHub Actions.
3. **Trải nghiệm Dev/QA tốt hơn:**
   - Kết hợp `@types/k6` để có gợi ý hàm chuẩn (`http.get`, `check`, `Trend`, `SharedArray`, `exec`), tránh nhầm lẫn với API của Node.js.
4. **Giới hạn cần nhớ của k6 Runtime (Goja):**
   - k6 **không phải Node.js**, nên các script chạy bởi k6 **không dùng được** `fs`, `path`, `process.env`, `axios`, hay `dotenv`.
   - Mọi đọc file phải đi qua hàm `open()` ở **init context** (ngoài `export default function`), mọi biến môi trường phải đọc qua `__ENV`.
   - Tách rõ:
     - `core/` và `services/`: Chỉ dùng **k6 APIs + Pure TypeScript** (không import thư viện Node).
     - `scripts/`: Các tool CLI hỗ trợ (như generator tạo service mới từ OpenAPI, tổng hợp báo cáo đa service) mới chạy bằng **Node.js / TSX**.

---

## 2. Chuẩn System Design áp dụng

Framework áp dụng kết hợp **3 mẫu thiết kế chuẩn doanh nghiệp**:

### 2.1. Layered Architecture (Phân lớp trách nhiệm)

| Lớp | Thư mục | Trách nhiệm |
| :--- | :--- | :--- |
| **Lớp 1: Configuration & Profiles** | `core/config/`, `core/profiles/` | Nạp cấu hình theo môi trường, định nghĩa các mẫu tải chuẩn (`smoke`, `vu1`, `load`, `stress`, `spike`, `soak`), chuẩn hóa `thresholds`. |
| **Lớp 2: Infrastructure & Clients** | `core/clients/`, `core/auth/`, `core/metrics/`, `core/data/` | Bọc `k6/http` thành HTTP client có sẵn: chèn auth header, đọc `Server-Timing`, đếm `429`, log lỗi JSON, nạp CSV/JSON qua `SharedArray`. |
| **Lớp 3: Domain Flows (theo từng Service)** | `services/<name>/flows/` | Đóng gói hành vi nghiệp vụ của riêng từng service (tương tự Page Object Model trong UI test — ở đây gọi là **Flow / API Client Pattern**). |
| **Lớp 4: Test Scenarios & Entry Points** | `services/<name>/scenarios/` | Lắp ghép các Flow + Profile + Thresholds thành kịch bản chạy độc lập (Smoke, Load, Stress, Spike, hoặc Mixed Scenarios theo tỉ lệ %). |
| **Lớp 5: Reporting & Telemetry** | `core/reporters/`, New Relic OTLP | Chuẩn hóa tag (`service`, `env`, `profile`, `endpoint`), đẩy OTLP realtime lên New Relic và xuất HTML/JSON artifact qua `handleSummary`. |

### 2.2. Service-Registry / Plugin Isolation (Cô lập theo từng Service)

Mỗi service nằm trong `services/<service-name>/` và **tự chủ hoàn toàn**:
- Thay đổi API hay thêm endpoint của `payment-service` **không ảnh hưởng** gì tới `rapdem-api` hay `auth-service`.
- Mỗi service có:
  - Bộ `env` riêng (`dev`, `staging`, `uat`, `prod`).
  - Bộ `thresholds` (SLA) riêng (ví dụ: `auth-service` yêu cầu `p(95) < 150ms`, còn `media-service` cho phép `p(95) < 2000ms`).
  - Bộ `data/` riêng (danh sách user, payload mẫu, từ khóa tìm kiếm).

### 2.3. Hierarchical Configuration (Cấu hình 3 tầng + Override)

Thứ tự ưu tiên từ thấp đến cao:
1. **Base Defaults** (`core/config/defaults.ts`): Timeout mặc định, `userAgent`, tags chung, threshold tối thiểu (`http_req_failed < 1%`).
2. **Service + Env Config** (`services/<name>/config/index.ts`):
   - `baseUrl`, `apiPrefix`, `rateLimitStatuses` (ví dụ `[429]`), `auth`, `profiles` (số VU/thời gian riêng nếu cần), `thresholds`.
3. **Runtime `__ENV` Override**:
   - Truyền qua CLI hoặc GitHub Actions (`-e ENV=staging -e PROFILE=stress -e VUS=200 -e DURATION=5m -e SKIP_HEAVY=true`) để ghi đè tức thời mà không cần sửa code.

> **Lưu ý kỹ thuật quan trọng với `open()` trong k6:**
> Hàm `open(path)` của k6 bắt buộc đường dẫn truyền vào phải giải được ở giai đoạn init (tránh dynamic path phức tạp gây lỗi bundle). Giải pháp sạch nhất trong TypeScript là mỗi service khai báo cấu hình bằng **file `.ts` export object** (`services/<name>/config/index.ts`, có thể tách thêm `dev.ts`/`staging.ts` nếu lớn) hoặc gọi `open()` với chuỗi literal ở init context.

---

## 3. Chiến lược Xử lý các bài toán thực tế khi mở rộng

### 3.1. Xử lý Auth đa dạng giữa các service
`core/auth/token-provider.ts` định nghĩa interface `AuthStrategy`:
- `none`: Public API (như Rạp Đêm public endpoints, chỉ cần header `X-Client-Id` tự sinh theo VU).
- `static-bearer`: Đọc token từ `__ENV.API_TOKEN` (GitHub Secrets).
- `login-once-setup`: Gọi API login **1 lần trong `setup()`**, trả về token dùng chung cho tất cả VUs (tránh làm quá tải dịch vụ Auth nếu test service nghiệp vụ).
- `per-vu-login`: Mỗi VU tự đăng nhập bằng tài khoản riêng lấy từ `SharedArray` (dùng khi service có session/rate-limit theo từng user).

### 3.2. Phân tách lỗi thật (`5xx`/Timeout) vs Rate-limit (`429`)
- Các API có giới hạn tần suất (như chống spam bình luận, OTP, gửi báo cáo) sẽ chủ động trả `429 Too Many Requests` khi test tải cao từ ít IP.
- `core/clients/http-client.ts` hỗ trợ đánh dấu `expectedRateLimit: true` cho các endpoint đó thông qua `http.expectedStatuses({ min: 200, max: 299 }, 429)`, đồng thời tăng biến đếm `rate_limited_429`. Nhờ vậy:
  - `http_req_failed` phản ánh **đúng lỗi sập/chết hệ thống**.
  - Vẫn thống kê được chính xác hệ thống có kích hoạt chặn spam hay không.

### 3.3. Nạp Test Data lớn không tràn RAM (`SharedArray`)
- Với file dữ liệu vài nghìn dòng (danh sách phim, ID sản phẩm, tài khoản), **không dùng `JSON.parse(open(...))` trực tiếp** vì k6 sẽ nhân bản mảng đó cho từng VU (150 VUs = 150 bản copy trên RAM).
- Dùng `SharedArray` trong `core/data/loader.ts` để chỉ giữ **1 bản duy nhất trong bộ nhớ**, chia sẻ read-only cho toàn bộ VUs.

### 3.4. Hệ thống Tag chuẩn để lọc trên New Relic & HTML Report
Mọi HTTP request đi qua `core/clients/http-client.ts` đều tự động gắn 4 tag chuẩn:
- `service`: tên service (vd `rapdem-api`)
- `env`: môi trường (`dev`, `staging`, `uat`)
- `flow`: tên luồng nghiệp vụ (`browse`, `watch-hls`, `comments`)
- `kind`: phân loại (`api` vs `media` vs `auth`) để đặt threshold tách biệt giữa API JSON nhanh (< 200–500ms) và tải file media nặng (< 4000ms).

---

## 4. So sánh tham chiếu với 2 nguồn mẫu

| Tính năng | Mani-QA Repo | Abhishek Das (Medium) | Framework thiết kế này (Tổng hợp + Nâng cấp) |
| :--- | :--- | :--- | :--- |
| Multi-profile (`smoke/load/stress/spike`) | Có (JS) | Có | **Có + thêm `vu1` (Baseline) & `soak`** |
| Ngôn ngữ | JavaScript | JavaScript / TS | **TypeScript native (không cần Webpack)** |
| Multi-service độc lập | Tập trung 1 cấu trúc | Có định hướng microservice | **Cô lập theo `services/<name>/` + `_template`** |
| GitHub Actions | Cơ bản | Có pipeline | **Reusable Workflow + Matrix (`fail-fast: false`)** |
| New Relic Integration | Không có sẵn | StatsD (`nri-statsd`) | **OTLP Native (k6 `-o opentelemetry`) + ghi chú StatsD** |
| Custom Metrics | Counter/Trend/Rate/Gauge | Chuẩn k6 | **Bổ sung đọc `Server-Timing` & tách `rate_limited_429`** |
| Output Report | HTML + JSON | New Relic + Summary | **HTML (k6-reporter / Dashboard Export) + JSON + New Relic** |
