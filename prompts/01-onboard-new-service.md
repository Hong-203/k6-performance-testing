# Prompt: Onboard một Hệ thống / Service Mới vào Framework k6

> **Cách dùng:** Copy toàn bộ nội dung trong khung bên dưới, điền thông tin vào các mục `[...]` rồi gửi cho AI Agent đang mở workspace `k6-performance-testing`.

```markdown
Hãy onboard một service mới vào framework kiểm thử hiệu năng `k6-performance-testing` theo đúng chuẩn kiến trúc hiện có của repo (`core/`, `services/_template/`, `docs/01-ARCHITECTURE-AND-DESIGN.md`, `docs/04-SERVICE-ONBOARDING-GUIDE.md`).

### 1. Thông tin hệ thống cần Onboard
- **Tên service (`kebab-case`)**: `[ví dụ: order-service]`
- **Mô tả ngắn**: `[ví dụ: API quản lý đơn hàng và thanh toán]`
- **Tài liệu API đầu vào** *(đặt file đặc tả vào thư mục `resources/` trước khi chạy)*:
  - File OpenAPI / Swagger trong `resources/openapi/` (nếu có): `@[resources/openapi/ten-file.json]` *(ví dụ: `resources/openapi/openapi_rapdem.json`)*
  - Tài liệu bổ sung trong `resources/postman/` hoặc `resources/samples/` (nếu có): `[đường dẫn hoặc "không có"]`
  - Hoặc liệt kê thủ công danh sách API cần test (Method, Path, Query/Body, Status kỳ vọng, Ghi chú rate-limit nếu có):
    1. `[GET /orders?page=1&limit=20 -> 200]`
    2. `[GET /orders/{id} -> 200]`
    3. `[POST /orders -> 201 (có rate-limit 429 hoặc tạo dữ liệu test)]`
- **Các môi trường (`envs`)**:
  - `dev`: `baseUrl = [https://dev-api.example.com]`, `apiPrefix = [/api/v1]`
  - `staging`: `baseUrl = [https://staging-api.example.com]`, `apiPrefix = [/api/v1]`
  - `uat` *(nếu có)*: `baseUrl = [...]`, `apiPrefix = [...]`
- **Cơ chế xác thực (`AuthConfig`)**:
  - Chọn 1 trong: `none` | `static-bearer` (đọc token từ `__ENV.<TOKEN_ENV>`) | `login-once-setup` (gọi API login 1 lần trong `setup()`) | `X-Client-Id` ẩn danh theo VU.
  - Chi tiết Auth *(nếu có)*: `[endpoint login / payload / đường dẫn token trong JSON hoặc tên biến env chứa token]`
- **Ngưỡng SLA (`thresholds`) mong muốn**:
  - `http_req_failed`: `['rate<0.01']`
  - `http_req_duration{kind:api}`: `['p(95)<500']` *(hoặc chỉnh theo SLA riêng, ví dụ `< 300`)*
  - `checks`: `['rate>0.99']`
  - *(Nếu có endpoint tải file/media nặng, tách riêng `kind: 'media'` với ngưỡng riêng).*
- **Phân bổ luồng người dùng (Flows & Tỉ lệ)**:
  - `[Ví dụ: 100% chạy luồng đọc danh sách -> tìm kiếm -> xem chi tiết; 10% chạy luồng tạo + xóa/hủy đơn để không làm rác DB]`
- **Dữ liệu test (`data/`)**:
  - `[Từ khóa tìm kiếm, ID mẫu, tài khoản test CSV/JSON nếu cần]`

---

### 2. Yêu cầu kỹ thuật bắt buộc
1. **Đọc tài nguyên đầu vào trong `resources/` trước** (OpenAPI JSON/YAML tại `resources/openapi/`, Postman tại `resources/postman/`, payload mẫu tại `resources/samples/`) để trích xuất chính xác path, method, schema, header, rate-limit và status code.
2. **Không sửa code trong `core/`** trừ khi thật sự thiếu tính năng dùng chung (nếu cần, giải thích rõ trước).
3. Có thể chạy `node scripts/new-service.mjs --name <service> --openapi resources/openapi/<file>.json` để dựng khung ban đầu từ `services/_template/` (CLI tự tạo luôn thư mục `reports/<service>/`; nếu tạo tay thì nhớ tạo sẵn `reports/<service>/.gitkeep` vì k6 `handleSummary` không tự tạo thư mục con):
   - `services/<service>/config/index.ts`: Khai báo `ServiceDefinition` đầy đủ `envs`, `flows` (liệt kê tất cả tên `flow` dùng trong `HttpClient` để báo cáo HTML tự động tách bảng độ trễ & đánh giá `< 200ms` theo từng chức năng), `thresholds`, `auth`, `custom`. **Tuyệt đối không hardcode secret/password/token thật vào file** (dùng `__ENV` hoặc `tokenEnv`).
   - `services/<service>/data/*.json` (hoặc `.csv`): Nạp qua `createSharedJson` / `createSharedCsv` (`SharedArray`) ở init context bằng `open('../data/...')`.
   - `services/<service>/flows/*.flow.ts`: Mọi request đi qua `HttpClient` (`core/clients/http-client.ts`), bắt buộc gắn `tagName` đã chuẩn hóa (ví dụ `GET /orders/{id}`, **không** đưa ID động vào `tagName`), đặt đúng `flow` (khớp với mảng `flows` trong `config/index.ts`), `kind`, `expectedRateLimit` (nếu có 429) và `absolutePath` (nếu không đi qua `apiPrefix`).
   - `services/<service>/scenarios/main.test.ts`: Hỗ trợ chạy theo `ENV` & `PROFILE` (`vu1`, `smoke`, `load`, `stress`, `spike`, `soak`), gắn `resolveSetupAuth` trong `setup()` và `buildSummaryHandler(cfg)` cho `handleSummary` (tự động xuất file HTML tiếng Việt riêng biệt theo timestamp + biểu đồ SVG + đánh giá `< 200ms`).
3. Cập nhật đăng ký service mới vào:
   - `package.json` (thêm script `test:<short-name>:smoke` nếu phù hợp).
   - `.github/workflows/perf-manual.yml` (thêm vào dropdown `options` của `service`).
   - `.github/workflows/perf-nightly.yml` (thêm vào `matrix.include`, đặt comment hoặc bật tùy môi trường).
4. **Kiểm chứng bắt buộc trước khi kết thúc**:
   - Chạy `npm run typecheck` (`tsc --noEmit`) đạt 0 lỗi.
   - Chạy thực tế tại thư mục gốc `k6 run -e ENV=dev -e PROFILE=vu1 services/<service>/scenarios/main.test.ts` (hoặc `VUS=1 DURATION=5s` nếu được phép bắn vào môi trường dev), xác nhận **100% checks pass, 0% `http_req_failed`**, và báo cáo HTML + JSON được tạo trong `reports/<service>/`.
   - Nếu bài test có nhiều mức tải (ví dụ 1, 50, 100, 150 VUs), thêm script tổng hợp vào `package.json` gọi `scripts/generate-suite-report.mjs` xuất ra `reports/<service>/<service>-suite-...-report.html`.
   - Liệt kê các file đã tạo/sửa và các lệnh chạy local + CI tương ứng.
```
