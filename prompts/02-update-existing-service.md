# Prompt: Cập nhật / Mở rộng một Hệ thống Đã Có trong Framework k6

> **Cách dùng:** Copy toàn bộ nội dung trong khung bên dưới, điền tên service và các thay đổi cần cập nhật rồi gửi cho AI Agent đang mở workspace `k6-performance-testing`.

```markdown
Hãy cập nhật và nâng cấp kịch bản kiểm thử hiệu năng cho service đã có: **`services/[tên-service-hiện-tại]/`** (tuân thủ cấu trúc `core/` và quy ước trong `docs/01-ARCHITECTURE-AND-DESIGN.md`, `docs/04-SERVICE-ONBOARDING-GUIDE.md`).

### 1. Thông tin cần cập nhật
- **Service mục tiêu**: `services/[tên-service-hiện-tại]/`
- **Loại thay đổi** *(giữ lại những mục bạn cần)*:
  1. **Thay đổi / Bổ sung API**:
     - Tài liệu OpenAPI mới trong `resources/openapi/` (nếu có): `@[resources/openapi/ten-file-moi.json]`
     - Tài liệu bổ sung trong `resources/postman/` hoặc `resources/samples/` (nếu có): `[đường dẫn hoặc "không có"]`
     - Endpoint mới cần thêm: `[ví dụ: POST /orders/{id}/cancel -> 200]`
     - Endpoint đổi đường dẫn / payload / validation: `[ví dụ: /ad-events đổi thành /ads/events; payload thêm trường campaignId]`
     - Endpoint đã bỏ (cần xóa khỏi flow): `[ví dụ: GET /old-endpoint]`
  2. **Cập nhật Môi trường (`envs`) hoặc Auth**:
     - Thêm / sửa env (`dev` / `staging` / `uat` / `prod`): `[url mới, apiPrefix, defaultHeaders]`
     - Đổi Auth strategy: `[none | static-bearer | login-once-setup]`
  3. **Cập nhật Tải, Ngưỡng SLA (`thresholds`) hoặc Dữ liệu test (`data/`)**:
     - Sửa thresholds: `[ví dụ: hạ API p95 xuống < 250ms]`
     - Sửa Load Profile riêng cho service: `[ví dụ: load lên 80 VUs trong 5 phút]`
     - Cập nhật test data: `[từ khóa search mới, danh sách ID mới, CSV user mới]`
  4. **Thêm Flow / Kịch bản mới**:
     - `[Ví dụ: thêm flow xem video liên tục kéo mỗi 4s/segment, hoặc chia tỉ lệ % giữa user đọc và user ghi]`

---

### 2. Yêu cầu thực hiện bắt buộc
1. **Đọc trước code hiện tại** của `services/[tên-service-hiện-tại]/` (`config/index.ts`, `data/`, `flows/`, `scenarios/main.test.ts`) và chỉ sửa đúng phạm vi liên quan, giữ nguyên các phần không đổi.
2. Đảm bảo tuân thủ chuẩn framework:
   - Mọi HTTP call dùng `HttpClient` trong `core/clients/http-client.ts`.
   - `tagName` giữ dạng template chuẩn hóa (không chứa ID động), phân loại rõ `kind` (`api` / `media` / `auth`), bật `expectedRateLimit: true` cho API có giới hạn tần suất `429`.
   - Cập nhật mảng `flows: [...]` trong `services/[tên-service-hiện-tại]/config/index.ts` khớp với mọi `flow` mới/sửa để báo cáo HTML tự động vẽ biểu đồ và thống kê `< 200ms` theo từng flow.
   - Không hardcode secrets/tokens vào git (đọc qua `__ENV`).
   - Dữ liệu lớn nạp qua `SharedArray` (`createSharedJson` / `createSharedCsv`).
3. Nếu thay đổi tên service, env mới hoặc cách chạy CI, kiểm tra đồng bộ lại `.github/workflows/perf-manual.yml` và `.github/workflows/perf-nightly.yml`.
4. **Kiểm chứng sau khi sửa**:
   - Chạy `npm run typecheck` (`tsc --noEmit`) đảm bảo 0 lỗi TypeScript.
   - Chạy test thực tế nhẹ (ví dụ `k6 run -e ENV=dev -e PROFILE=vu1 services/[tên-service-hiện-tại]/scenarios/main.test.ts` hoặc `smoke`) để xác nhận toàn bộ check mới/cũ pass 100%, không lỗi `400/404/5xx`, và xuất thành công HTML + JSON report trong `reports/<service>/` (đảm bảo thư mục `reports/<service>/` đã tồn tại trước khi chạy).
   - Tóm tắt rõ: API nào đã thêm/sửa/xóa, kết quả chạy kiểm chứng thực tế, và lưu ý (nếu có thay đổi biến môi trường/secrets).
```
