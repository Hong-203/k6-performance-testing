# Thư mục Tài nguyên Đầu vào (`resources/`)

Đây là nơi lưu trữ tập trung các **tài liệu đặc tả API, file mẫu và dữ liệu tham chiếu** của các service trước khi đưa vào tạo hoặc cập nhật kịch bản kiểm thử hiệu năng trong `services/`.

---

## 1. Cấu trúc thư mục

```text
resources/
├── openapi/                   # File OpenAPI / Swagger (.json, .yaml) của từng service
│   └── openapi_rapdem.json    # Ví dụ: đặc tả API Rạp Đêm
├── postman/                   # (Tùy chọn) File Postman Collection export (.json)
├── samples/                   # (Tùy chọn) File dữ liệu mẫu, payload lớn, CSV gốc, tài liệu PDF/MD
└── README.md
```

---

## 2. Quy ước đặt tên & sử dụng

1. **Đặt tên rõ ràng theo service**:
   - Ví dụ: `resources/openapi/openapi_order-service.json` hoặc `resources/openapi/order-service.v1.json`.
   - Khi có phiên bản mới của API, bạn có thể cập nhật đè hoặc lưu kèm phiên bản (`openapi_rapdem_v2.json`) để AI / script đối chiếu.
2. **Dùng với CLI generator (`npm run new-service`)**:
   ```bash
   npm run new-service -- --name order-service --openapi resources/openapi/openapi_order-service.json
   ```
   Lệnh này sẽ tự động quét các endpoint public trong file OpenAPI và xuất ra `services/order-service/data/openapi-public-endpoints.json` làm khung sẵn.
3. **Dùng với AI Prompts (`prompts/`)**:
   - Khi dùng [01-onboard-new-service.md](../prompts/01-onboard-new-service.md) hoặc [02-update-existing-service.md](../prompts/02-update-existing-service.md), chỉ cần điền đường dẫn file trong `resources/` (ví dụ `resources/openapi/openapi_rapdem.json`) để AI tự đọc schema, method, tham số, header, rate-limit và status code chuẩn xác.
4. **Lưu ý bảo mật**:
   - Không đặt file `.env`, password thật hay API key/token production vào `resources/`. Nếu có export Postman Collection, hãy xóa sạch biến secret trước khi commit.
