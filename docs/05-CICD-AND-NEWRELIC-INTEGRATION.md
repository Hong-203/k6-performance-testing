# 05. Tích hợp GitHub Actions & New Relic (CI/CD & Observability)

Tài liệu hướng dẫn cấu hình tự động hóa kiểm thử hiệu năng đa service trên **GitHub Actions** và đẩy dữ liệu đo thời gian thực sang **New Relic**.

---

## Phần A. Tích hợp GitHub Actions

### 1. Kiến trúc 3 tệp Workflow

1. **`.github/workflows/reusable-k6-perf.yml`** *(Workflow lõi dùng chung)*:
   - Nhận inputs: `service`, `env`, `profile`, `enable-new-relic`, `skip-media`.
   - Cài đặt Node.js (chạy `npm ci` + `npx tsc --noEmit` để chặn lỗi cú pháp/type).
   - Cài đặt Grafana k6 chính thức (`grafana/setup-k6-action@v1`).
   - Chạy k6 với biến môi trường và secrets theo `env`, xuất báo cáo HTML + JSON vào `reports/`.
   - Upload Artifacts với `if: always()` để luôn xem được báo cáo kể cả khi bài test vượt ngưỡng threshold và làm đỏ pipeline.

2. **`.github/workflows/perf-manual.yml`** *(Chạy theo yêu cầu từ GitHub UI)*:
   - Dùng `workflow_dispatch` với các dropdown:
     - `service`: `rapdem-api`, `auth-service`, `all`...
     - `env`: `dev`, `staging`, `uat`
     - `profile`: `vu1`, `smoke`, `load`, `stress`, `spike`
     - `enable_new_relic`: `true` / `false`

3. **`.github/workflows/perf-nightly.yml`** *(Chạy định kỳ + Matrix song song)*:
   - Trigger theo lịch (`cron: '0 19 * * *'` UTC = `02:00` sáng giờ Việt Nam) trên `staging`.
   - Dùng `strategy.fail-fast: false` + `matrix.include` để test song song tất cả các service; 1 service chậm không làm hủy kết quả của các service còn lại.

### 2. Mẫu Reusable Workflow (`reusable-k6-perf.yml`)

```yaml
name: Reusable k6 Performance Test

on:
  workflow_call:
    inputs:
      service:
        required: true
        type: string
      env:
        required: false
        default: 'staging'
        type: string
      profile:
        required: false
        default: 'smoke'
        type: string
      enable-new-relic:
        required: false
        default: false
        type: boolean
      skip-media:
        required: false
        default: false
        type: boolean
    secrets:
      NEW_RELIC_LICENSE_KEY:
        required: false
      SERVICE_API_TOKEN:
        required: false

jobs:
  k6-run:
    name: k6 [${{ inputs.service }} | ${{ inputs.env }} | ${{ inputs.profile }}]
    runs-on: ubuntu-latest
    environment: ${{ inputs.env }}
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Setup Node.js & Typecheck
        uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'

      - name: Install dependencies & check TypeScript
        run: |
          npm ci
          npx tsc --noEmit

      - name: Setup Grafana k6
        uses: grafana/setup-k6-action@v1

      - name: Run k6 Test
        env:
          ENV: ${{ inputs.env }}
          PROFILE: ${{ inputs.profile }}
          SKIP_MEDIA: ${{ inputs.skip-media }}
          API_TOKEN: ${{ secrets.SERVICE_API_TOKEN }}
          K6_OTEL_EXPORTER_PROTOCOL: http/protobuf
          K6_OTEL_HTTP_EXPORTER_ENDPOINT: otlp.nr-data.net:4318
          K6_OTEL_HEADERS: api-key=${{ secrets.NEW_RELIC_LICENSE_KEY }}
          OTEL_EXPORTER_OTLP_COMPRESSION: gzip
        run: |
          mkdir -p "reports/${{ inputs.service }}"
          OTEL_FLAG=""
          if [ "${{ inputs.enable-new-relic }}" = "true" ] && [ -n "${{ secrets.NEW_RELIC_LICENSE_KEY }}" ]; then
            OTEL_FLAG="-o opentelemetry"
          fi
          k6 run $OTEL_FLAG \
            --tag service=${{ inputs.service }} \
            --tag env=${{ inputs.env }} \
            --tag profile=${{ inputs.profile }} \
            --tag test_run_id=${{ github.run_id }} \
            services/${{ inputs.service }}/scenarios/main.test.ts

      - name: Upload HTML & JSON Reports
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: k6-report-${{ inputs.service }}-${{ inputs.env }}-${{ inputs.profile }}
          path: |
            reports/**/*.html
            reports/**/*.json
          retention-days: 30
```

