import fs from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key.startsWith('--')) {
      const name = key.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      args[name] = val;
    }
  }
  return args;
}

function escapeHtml(val) {
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMs(ms) {
  if (typeof ms !== 'number' || Number.isNaN(ms)) return '-';
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${ms.toFixed(1)} ms`;
}

function fmtBytes(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function findLatestSummary(reportsDir, service, env, profile) {
  const prefix = `${service}-${env}-${profile}-`;
  const serviceDir = path.join(reportsDir, service);
  const searchDirs = fs.existsSync(serviceDir) ? [serviceDir, reportsDir] : [reportsDir];

  for (const dir of searchDirs) {
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith(prefix) && f.endsWith('-summary.json') && !f.includes('-latest-'))
      .sort()
      .reverse();

    if (files.length === 0) continue;
    const jsonFile = files[0];
    const htmlCandidate = jsonFile.replace(/-summary\.json$/, '-report.html');
    const latestHtmlCandidate = `${prefix}latest-report.html`;
    const htmlFile = fs.existsSync(path.join(dir, htmlCandidate))
      ? htmlCandidate
      : fs.existsSync(path.join(dir, latestHtmlCandidate))
        ? latestHtmlCandidate
        : null;

    return { dir, jsonFile, htmlFile };
  }

  return null;
}

function extractRunRecord(reportsDir, service, env, profile) {
  const match = findLatestSummary(reportsDir, service, env, profile);
  if (!match) return null;

  const raw = JSON.parse(fs.readFileSync(path.join(match.dir, match.jsonFile), 'utf8'));
  const m = raw.metrics || {};

  const vusMax = m.vus_max?.values?.max ?? m.vus?.values?.max ?? 1;
  const durationSec = (raw.state?.testRunDurationMs || 0) / 1000;
  const reqs = m.http_reqs?.values?.count ?? 0;
  const rps = m.http_reqs?.values?.rate ?? 0;
  const errRate = m.http_req_failed?.values?.rate ?? 0;
  const chkRate = m.checks?.values?.rate ?? 1;
  const r429 = m.rate_limited_429?.values?.count ?? 0;
  const dataBytes = m.data_received?.values?.count ?? 0;

  const apiValues = (m['http_req_duration{kind:api}'] || m.http_req_duration)?.values || {};
  const mediaValues = m['http_req_duration{kind:media}']?.values || {};
  const beValues = m.backend_app_dur?.values || {};
  const ttfbValues = m.http_req_waiting?.values || {};

  const gates = [];
  for (const [metricName, metricObj] of Object.entries(m)) {
    const th = metricObj?.thresholds;
    if (!th) continue;
    for (const [expr, res] of Object.entries(th)) {
      gates.push({ metric: metricName, expr, ok: Boolean(res?.ok) });
    }
  }

  const flowStats = [];
  for (const [metricName, metricObj] of Object.entries(m)) {
    const fm = metricName.match(/^http_req_duration\{flow:([^}]+)\}$/);
    if (!fm) continue;
    const flow = fm[1];
    const v = metricObj?.values || {};
    const be = m[`backend_app_dur{flow:${flow}}`]?.values || {};
    flowStats.push({
      flow,
      avg: v.avg,
      med: v.med,
      p95: v['p(95)'],
      p99: v['p(99)'],
      max: v.max,
      beP95: be['p(95)'],
      beAvg: be.avg,
    });
  }

  const failedGates = gates.filter((g) => !g.ok).length;

  return {
    profile,
    jsonFile: match.jsonFile,
    htmlFile: match.htmlFile,
    vusMax,
    durationSec,
    reqs,
    rps,
    errPct: errRate * 100,
    chkPct: chkRate * 100,
    r429,
    dataBytes,
    api: apiValues,
    media: mediaValues,
    backend: beValues,
    ttfb: ttfbValues,
    gates,
    failedGates,
    flowStats,
  };
}

function renderLatencyTrendSvg(runs) {
  const width = 760;
  const height = 270;
  const padL = 62;
  const padR = 26;
  const padT = 26;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const p95Vals = runs.map((r) => r.api?.['p(95)'] ?? 0);
  const p99Vals = runs.map((r) => r.api?.['p(99)'] ?? 0);
  const beVals = runs.map((r) => r.backend?.['p(95)'] ?? 0);
  const maxY = Math.max(...p95Vals, ...p99Vals, ...beVals, 250) * 1.12;

  const toY = (v) => padT + plotH - (v / maxY) * plotH;
  const groupW = plotW / Math.max(runs.length, 1);

  const y200 = toY(200);
  const y210 = toY(210);

  const bars = runs
    .map((r, i) => {
      const cx = padL + groupW * i + groupW / 2;
      const bw = Math.min(26, Math.max(14, groupW * 0.2));
      const gap = 4;

      const vBe = r.backend?.['p(95)'] ?? 0;
      const v95 = r.api?.['p(95)'] ?? 0;
      const v99 = r.api?.['p(99)'] ?? 0;

      const hBe = Math.max(2, (vBe / maxY) * plotH);
      const h95 = Math.max(2, (v95 / maxY) * plotH);
      const h99 = Math.max(2, (v99 / maxY) * plotH);

      const xBe = cx - bw * 1.5 - gap;
      const x95 = cx - bw * 0.5;
      const x99 = cx + bw * 0.5 + gap;

      const c95 = v95 <= 200 ? '#22c55e' : v95 <= 210 ? '#f59e0b' : '#ef4444';
      const c99 = v99 <= 210 ? '#38bdf8' : '#f43f5e';

      return `
        <rect x="${xBe.toFixed(1)}" y="${(padT + plotH - hBe).toFixed(1)}" width="${bw}" height="${hBe.toFixed(1)}" rx="3" fill="#10b981"><title>${r.vusMax} VU · Backend p95: ${fmtMs(vBe)}</title></rect>
        <text x="${(xBe + bw / 2).toFixed(1)}" y="${(padT + plotH - hBe - 4).toFixed(1)}" text-anchor="middle" fill="#6ee7b7" font-size="9.5">${Math.round(vBe)}</text>
        <rect x="${x95.toFixed(1)}" y="${(padT + plotH - h95).toFixed(1)}" width="${bw}" height="${h95.toFixed(1)}" rx="3" fill="${c95}"><title>${r.vusMax} VU · API p95: ${fmtMs(v95)}</title></rect>
        <text x="${(x95 + bw / 2).toFixed(1)}" y="${(padT + plotH - h95 - 4).toFixed(1)}" text-anchor="middle" fill="#f8fafc" font-size="9.5" font-weight="600">${Math.round(v95)}</text>
        <rect x="${x99.toFixed(1)}" y="${(padT + plotH - h99).toFixed(1)}" width="${bw}" height="${h99.toFixed(1)}" rx="3" fill="${c99}"><title>${r.vusMax} VU · API p99: ${fmtMs(v99)}</title></rect>
        <text x="${(x99 + bw / 2).toFixed(1)}" y="${(padT + plotH - h99 - 4).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="9.5">${Math.round(v99)}</text>
        <text x="${cx.toFixed(1)}" y="${height - 18}" text-anchor="middle" fill="#e2e8f0" font-size="11.5" font-weight="600">${r.vusMax} VU (${escapeHtml(r.profile)})</text>
      `;
    })
    .join('');

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}">
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#334155"/>
    <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="#334155"/>
    <line x1="${padL}" y1="${y200.toFixed(1)}" x2="${width - padR}" y2="${y200.toFixed(1)}" stroke="#22c55e" stroke-dasharray="4,4"/>
    <text x="${padL - 6}" y="${(y200 + 4).toFixed(1)}" text-anchor="end" fill="#4ade80" font-size="10">200ms</text>
    <line x1="${padL}" y1="${y210.toFixed(1)}" x2="${width - padR}" y2="${y210.toFixed(1)}" stroke="#f59e0b" stroke-dasharray="2,3"/>
    <text x="${width - padR}" y="${(y210 - 5).toFixed(1)}" text-anchor="end" fill="#fbbf24" font-size="10">Max 210ms</text>
    ${bars}
  </svg>`;
}

function renderThroughputSvg(runs) {
  const width = 560;
  const height = 270;
  const padL = 54;
  const padR = 24;
  const padT = 26;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxRps = Math.max(...runs.map((r) => r.rps || 0), 1) * 1.18;
  const colW = plotW / Math.max(runs.length, 1);

  const bars = runs
    .map((r, i) => {
      const cx = padL + colW * i + colW / 2;
      const bw = Math.min(54, colW * 0.52);
      const h = Math.max(4, (r.rps / maxRps) * plotH);
      const y = padT + plotH - h;
      return `
        <rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw}" height="${h.toFixed(1)}" rx="5" fill="#6366f1"><title>${r.vusMax} VU: ${r.rps.toFixed(2)} req/s (${r.reqs} requests)</title></rect>
        <text x="${cx.toFixed(1)}" y="${(y - 6).toFixed(1)}" text-anchor="middle" fill="#e2e8f0" font-size="11" font-weight="600">${r.rps.toFixed(1)} rps</text>
        <text x="${cx.toFixed(1)}" y="${height - 18}" text-anchor="middle" fill="#cbd5e1" font-size="11">${r.vusMax} VU</text>
      `;
    })
    .join('');

  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}">
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#334155"/>
    <line x1="${padL}" y1="${padT + plotH}" x2="${width - padR}" y2="${padT + plotH}" stroke="#334155"/>
    ${bars}
  </svg>`;
}

function buildSuiteHtml({ title, service, env, runs }) {
  const totalReqs = runs.reduce((s, r) => s + r.reqs, 0);
  const totalData = runs.reduce((s, r) => s + r.dataBytes, 0);
  const maxErr = Math.max(...runs.map((r) => r.errPct), 0);
  const allApiPass200 = runs.every((r) => (r.api?.['p(95)'] ?? 9999) <= 200 && (r.api?.['p(99)'] ?? 9999) <= 210);
  const highestVu = Math.max(...runs.map((r) => r.vusMax), 1);
  const lowestVu = Math.min(...runs.map((r) => r.vusMax), 1);

  const overviewRows = runs
    .map((r) => {
      const apiP95 = r.api?.['p(95)'] ?? 0;
      const apiP99 = r.api?.['p(99)'] ?? 0;
      const apiSlaOk = apiP95 <= 200 && apiP99 <= 210;
      const slaBadge = apiSlaOk
        ? '<span class="badge badge-ok">Đạt &le;200 / &le;210ms</span>'
        : apiP95 <= 210
          ? '<span class="badge badge-info">Sát ngưỡng (200–210ms)</span>'
          : '<span class="badge badge-warn">Vượt &gt; 210ms</span>';
      const gateBadge =
        r.failedGates === 0
          ? '<span class="badge badge-ok">PASS</span>'
          : `<span class="badge badge-warn">Vượt ${r.failedGates} gate</span>`;
      const linkHtml = r.htmlFile
        ? `<a href="./${escapeHtml(r.htmlFile)}" style="color:#60a5fa;text-decoration:none;font-weight:600">Xem chi tiết &rarr;</a>`
        : '<span class="muted">-</span>';

      return `<tr>
        <td><strong>${r.vusMax} VU</strong> <small class="muted">(${escapeHtml(r.profile)})</small></td>
        <td>${Math.round(r.durationSec)}s</td>
        <td><strong>${r.reqs.toLocaleString('en-US')}</strong> <small class="muted">(${r.rps.toFixed(1)}/s)</small></td>
        <td>${r.errPct.toFixed(2)}%</td>
        <td>${r.chkPct.toFixed(2)}%</td>
        <td>${fmtMs(r.api?.avg)}</td>
        <td><strong>${fmtMs(apiP95)}</strong></td>
        <td><strong>${fmtMs(apiP99)}</strong></td>
        <td>${fmtMs(r.api?.max)}</td>
        <td>${fmtMs(r.backend?.['p(95)'])}</td>
        <td>${r.media?.max > 0 ? fmtMs(r.media?.['p(95)']) : '<span class="muted">-</span>'}</td>
        <td>${slaBadge} ${gateBadge}</td>
        <td>${linkHtml}</td>
      </tr>`;
    })
    .join('\n');

  const flowBreakdownSections = runs
    .map((r) => {
      const rows = r.flowStats
        .map((f) => {
          const p95 = f.p95 ?? 0;
          const p99 = f.p99 ?? 0;
          const badge =
            p95 <= 200 && p99 <= 210
              ? '<span class="badge badge-ok">Đạt &le;200 / &le;210ms</span>'
              : p95 <= 210
                ? '<span class="badge badge-info">200–210ms</span>'
                : '<span class="badge badge-warn">Vượt &gt; 210ms</span>';
          return `<tr>
            <td><code>${escapeHtml(f.flow)}</code></td>
            <td>${badge}</td>
            <td>${fmtMs(f.avg)}</td>
            <td>${fmtMs(f.med)}</td>
            <td><strong>${fmtMs(f.p95)}</strong></td>
            <td><strong>${fmtMs(f.p99)}</strong></td>
            <td>${fmtMs(f.max)}</td>
            <td>${typeof f.beP95 === 'number' ? fmtMs(f.beP95) : '<span class="muted">-</span>'}</td>
          </tr>`;
        })
        .join('\n');

      const gatePills = r.gates
        .map(
          (g) =>
            `<span class="badge ${g.ok ? 'badge-ok' : 'badge-warn'}" style="margin-right:6px;margin-bottom:4px">${escapeHtml(g.metric)} (${escapeHtml(g.expr)}): ${g.ok ? 'PASS' : 'FAIL'}</span>`
        )
        .join(' ');

      return `<div class="subcard">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
          <div><strong style="font-size:15px">${r.vusMax} VU (${escapeHtml(r.profile)})</strong> · ${r.reqs.toLocaleString('en-US')} requests · ${fmtBytes(r.dataBytes)}</div>
          <div>${r.htmlFile ? `<a href="./${escapeHtml(r.htmlFile)}" style="color:#60a5fa;text-decoration:none;font-size:13px">Mở báo cáo riêng ${r.vusMax} VU &rarr;</a>` : ''}</div>
        </div>
        <div style="margin-bottom:10px">${gatePills}</div>
        <table>
          <thead><tr><th>Flow</th><th>SLA (&le;200 / &le;210ms)</th><th>avg</th><th>med</th><th>p(95)</th><th>p(99)</th><th>max</th><th>Backend p(95)</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
    })
    .join('\n');

  const maxBeP95 = Math.max(...runs.map((r) => r.backend?.['p(95)'] ?? 0), 0);
  const firstRun = runs[0];
  const lastRun = runs[runs.length - 1];

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root { --bg:#0b1120; --card:#111827; --card2:#162033; --border:#1f2937; --text:#f1f5f9; --muted:#94a3b8; --green:#22c55e; --amber:#f59e0b; --red:#ef4444; --blue:#38bdf8; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.5; padding:24px; }
    .container { max-width:1280px; margin:0 auto; }
    .header { background:linear-gradient(135deg,#1e293b,#0f172a); border:1px solid var(--border); border-radius:14px; padding:22px 26px; margin-bottom:20px; }
    .header h1 { margin:0 0 8px; font-size:22px; }
    .meta { display:flex; flex-wrap:wrap; gap:10px; font-size:13px; color:var(--muted); }
    .pill { background:#1e293b; border:1px solid #334155; padding:3px 10px; border-radius:999px; }
    .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:14px; margin-bottom:20px; }
    .kpi { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:16px 18px; }
    .kpi-label { font-size:12px; color:var(--muted); text-transform:uppercase; letter-spacing:.4px; }
    .kpi-val { font-size:24px; font-weight:700; margin:6px 0 4px; }
    .kpi-sub { font-size:12.5px; color:var(--muted); }
    .val-good { color:var(--green); } .val-mid { color:var(--amber); } .val-bad { color:var(--red); }
    .card { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:20px; margin-bottom:20px; }
    .subcard { background:var(--card2); border:1px solid #263248; border-radius:10px; padding:16px; margin-bottom:14px; }
    .card h2 { margin:0 0 14px; font-size:16.5px; color:#e2e8f0; border-bottom:1px solid var(--border); padding-bottom:8px; }
    .two-col { display:grid; grid-template-columns:1.25fr 1fr; gap:18px; }
    @media (max-width:960px) { .two-col { grid-template-columns:1fr; } }
    table { width:100%; border-collapse:collapse; font-size:13px; }
    th, td { text-align:left; padding:9px 10px; border-bottom:1px solid var(--border); }
    th { color:var(--muted); font-weight:600; background:rgba(15,23,42,.55); font-size:12px; }
    tr:hover td { background:rgba(255,255,255,.02); }
    .badge { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11.5px; font-weight:600; }
    .badge-ok { background:rgba(34,197,94,.16); color:#4ade80; border:1px solid rgba(34,197,94,.3); }
    .badge-warn { background:rgba(239,68,68,.16); color:#f87171; border:1px solid rgba(239,68,68,.3); }
    .badge-info { background:rgba(245,158,11,.16); color:#fbbf24; border:1px solid rgba(245,158,11,.3); }
    .muted { color:var(--muted); }
    code { background:#0f172a; padding:2px 6px; border-radius:5px; font-size:12px; color:#93c5fd; }
  </style>
</head>
<body>
<div class="container">
  <div class="header">
    <h1>${escapeHtml(title)}</h1>
    <div class="meta">
      <span class="pill">Service: <strong>${escapeHtml(service)}</strong></span>
      <span class="pill">Env: <strong>${escapeHtml(env)}</strong></span>
      <span class="pill">Dải tải: <strong>${lowestVu} &rarr; ${highestVu} VUs</strong> (${runs.length} mức)</span>
      <span class="pill">SLA API: <strong>p(95) &le; 200ms · p(99) &le; 210ms</strong></span>
      <span class="pill">Thời gian xuất: ${new Date().toLocaleString('vi-VN')}</span>
    </div>
  </div>

  <div class="grid">
    <div class="kpi">
      <div class="kpi-label">Tổng số Requests</div>
      <div class="kpi-val">${totalReqs.toLocaleString('en-US')}</div>
      <div class="kpi-sub">Tổng dung lượng tải: ${fmtBytes(totalData)}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Tỷ lệ lỗi HTTP cao nhất</div>
      <div class="kpi-val ${maxErr < 1 ? 'val-good' : 'val-bad'}">${maxErr.toFixed(2)}%</div>
      <div class="kpi-sub">Mục tiêu &lt; 1.00% ở mọi mức VU</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">API JSON p(95) (${lowestVu} VU &rarr; ${highestVu} VU)</div>
      <div class="kpi-val ${allApiPass200 ? 'val-good' : 'val-bad'}">${fmtMs(firstRun?.api?.['p(95)'])} &rarr; ${fmtMs(lastRun?.api?.['p(95)'])}</div>
      <div class="kpi-sub">p(99) mức ${highestVu} VU: ${fmtMs(lastRun?.api?.['p(99)'])} (mốc &le; 210ms)</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Backend Server-Timing p(95)</div>
      <div class="kpi-val ${maxBeP95 <= 100 ? 'val-good' : 'val-mid'}">${fmtMs(maxBeP95)} <small style="font-size:13px;font-weight:400">(max)</small></div>
      <div class="kpi-sub">Thời gian xử lý nội bộ trên server</div>
    </div>
  </div>

  <section class="card">
    <h2>1. Bảng Tổng hợp So sánh theo từng mức VUs (${lowestVu} &rarr; ${highestVu} VU)</h2>
    <div style="overflow-x:auto">
      <table>
        <thead>
          <tr>
            <th>Mức tải (VUs)</th>
            <th>Thời lượng</th>
            <th>Requests (RPS)</th>
            <th>Lỗi HTTP</th>
            <th>Checks</th>
            <th>API avg</th>
            <th>API p(95)</th>
            <th>API p(99)</th>
            <th>API max</th>
            <th>Backend p(95)</th>
            <th>Media p(95)</th>
            <th>Đánh giá SLA</th>
            <th>Báo cáo lẻ</th>
          </tr>
        </thead>
        <tbody>${overviewRows}</tbody>
      </table>
    </div>
  </section>

  <div class="two-col">
    <section class="card">
      <h2>2. Biểu đồ So sánh Độ trễ p(95) &amp; p(99) theo VUs (ms)</h2>
      <p class="muted" style="font-size:12.5px;margin-top:0">Cột xanh lá: Backend p(95) · Cột giữa: API p(95) · Cột phải: API p(99). Đường nét đứt: 200ms và 210ms.</p>
      ${renderLatencyTrendSvg(runs)}
    </section>
    <section class="card">
      <h2>3. Biểu đồ Thông lượng (Requests / giây)</h2>
      <p class="muted" style="font-size:12.5px;margin-top:0">Mức tải xử lý thực tế ở từng bậc VUs.</p>
      ${renderThroughputSvg(runs)}
    </section>
  </div>

  <section class="card">
    <h2>4. Chi tiết từng Flow &amp; Quality Gates ở mỗi mức VU</h2>
    ${flowBreakdownSections}
  </section>
</div>
</body>
</html>`;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const service = args.service || 'rapdem-movies-watch';
  const env = args.env || 'dev';
  const profiles = (args.profiles || 'vu1,load50,load100,load150')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const reportsDir = path.resolve(args.reportsDir || 'reports');
  const serviceReportDir = path.join(reportsDir, service);
  fs.mkdirSync(serviceReportDir, { recursive: true });
  const outPath = path.resolve(args.out || path.join(serviceReportDir, `${service}-${env}-suite-report.html`));
  const title = args.title || `${service} — Báo cáo tổng hợp (${profiles.join(', ')})`;

  const runs = [];
  const missing = [];
  for (const p of profiles) {
    const rec = extractRunRecord(reportsDir, service, env, p);
    if (rec) runs.push(rec);
    else missing.push(p);
  }

  if (runs.length === 0) {
    console.error(`[suite-report] Không tìm thấy summary JSON nào cho ${service} (${env}) với profiles: ${profiles.join(', ')}`);
    process.exit(1);
  }
  if (missing.length > 0) {
    console.warn(`[suite-report] Cảnh báo thiếu kết quả cho profile: ${missing.join(', ')}`);
  }

  const html = buildSuiteHtml({ title, service, env, runs });
  fs.writeFileSync(outPath, html, 'utf8');
  console.log(`[suite-report] Đã tạo báo cáo tổng hợp (${runs.length} mức VU): ${outPath}`);
}

main();
