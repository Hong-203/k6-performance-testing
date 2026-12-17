export interface HtmlReportMeta {
  service: string;
  env: string;
  profile: string;
  baseUrl: string;
  targetVUs: number;
  flows: string[];
  generatedAt: string;
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMs(val?: number): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '-';
  if (val >= 1000) return `${(val / 1000).toFixed(2)} s`;
  return `${val.toFixed(1)} ms`;
}

function fmtBytes(bytes?: number): string {
  if (!bytes) return '0 B';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(2)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(2)} MB`;
  if (bytes >= 1e3) return `${(bytes / 1e3).toFixed(1)} KB`;
  return `${bytes} B`;
}

function fmtRate(bytesPerSec?: number): string {
  if (!bytesPerSec) return '0 B/s';
  if (bytesPerSec >= 1e6) return `${(bytesPerSec / 1e6).toFixed(2)} MB/s`;
  if (bytesPerSec >= 1e3) return `${(bytesPerSec / 1e3).toFixed(0)} KB/s`;
  return `${bytesPerSec.toFixed(0)} B/s`;
}

function collectChecks(
  group: any,
  prefix = ''
): Array<{ group: string; name: string; passes: number; fails: number }> {
  const out: Array<{ group: string; name: string; passes: number; fails: number }> = [];
  if (!group) return out;
  const gname = group.name || '';
  const cur = prefix && gname ? `${prefix} › ${gname}` : gname || prefix;
  const checks = group.checks || {};
  const checkList = Array.isArray(checks) ? checks : Object.values(checks);
  for (const c of checkList as any[]) {
    out.push({
      group: cur || 'Mặc định',
      name: c.name || '',
      passes: c.passes || 0,
      fails: c.fails || 0,
    });
  }
  const sub = group.groups || {};
  const subList = Array.isArray(sub) ? sub : Object.values(sub);
  for (const g of subList as any[]) {
    out.push(...collectChecks(g, cur));
  }
  return out;
}

function renderLatencyBreakdownSvg(metrics: Record<string, any>): string {
  const items = [
    { label: 'Backend App (Server-Timing)', key: 'backend_app_dur', color: '#22c55e' },
    { label: 'Chờ byte đầu (TTFB)', key: 'http_req_waiting', color: '#38bdf8' },
    { label: 'Tải dữ liệu (Receiving)', key: 'http_req_receiving', color: '#f59e0b' },
    { label: 'Tổng độ trễ API (kind:api)', key: 'http_req_duration{kind:api}', color: '#a78bfa' },
    { label: 'Tổng độ trễ chung', key: 'http_req_duration', color: '#f472b6' },
  ].filter((it) => metrics[it.key]?.values && typeof metrics[it.key].values['p(95)'] === 'number');

  if (!items.length) return '<p class="muted">Không có dữ liệu độ trễ.</p>';

  const W = 560;
  const rowH = 38;
  const padL = 185;
  const padR = 72;
  const H = items.length * rowH + 34;
  const iw = W - padL - padR;
  const maxVal = Math.max(...items.map((it) => metrics[it.key].values['p(95)'] || 0), 200);

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">`;
  const ref200 = padL + (Math.min(200, maxVal) / maxVal) * iw;
  if (maxVal >= 200) {
    svg += `<line x1="${ref200.toFixed(1)}" y1="6" x2="${ref200.toFixed(1)}" y2="${H - 22}" stroke="#475569" stroke-dasharray="3,3"/>`;
    svg += `<text x="${ref200.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#94a3b8" font-size="10">200ms</text>`;
  }

  items.forEach((it, idx) => {
    const v = metrics[it.key].values;
    const p95 = v['p(95)'] || 0;
    const avg = v.avg || 0;
    const y = 12 + idx * rowH;
    const wBar = Math.max(4, (p95 / maxVal) * iw);
    svg += `<text x="${padL - 10}" y="${y + 15}" text-anchor="end" fill="#cbd5e1" font-size="11.5">${escapeHtml(it.label)}</text>`;
    svg += `<rect x="${padL}" y="${y + 3}" width="${wBar.toFixed(1)}" height="18" rx="4" fill="${it.color}"><title>p95: ${fmtMs(p95)} | avg: ${fmtMs(avg)}</title></rect>`;
    svg += `<text x="${(padL + wBar + 6).toFixed(1)}" y="${y + 16}" fill="#e2e8f0" font-size="11" font-weight="600">${fmtMs(p95)}</text>`;
  });
  svg += '</svg>';
  return svg;
}