### 3. Quản lý Secrets & GitHub Environments
- Tạo **GitHub Environments** (`dev`, `staging`, `uat`) trong `Settings -> Environments`:
  - `NEW_RELIC_LICENSE_KEY`: Ingest License Key của New Relic.
  - `SERVICE_API_TOKEN` (hoặc token riêng từng service): Token test cho môi trường đó.
- **Khuyến nghị Runner khi chạy tải rất lớn:** GitHub-hosted runner (`ubuntu-latest`, 2–4 vCPU) chạy tốt từ `1 – 1.000 VUs` tùy độ nặng của payload. Nếu cần bắn `2.000 – 10.000+ VUs` hoặc tải media dung lượng lớn, nên dùng **Self-hosted runner** đặt cùng mạng VPC hoặc máy cấu hình cao để tránh nghẽn băng thông từ runner GitHub.

---

## Phần B. Tích hợp New Relic

### Phương án 1 (Khuyên dùng): Native OpenTelemetry (OTLP)

Từ các bản k6 hiện đại (v0.57+ / v2.x), k6 hỗ trợ xuất metric trực tiếp qua **OpenTelemetry** (`-o opentelemetry`) mà **không cần build custom Go binary bằng `xk6` và không cần chạy sidecar Docker `nri-statsd`**.

#### Cấu hình biến môi trường (US Region / Global):
```bash
K6_OTEL_EXPORTER_PROTOCOL=http/protobuf
K6_OTEL_HTTP_EXPORTER_ENDPOINT=otlp.nr-data.net:4318
K6_OTEL_HEADERS="api-key=<YOUR_NEW_RELIC_INGEST_LICENSE_KEY>"
OTEL_EXPORTER_OTLP_COMPRESSION=gzip
K6_OTEL_METRIC_PREFIX=k6_
```
*(Nếu tài khoản New Relic dùng **EU Region**, đổi endpoint thành `otlp.eu.nr-data.net:4318`. Lưu ý k6 OTLP không ghi `https://` ở biến `K6_OTEL_HTTP_EXPORTER_ENDPOINT`, chỉ ghi `host:port`).*

#### Lệnh chạy đẩy lên New Relic:
```bash
k6 run -o opentelemetry \
  --tag service=rapdem-api \
  --tag env=staging \
  --tag profile=load \
  services/rapdem-api/scenarios/main.test.ts
```

---

### Phương án 2 (Legacy): Dùng StatsD qua `xk6-output-statsd`
*(Chỉ dùng nếu hạ tầng bắt buộc qua StatsD như trong các bài hướng dẫn cũ).*
- **Lưu ý quan trọng:** Built-in StatsD output đã bị gỡ khỏi k6 chuẩn từ v0.55.0.
- Để dùng lại StatsD với k6 mới, cần:
  1. Cài Go + `xk6`, build custom k6 binary:
     `xk6 build --with github.com/LeonAdato/xk6-output-statsd@latest`
  2. Chạy container `newrelic/nri-statsd:latest` lắng nghe cổng `8125/udp` với `NR_ACCOUNT_ID` và `NR_API_KEY`.
  3. Chạy `./k6 run -o output-statsd ...` với `K6_STATSD_ADDR=localhost:8125` và `K6_STATSD_ENABLE_TAGS=true`.

---

### Truy vấn NRQL mẫu trên New Relic Dashboard

Sau khi chạy k6 với `-o opentelemetry`, có thể tạo Dashboard theo từng `service` và `env` bằng NRQL:

1. **Thông lượng (Requests/giây) theo từng Service:**
   ```sql
   SELECT rate(sum(k6_http_reqs), 1 second)
   FROM Metric
   WHERE service = 'rapdem-api' AND env = 'staging'
   FACET name TIMESERIES
   ```

2. **Độ trễ `p(95)` và `p(99)` theo từng API (`name`):**
   ```sql
   SELECT percentile(k6_http_req_duration, 95, 99)
   FROM Metric
   WHERE service = 'rapdem-api' AND env = 'staging'
   FACET name TIMESERIES
   ```

3. **So sánh độ trễ phía Client (k6) vs Backend Processing (`Server-Timing`):**
   ```sql
   SELECT percentile(k6_http_req_duration, 95) AS 'Total p95 (ms)',
          percentile(k6_backend_app_dur, 95) AS 'Backend App p95 (ms)'
   FROM Metric
   WHERE service = 'rapdem-api'
   TIMESERIES
   ```

4. **Theo dõi Số Virtual Users & Tỷ lệ lỗi thực tế vs Rate-limit `429`:**
   ```sql
   SELECT max(k6_vus) AS 'Active VUs',
          sum(k6_http_req_failed) AS 'Failed Requests',
          sum(k6_rate_limited_429) AS 'Rate Limited 429'
   FROM Metric
   WHERE service = 'rapdem-api'
   TIMESERIES
   ```
