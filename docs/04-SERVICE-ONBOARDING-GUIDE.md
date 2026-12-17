# 04. Hướng dẫn Thêm Service Mới & Khai báo Env (Onboarding Guide)

Tài liệu này là quy trình chuẩn (SOP) để bạn thêm một service mới hoàn toàn độc lập vào framework trong khoảng **5–10 phút**, không làm ảnh hưởng các service đang có.

---

## 1. Cấu trúc thực tế của một Service

Mỗi service mới là một thư mục nằm trong `services/<service-name>/`:

```text
services/<service-name>/
├── config/
│   └── index.ts         # Khai báo tên service, thresholds (SLA) & toàn bộ ENV (dev/staging/uat/prod)
├── data/
│   └── items.json       # Dữ liệu đầu vào (từ khóa, id mẫu, tài khoản test... dùng SharedArray)
├── flows/
│   └── *.flow.ts        # Các luồng nghiệp vụ gọi API qua core/clients/HttpClient
└── scenarios/
    └── main.test.ts     # Entry point chạy k6 (tự động nhận ENV & PROFILE từ CLI/CI)
```

---

## 2. Env của Service thêm ở đâu? (Rất quan trọng)

Framework tách bạch rõ **2 loại cấu hình môi trường**:

### A. Cấu hình không nhạy cảm → Thêm trong `services/<ten-service>/config/index.ts`
Mọi thông số đặc thù theo môi trường của service đó (`baseUrl`, `apiPrefix`, `defaultHeaders`, `auth` strategy, `profiles` ghi đè số VUs, `custom` params) được khai báo ngay trong object `envs` của file `services/<ten-service>/config/index.ts`:

```typescript
import { ServiceDefinition } from '../../../core/config/types.ts';

export const orderServiceDef: ServiceDefinition = {
  name: 'order-service',
  defaultEnv: 'dev',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:api}': ['p(95)<300'], // SLA riêng của service này
    checks: ['rate>0.99'],
  },
  envs: {
    dev: {
      env: 'dev',
      baseUrl: 'https://dev-order.company.com',
      apiPrefix: '/api/v1',
      defaultHeaders: { 'X-Tenant': 'dev-vn' },
      auth: { type: 'none' },
      custom: { fallbackOrderId: 'ORD-001' },
    },
    staging: {
      env: 'staging',
      baseUrl: 'https://staging-order.company.com',
      apiPrefix: '/api/v1',
      auth: { type: 'static-bearer', tokenEnv: 'ORDER_API_TOKEN' },
      // (Tùy chọn) Ghi đè số VUs cho riêng staging của service này
      profiles: {
        load: [
          { duration: '1m', target: 50 },
          { duration: '3m', target: 50 },
          { duration: '30s', target: 0 },
        ],
      },
    },
    uat: {
      env: 'uat',
      baseUrl: 'https://uat-order.company.com',
      apiPrefix: '/api/v1',
      auth: {
        type: 'login-once-setup',
        loginPath: '/auth/login',
        payload: { username: 'perf_bot', password: __ENV.ORDER_PASS || '' },
        tokenPath: 'data.accessToken',
      },
    },
  },
};
```
*(Nếu một service có quá nhiều trường theo env, bạn có thể tách `config/dev.ts`, `config/staging.ts` rồi import vào `envs` trong `config/index.ts` mà không cần sửa `core/`).*

### B. Thông tin bí mật (Token, Password, API Key) → KHÔNG ghi cứng vào code
- **Khi chạy Local**: Truyền qua `-e` của k6 hoặc biến môi trường shell:
  ```bash
  k6 run -e ENV=staging -e PROFILE=smoke -e ORDER_API_TOKEN="eyJ..." services/order-service/scenarios/main.test.ts
  ```
- **Khi chạy CI/CD (GitHub Actions)**: Lưu trong **GitHub Settings → Environments (`dev` / `staging` / `uat`) → Secrets** (`SERVICE_API_TOKEN`, `NEW_RELIC_LICENSE_KEY`) — workflow sẽ tự nạp theo môi trường đang chọn.

### C. Ghi đè nhanh lúc chạy (CLI Override)
Không cần sửa file config nếu muốn test nhanh 1 URL hoặc 1 mức VU khác:
```bash
k6 run -e ENV=dev -e BASE_URL=https://pr-123.order.company.com -e VUS=20 -e DURATION=1m services/order-service/scenarios/main.test.ts
```

---

## 3. Quy trình 6 bước để thêm một Service mới