interface FlowStat {
  flow: string;
  avg?: number;
  med?: number;
  p90?: number;
  p95?: number;
  p99?: number;
  max?: number;
  beP95?: number;
  beAvg?: number;
}

function renderFlowChartSvg(flowStats: FlowStat[]): string {
  const active = flowStats.filter((f) => typeof f.p95 === 'number' && f.max && f.max > 0);
  if (!active.length) {
    return '<p class="muted">Chưa có số liệu tách theo flow (hãy khai báo <code>flows: [...]</code> trong <code>config/index.ts</code> của service).</p>';
  }

  const W = 560;
  const H = 240;
  const pad = { t: 22, r: 20, b: 44, l: 52 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const maxVal = Math.max(...active.map((f) => f.p95 || 0), 250);

  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">`;
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + ih - (ih * i) / 4;
    const v = (maxVal * i) / 4;
    svg += `<line x1="${pad.l}" y1="${y}" x2="${W - pad.r}" y2="${y}" stroke="#334155" stroke-dasharray="3,3"/>`;
    svg += `<text x="${pad.l - 6}" y="${y + 4}" text-anchor="end" fill="#94a3b8" font-size="10.5">${fmtMs(v)}</text>`;
  }

  if (maxVal >= 200) {
    const y200 = pad.t + ih - (200 / maxVal) * ih;
    svg += `<line x1="${pad.l}" y1="${y200.toFixed(1)}" x2="${W - pad.r}" y2="${y200.toFixed(1)}" stroke="#22c55e" stroke-dasharray="4,3" opacity="0.7"/>`;
    svg += `<text x="${W - pad.r}" y="${(y200 - 4).toFixed(1)}" text-anchor="end" fill="#4ade80" font-size="10">Mốc 200ms</text>`;
  }

  const bw = Math.min(44, Math.max(18, Math.floor(iw / active.length / 1.8)));
  active.forEach((f, idx) => {
    const p95 = f.p95 || 0;
    const cx = pad.l + (iw / active.length) * (idx + 0.5);
    const h = Math.max(3, (p95 / maxVal) * ih);
    const x = cx - bw / 2;
    const y = pad.t + ih - h;
    const color = p95 < 200 ? '#22c55e' : p95 < 500 ? '#38bdf8' : '#f59e0b';
    svg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw}" height="${h.toFixed(1)}" rx="4" fill="${color}"><title>${escapeHtml(f.flow)}: p95=${fmtMs(p95)} | avg=${fmtMs(f.avg)}</title></rect>`;
    svg += `<text x="${cx.toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="10">${fmtMs(p95)}</text>`;
    svg += `<text x="${cx.toFixed(1)}" y="${H - 14}" text-anchor="middle" fill="#cbd5e1" font-size="10.5">${escapeHtml(f.flow)}</text>`;
  });

  svg += '</svg>';
  return svg;
}