### Bước 0: Đặt tài liệu API / Tài nguyên đầu vào vào `resources/` *(khuyên làm)*
- Copy file đặc tả OpenAPI/Swagger (JSON/YAML) vào `resources/openapi/` (ví dụ `resources/openapi/openapi_order-service.json`, giống mẫu `resources/openapi/openapi_rapdem.json`).
- Nếu có Postman Collection hoặc file payload/CSV gốc, đặt tương ứng vào `resources/postman/` hoặc `resources/samples/` (xem quy ước tại [resources/README.md](../resources/README.md)).

### Bước 1: Sinh khung thư mục tự động bằng CLI
Chạy tại thư mục gốc `k6-performance-testing`:
```bash
# Tạo từ template chuẩn
npm run new-service -- --name order-service --base-url https://dev-order.company.com --api-prefix /api/v1

# Hoặc đọc trực tiếp file OpenAPI trong resources/openapi/ để trích sẵn danh sách endpoint public
npm run new-service -- --name order-service --openapi resources/openapi/openapi_order-service.json
```
*(Lệnh trên sẽ tạo đủ `services/order-service/` với `config/index.ts`, `data/`, `flows/`, `scenarios/main.test.ts`).*

### Bước 2: Chỉnh `envs` & `thresholds` trong `services/<ten-service>/config/index.ts`
- Điền đủ các môi trường cần test (`dev`, `staging`, `uat`) và chiến lược `auth` tương ứng (`none`, `static-bearer`, `login-once-setup`).
- Điều chỉnh `thresholds` theo SLA của service đó.

### Bước 3: Chuẩn bị dữ liệu test trong `services/<ten-service>/data/`
- Đặt file JSON/CSV chứa ID mẫu, payload, tài khoản test vào `data/`.
- Nạp qua `createSharedJson()` hoặc `createSharedCsv()` trong `scenarios/main.test.ts` (dùng `SharedArray` để tiết kiệm RAM khi chạy hàng trăm VUs).

### Bước 4: Viết các Flow gọi API trong `services/<ten-service>/flows/`
Sử dụng `HttpClient` từ `core/clients/http-client.ts`:
```typescript
import { check, group } from 'k6';
import { HttpClient } from '../../../core/clients/http-client.ts';

export function runOrderFlow(client: HttpClient, orderId: string): void {
  group('Order - Read Detail', () => {
    const res = client.get(`/orders/${orderId}`, {
      tagName: 'GET /orders/{id}', // Chuẩn hóa tag, KHÔNG nhét orderId vào tagName
      flow: 'order-read',
      kind: 'api',
    });
    check(res, {
      'order detail 200': (r) => r.status === 200,
    });
  });
}
```
- Nếu gọi endpoint nằm ngoài `apiPrefix` (như `/health` hoặc `/hls-edge/...`), truyền thêm `absolutePath: true`.
- Nếu endpoint có rate-limit `429`, truyền thêm `expectedRateLimit: true` để `HttpClient` đếm vào `rate_limited_429` thay vì báo sập server.

### Bước 5: Kiểm tra ở Local & Đăng ký vào GitHub Actions
1. Chạy typecheck & Smoke Test tại `d:\k6-performance-testing`:
   ```bash
   npm run typecheck
   k6 run -e ENV=dev -e PROFILE=vu1 services/order-service/scenarios/main.test.ts
   k6 run -e ENV=dev -e PROFILE=smoke services/order-service/scenarios/main.test.ts
   ```
   Kiểm tra báo cáo HTML tự sinh tại `reports/order-service/order-service-dev-smoke-<timestamp>-report.html` (hoặc `*-latest-report.html`). Lưu ý: nếu tạo service thủ công không qua `npm run new-service`, cần tạo trước thư mục `reports/<service>/` vì k6 `handleSummary` không tự tạo thư mục con.
2. Đăng ký vào CI/CD:
   - Thêm `order-service` vào danh sách `options` trong `.github/workflows/perf-manual.yml`.
   - Thêm vào `matrix.include` trong `.github/workflows/perf-nightly.yml` để chạy tự động hàng đêm.

---

## 4. Quy tắc giữ Framework luôn sạch khi mở rộng

1. **Không đưa logic riêng của service vào `core/`:** Logic đặc thù (vd cắt PNG header của HLS Rạp Đêm) đặt trong `services/<name>/flows/` hoặc `helpers/`.
2. **Không đưa ID động vào `tagName`:** Dùng `GET /orders/{id}` thay vì `GET /orders/12345` để biểu đồ và New Relic không bị nổ hàng nghìn dòng metric rác.
3. **Luôn giữ entry point là `services/<service-name>/scenarios/main.test.ts`:** Giúp `reusable-k6-perf.yml` gọi được bất kỳ service nào chỉ bằng tên `service`.