export function renderHtmlReport(data: any, meta: HtmlReportMeta): string {
  const metrics = data?.metrics || {};
  const totalReqs = metrics.http_reqs?.values?.count ?? 0;
  const rps = metrics.http_reqs?.values?.rate ?? 0;
  const iterCount = metrics.iterations?.values?.count ?? 0;
  const iterRate = metrics.iterations?.values?.rate ?? 0;
  const iterAvg = metrics.iteration_duration?.values?.avg;
  const iterP95 = metrics.iteration_duration?.values?.['p(95)'];
  const failRate = metrics.http_req_failed?.values?.rate ?? 0;
  const failCount = metrics.http_req_failed?.values?.passes ?? 0;
  const checkPassRate = metrics.checks?.values?.rate ?? 1;
  const checkPasses = metrics.checks?.values?.passes ?? 0;
  const checkFails = metrics.checks?.values?.fails ?? 0;

  const p95All = metrics.http_req_duration?.values?.['p(95)'];
  const p99All = metrics.http_req_duration?.values?.['p(99)'];
  const avgAll = metrics.http_req_duration?.values?.avg;
  const p95Api = metrics['http_req_duration{kind:api}']?.values?.['p(95)'];
  const p99Api = metrics['http_req_duration{kind:api}']?.values?.['p(99)'];
  const avgApi = metrics['http_req_duration{kind:api}']?.values?.avg;
  const p95Media = metrics['http_req_duration{kind:media}']?.values?.['p(95)'];
  const avgMedia = metrics['http_req_duration{kind:media}']?.values?.avg;
  const maxMedia = metrics['http_req_duration{kind:media}']?.values?.max ?? 0;

  const p95Backend = metrics.backend_app_dur?.values?.['p(95)'];
  const avgBackend = metrics.backend_app_dur?.values?.avg;
  const maxBackend = metrics.backend_app_dur?.values?.max;
  const waitP95 = metrics.http_req_waiting?.values?.['p(95)'];
  const waitAvg = metrics.http_req_waiting?.values?.avg;
  const recvP95 = metrics.http_req_receiving?.values?.['p(95)'];
  const recvAvg = metrics.http_req_receiving?.values?.avg;
  const count429 = metrics.rate_limited_429?.values?.count ?? 0;
  const bytesRecv = metrics.data_received?.values?.count ?? 0;
  const rateRecv = metrics.data_received?.values?.rate ?? 0;
  const bytesSent = metrics.data_sent?.values?.count ?? 0;
  const vusMax = metrics.vus_max?.values?.max ?? meta.targetVUs;

  // Thu thập SLA Thresholds (ẩn các telemetry helper 60000ms của flow)
  const thresholdRows: string[] = [];
  let failedGates = 0;
  for (const [metricName, mObj] of Object.entries<any>(metrics)) {
    const ths = mObj?.thresholds;
    if (!ths) continue;
    for (const [expr, thState] of Object.entries<any>(ths)) {
      if (expr === 'p(95)<60000' && metricName.includes('{flow:')) continue;
      const ok = Boolean(thState?.ok);
      if (!ok) failedGates++;
      thresholdRows.push(
        `<tr><td><code>${escapeHtml(metricName)}</code></td><td><code>${escapeHtml(expr)}</code></td><td><span class="badge ${ok ? 'badge-ok' : 'badge-warn'}">${ok ? 'ĐẠT (PASS)' : 'VƯỢT NGƯỠNG'}</span></td></tr>`
      );
    }
  }

  // Phân tích tự động điểm nghẽn cho phiên chạy này
  const hasMedia = maxMedia > 0;
  const apiP95Val = p95Api ?? p95All ?? 0;
  const apiP99Val = p99Api ?? p99All ?? 0;
  const apiUnder500 = apiP95Val < 500;
  const apiUnder200 = apiP95Val <= 200;
  const apiUnder210 = apiP99Val <= 210;
  const diagnosisNotes: string[] = [];
  if (failedGates === 0 && failRate < 0.01) {
    diagnosisNotes.push(
      `<strong>Hệ thống đạt toàn bộ Quality Gates:</strong> Tỷ lệ lỗi HTTP là <strong>${(failRate * 100).toFixed(2)}%</strong>, tỷ lệ check pass <strong>${(checkPassRate * 100).toFixed(2)}%</strong> ở tải tối đa <strong>${vusMax} VUs</strong> (${rps.toFixed(1)} req/s).`
    );
  } else {
    diagnosisNotes.push(
      `<strong>Cảnh báo ngưỡng SLA (${failedGates} ngưỡng vượt):</strong> Tỷ lệ lỗi HTTP <strong>${(failRate * 100).toFixed(2)}%</strong> (${failCount} lỗi), kiểm tra bảng Quality Gates bên dưới để xem chi tiết.`
    );
  }

  if (typeof p95Backend === 'number' && p95Backend > 0) {
    diagnosisNotes.push(
      `<strong>Xử lý nội bộ Backend (<code>Server-Timing</code>):</strong> avg <strong>${fmtMs(avgBackend)}</strong>, p(95) <strong>${fmtMs(p95Backend)}</strong>${p95Backend < 50 ? ' (rất nhanh, chưa nghẽn DB/App).' : p95Backend > 200 ? ' (đã vượt 200ms — cần kiểm tra query DB hoặc logic backend).' : ' (ổn định).'}`
    );
  }

  if (typeof recvP95 === 'number' && typeof waitP95 === 'number' && recvP95 > waitP95 * 2 && recvP95 > 300) {
    diagnosisNotes.push(
      `<strong>Thời gian tải payload/body cao (<code>receiving p95 = ${fmtMs(recvP95)}</code> vs <code>TTFB p95 = ${fmtMs(waitP95)}</code>):</strong> Độ trễ chủ yếu nằm ở khâu truyền tải dữ liệu lớn hoặc băng thông tải về (<code>${fmtRate(rateRecv)}</code>), không phải do server xử lý chậm.`
    );
  }

  if (count429 > 0) {
    diagnosisNotes.push(
      `<strong>Cơ chế chống spam (429):</strong> Server đã trả <code>429 Too Many Requests</code> <strong>${count429} lần</strong> trên các API giới hạn tần suất (được tách riêng để không làm nhiễu tỷ lệ lỗi hệ thống).`
    );
  }

  // Thống kê theo từng Flow (< 200ms check)
  const flowNames = new Set<string>(meta.flows || []);
  for (const key of Object.keys(metrics)) {
    const m = key.match(/^http_req_duration\{flow:([^}]+)\}$/);
    if (m) flowNames.add(m[1]);
  }

  const flowStats: FlowStat[] = Array.from(flowNames).map((flow) => {
    const dur = metrics[`http_req_duration{flow:${flow}}`]?.values || {};
    const be = metrics[`backend_app_dur{flow:${flow}}`]?.values || {};
    return {
      flow,
      avg: dur.avg,
      med: dur.med,
      p90: dur['p(90)'],
      p95: dur['p(95)'],
      p99: dur['p(99)'],
      max: dur.max,
      beP95: be['p(95)'],
      beAvg: be.avg,
    };
  });

  const flowRowsHtml = flowStats
    .map((f) => {
      if (!f.max || f.max === 0) {
        return `<tr><td><strong>${escapeHtml(f.flow)}</strong></td><td colspan="7" class="muted">Không phát sinh request trong lần chạy này</td></tr>`;
      }
      const p95 = f.p95 ?? 0;
      const p99 = f.p99 ?? 0;
      const badge =
        p95 <= 200 && p99 <= 210
          ? '<span class="badge badge-ok">Đạt &le; 200ms / p99 &le; 210ms</span>'
          : p95 <= 210
            ? '<span class="badge badge-info">Cảnh báo (200–210ms)</span>'
            : '<span class="badge badge-warn">Vượt &gt; 210ms</span>';
      return `<tr>
        <td><strong>${escapeHtml(f.flow)}</strong></td>
        <td>${badge}</td>
        <td>${fmtMs(f.avg)}</td>
        <td>${fmtMs(f.med)}</td>
        <td><strong>${fmtMs(f.p95)}</strong></td>
        <td><strong>${fmtMs(f.p99)}</strong></td>
        <td>${fmtMs(f.max)}</td>
        <td>${typeof f.beP95 === 'number' && f.max > 0 ? `${fmtMs(f.beP95)} <small class="muted">(avg ${fmtMs(f.beAvg)})</small>` : '<span class="muted">-</span>'}</td>
      </tr>`;
    })
    .join('\n');

  const checks = collectChecks(data?.root_group);
  const checkRows = checks
    .map((c) => {
      const total = c.passes + c.fails;
      const pct = total > 0 ? ((c.passes / total) * 100).toFixed(1) : '100.0';
      return `<tr>
        <td><small class="muted">${escapeHtml(c.group)}</small></td>
        <td><code>${escapeHtml(c.name)}</code></td>
        <td class="val-good">${c.passes.toLocaleString()}</td>
        <td class="${c.fails > 0 ? 'val-bad' : 'muted'}">${c.fails.toLocaleString()}</td>
        <td>${pct}%</td>
      </tr>`;
    })
    .join('\n');

  const bandwidthMbps = ((rateRecv * 8) / 1e6).toFixed(1);

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Báo cáo Hiệu năng — ${escapeHtml(meta.service)} (${escapeHtml(meta.env)} / ${escapeHtml(meta.profile)})</title>
  <style>
    :root {
      --bg:#0f172a; --surface:#1e293b; --surface2:#263348; --bd:#334155;
      --txt:#f1f5f9; --muted:#94a3b8; --acc:#38bdf8; --ok:#22c55e; --warn:#f59e0b; --bad:#ef4444;
    }
    * { box-sizing:border-box; }
    body {
      margin:0; padding:26px 18px 56px;
      font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
      background:var(--bg); color:var(--txt); line-height:1.6;
    }
    .container { max-width:1240px; margin:0 auto; }
    header {
      background:linear-gradient(135deg,#1e293b 0%,#0f172a 100%);
      border:1px solid var(--bd); border-radius:16px; padding:24px 28px; margin-bottom:22px;
    }
    header h1 { margin:0 0 8px; font-size:24px; color:#fff; }
    .meta { display:flex; flex-wrap:wrap; gap:14px; font-size:13.5px; color:var(--muted); }
    .meta code, code { background:rgba(56,189,248,0.12); color:var(--acc); padding:2px 7px; border-radius:6px; font-size:12.5px; }
    .kpi-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(230px,1fr)); gap:16px; margin-bottom:22px; }
    .kpi { background:var(--surface); border:1px solid var(--bd); border-radius:14px; padding:18px 20px; }
    .kpi-label { font-size:13px; color:var(--muted); margin-bottom:6px; }
    .kpi-val { font-size:23px; font-weight:700; color:#fff; }
    .kpi-sub { font-size:12.5px; color:var(--muted); margin-top:6px; }
    .card { background:var(--surface); border:1px solid var(--bd); border-radius:16px; padding:22px 24px; margin-bottom:20px; }
    .card h2 { margin:0 0 14px; font-size:18px; color:#fff; }
    .grid-2 { display:grid; grid-template-columns:1fr 1fr; gap:20px; }
    @media (max-width:920px) { .grid-2 { grid-template-columns:1fr; } }
    table { width:100%; border-collapse:collapse; font-size:13.5px; }
    th, td { padding:10px 12px; border-bottom:1px solid var(--bd); text-align:left; vertical-align:top; }
    th { background:var(--surface2); color:#cbd5e1; font-weight:600; }
    tr:hover td { background:rgba(255,255,255,0.02); }
    .badge { display:inline-block; padding:2px 9px; border-radius:999px; font-size:11.5px; font-weight:600; }
    .badge-ok { background:rgba(34,197,94,0.16); color:#4ade80; border:1px solid rgba(34,197,94,0.3); }
    .badge-info { background:rgba(56,189,248,0.16); color:#38bdf8; border:1px solid rgba(56,189,248,0.3); }
    .badge-warn { background:rgba(239,68,68,0.16); color:#f87171; border:1px solid rgba(239,68,68,0.3); }
    .val-good { color:#4ade80; font-weight:600; }
    .val-mid { color:#fbbf24; font-weight:600; }
    .val-bad { color:#f87171; font-weight:600; }
    .muted { color:var(--muted); }
    .callout {
      border-left:4px solid var(--acc); background:rgba(56,189,248,0.08);
      padding:14px 18px; border-radius:0 10px 10px 0;
    }
    .callout.good { border-left-color:var(--ok); background:rgba(34,197,94,0.08); }
    .callout.warn { border-left-color:var(--warn); background:rgba(245,158,11,0.08); }
    .callout ul { margin:0; padding-left:18px; }
    .callout li { margin-bottom:6px; }
    .chart-box { width:100%; overflow-x:auto; }
  </style>
</head>
<body>
<div class="container">
  <header>
    <h1>Báo cáo Kiểm thử Hiệu năng — ${escapeHtml(meta.service)}</h1>
    <div class="meta">
      <span>Mục tiêu: <code>${escapeHtml(meta.baseUrl)}</code></span>
      <span>Môi trường: <code>${escapeHtml(meta.env)}</code></span>
      <span>Profile: <code>${escapeHtml(meta.profile)}</code> (max <strong>${vusMax} VUs</strong>)</span>
      <span>Thời điểm xuất: <code>${escapeHtml(meta.generatedAt)}</code></span>
    </div>
  </header>

  <section class="kpi-grid">
    <div class="kpi">
      <div class="kpi-label">Tổng Request &amp; Thông lượng</div>
      <div class="kpi-val">${totalReqs.toLocaleString()} req</div>
      <div class="kpi-sub"><strong>${rps.toFixed(2)} req/s</strong> · ${iterCount.toLocaleString()} vòng lặp (${iterRate.toFixed(2)}/s)</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Độ ổn định &amp; Kiểm tra (Checks)</div>
      <div class="kpi-val ${failRate < 0.01 ? 'val-good' : 'val-bad'}">${(failRate * 100).toFixed(2)}% lỗi</div>
      <div class="kpi-sub">Checks pass: <strong>${(checkPassRate * 100).toFixed(2)}%</strong> (${checkPasses}/${checkPasses + checkFails}) · 429: ${count429}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Độ trễ API JSON (<code>kind:api</code>)</div>
      <div class="kpi-val ${apiUnder200 && apiUnder210 ? 'val-good' : apiUnder500 ? 'val-mid' : 'val-bad'}">${fmtMs(p95Api ?? p95All)} <small style="font-size:13px;font-weight:400">(p95)</small></div>
      <div class="kpi-sub">p99: ${fmtMs(p99Api ?? p99All)} · avg: ${fmtMs(avgApi ?? avgAll)}${hasMedia ? ` · Media p95: ${fmtMs(p95Media)}` : ''}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Backend App (<code>Server-Timing</code>) &amp; Băng thông</div>
      <div class="kpi-val val-good">${fmtMs(p95Backend)} <small style="font-size:13px;font-weight:400">(p95)</small></div>
      <div class="kpi-sub">Backend avg: ${fmtMs(avgBackend)} · Nhận: ${fmtBytes(bytesRecv)} (${fmtRate(rateRecv)} ~ ${bandwidthMbps} Mbps)</div>
    </div>
  </section>

  <section class="card">
    <h2>1. Kết luận nhanh &amp; Chẩn đoán tự động</h2>
    <div class="callout ${failedGates === 0 && failRate < 0.01 ? 'good' : 'warn'}">
      <ul>
        ${diagnosisNotes.map((n) => `<li>${n}</li>`).join('\n')}
      </ul>
    </div>
  </section>

  <section class="card">
    <h2>2. Bảng Chỉ số Tổng hợp Chi tiết</h2>
    <table>
      <thead>
        <tr>
          <th>Chỉ số (Metric)</th>
          <th>Giá trị đo được</th>
          <th>Chi tiết phân vị / Tốc độ</th>
          <th>Nhận định</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Vòng lặp hoàn thành</strong> (<code>iterations</code>)</td>
          <td><strong>${iterCount.toLocaleString()}</strong> lượt</td>
          <td>${iterRate.toFixed(2)} lượt/s</td>
          <td>Chạy với tối đa <strong>${vusMax} VUs</strong> đồng thời</td>
        </tr>
        <tr>
          <td><strong>Thời gian 1 vòng lặp</strong> (<code>iteration_duration</code>)</td>
          <td>avg <strong>${fmtMs(iterAvg)}</strong></td>
          <td>p95: ${fmtMs(iterP95)}</td>
          <td>Thời gian hoàn tất trọn 1 hành trình user</td>
        </tr>
        <tr>
          <td><strong>Tổng Request &amp; Thông lượng</strong> (<code>http_reqs</code>)</td>
          <td><strong>${totalReqs.toLocaleString()}</strong> req</td>
          <td><strong>${rps.toFixed(2)} req/s</strong></td>
          <td>Tốc độ xử lý trung bình của lần chạy</td>
        </tr>
        <tr>
          <td><strong>Lưu lượng mạng</strong> (<code>data_received</code> / <code>sent</code>)</td>
          <td>Nhận: <strong>${fmtBytes(bytesRecv)}</strong></td>
          <td><strong>${fmtRate(rateRecv)}</strong> (~${bandwidthMbps} Mbps) · Gửi: ${fmtBytes(bytesSent)}</td>
          <td>Tổng dữ liệu truyền tải qua mạng</td>
        </tr>
        <tr>
          <td><strong>Backend Processing</strong> (<code>backend_app_dur</code>)</td>
          <td>avg <strong>${fmtMs(avgBackend)}</strong></td>
          <td>p95: <strong>${fmtMs(p95Backend)}</strong> · max: ${fmtMs(maxBackend)}</td>
          <td>Thời gian xử lý thuần trong code backend (không tính mạng)</td>
        </tr>
        <tr>
          <td><strong>Độ trễ API JSON</strong> (<code>kind:api</code>)</td>
          <td>avg <strong>${fmtMs(avgApi ?? avgAll)}</strong></td>
          <td>p95: <strong>${fmtMs(p95Api ?? p95All)}</strong> · p99: <strong>${fmtMs(p99Api ?? p99All)}</strong></td>
          <td>${apiUnder200 && apiUnder210 ? '<span class="badge badge-ok">Đạt &le; 200ms / p99 &le; 210ms</span>' : apiUnder500 ? '<span class="badge badge-warn">Vượt SLA 200/210ms</span>' : '<span class="badge badge-warn">Chậm</span>'}</td>
        </tr>
        ${
          hasMedia
            ? `<tr>
          <td><strong>Độ trễ Media / Video</strong> (<code>kind:media</code>)</td>
          <td>avg <strong>${fmtMs(avgMedia)}</strong></td>
          <td>p95: <strong>${fmtMs(p95Media)}</strong> · max: ${fmtMs(maxMedia)}</td>
          <td>${(p95Media ?? 0) < 4000 ? '<span class="badge badge-ok">&lt; 4s</span>' : '<span class="badge badge-warn">Nguy cơ buffering</span>'}</td>
        </tr>`
            : ''
        }
        <tr>
          <td><strong>TTFB vs Nhận dữ liệu</strong></td>
          <td>wait p95: <strong>${fmtMs(waitP95)}</strong></td>
          <td>recv p95: <strong>${fmtMs(recvP95)}</strong> (wait avg ${fmtMs(waitAvg)}, recv avg ${fmtMs(recvAvg)})</td>
          <td>Tách thời gian chờ server phản hồi vs tải body</td>
        </tr>
      </tbody>
    </table>
  </section>

  <div class="grid-2">
    <section class="card">
      <h2>3. Biểu đồ Phân rã Độ trễ p(95)</h2>
      <p class="muted" style="font-size:12.5px;margin-top:0">So sánh xử lý nội bộ backend, chờ TTFB, tải body và tổng độ trễ.</p>
      <div class="chart-box">${renderLatencyBreakdownSvg(metrics)}</div>
    </section>
    <section class="card">
      <h2>4. Biểu đồ Độ trễ p(95) theo từng Flow</h2>
      <p class="muted" style="font-size:12.5px;margin-top:0">Xanh lá: &lt; 200ms · Xanh dương: &lt; 500ms · Cam: &ge; 500ms.</p>
      <div class="chart-box">${renderFlowChartSvg(flowStats)}</div>
    </section>
  </div>

  <section class="card">
    <h2>5. Thống kê theo từng Nhóm Chức năng / Flow &amp; Mốc SLA &le; 200ms (Max 210ms)</h2>
    <table>
      <thead>
        <tr>
          <th>Flow / Nhóm chức năng</th>
          <th>Đánh giá SLA (&le;200 / &le;210ms)</th>
          <th>avg</th>
          <th>med</th>
          <th>p(95)</th>
          <th>p(99)</th>
          <th>max</th>
          <th>Backend App p(95)</th>
        </tr>
      </thead>
      <tbody>
        ${flowRowsHtml || '<tr><td colspan="8" class="muted">Chưa cấu hình flows trong config/index.ts</td></tr>'}
      </tbody>
    </table>
  </section>

  <section class="card">
    <h2>6. Quality Gates (Ngưỡng SLA của Service)</h2>
    <table>
      <thead><tr><th>Metric</th><th>Điều kiện</th><th>Kết quả</th></tr></thead>
      <tbody>${thresholdRows.join('\n') || '<tr><td colspan="3" class="muted">Không có ngưỡng SLA được cấu hình</td></tr>'}</tbody>
    </table>
  </section>

  <section class="card">
    <h2>7. Chi tiết Toàn bộ Functional Checks (${checks.length})</h2>
    <table>
      <thead><tr><th>Nhóm</th><th>Check</th><th>Pass</th><th>Fail</th><th>Tỷ lệ</th></tr></thead>
      <tbody>${checkRows || '<tr><td colspan="5" class="muted">Không có check nào</td></tr>'}</tbody>
    </table>
  </section>
</div>
</body>
</html>`;
}
