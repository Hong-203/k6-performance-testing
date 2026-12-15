export interface HtmlReportMeta {
  service: string;
  env: string;
  profile: string;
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

function collectChecks(group: any, prefix = ''): Array<{ group: string; name: string; passes: number; fails: number }> {
  const out: Array<{ group: string; name: string; passes: number; fails: number }> = [];
  if (!group) return out;
  const gname = group.name || '';
  const cur = prefix && gname ? `${prefix} › ${gname}` : gname || prefix;
  const checks = group.checks || {};
  const checkList = Array.isArray(checks) ? checks : Object.values(checks);
  for (const c of checkList as any[]) {
    out.push({
      group: cur || 'root',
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

export function renderHtmlReport(data: any, meta: HtmlReportMeta): string {
  const metrics = data?.metrics || {};
  const totalReqs = metrics.http_reqs?.values?.count ?? 0;
  const rps = metrics.http_reqs?.values?.rate ?? 0;
  const iterCount = metrics.iterations?.values?.count ?? 0;
  const failRate = metrics.http_req_failed?.values?.rate ?? 0;
  const checkPass = metrics.checks?.values?.rate ?? 1;
  const p95All = metrics.http_req_duration?.values?.['p(95)'];
  const avgAll = metrics.http_req_duration?.values?.avg;
  const p95Api = metrics['http_req_duration{kind:api}']?.values?.['p(95)'];
  const p95Media = metrics['http_req_duration{kind:media}']?.values?.['p(95)'];
  const p95Backend = metrics.backend_app_dur?.values?.['p(95)'];
  const avgBackend = metrics.backend_app_dur?.values?.avg;
  const count429 = metrics.rate_limited_429?.values?.count ?? 0;
  const bytesRecv = metrics.data_received?.values?.count ?? 0;
  const rateRecv = metrics.data_received?.values?.rate ?? 0;

  const thresholdRows: string[] = [];
  for (const [metricName, mObj] of Object.entries<any>(metrics)) {
    const ths = mObj?.thresholds;
    if (!ths) continue;
    for (const [expr, thState] of Object.entries<any>(ths)) {
      const ok = Boolean(thState?.ok);
      thresholdRows.push(
        `<tr><td><code>${escapeHtml(metricName)}</code></td><td><code>${escapeHtml(expr)}</code></td><td><span class="badge ${ok ? 'ok' : 'fail'}">${ok ? 'PASS' : 'FAIL'}</span></td></tr>`
      );
    }
  }

  const metricRows: string[] = [];
  for (const name of Object.keys(metrics).sort()) {
    const m = metrics[name];
    if (m?.type !== 'trend') continue;
    const v = m.values || {};
    const p95 = v['p(95)'];
    const under200 = typeof p95 === 'number' && p95 < 200;
    metricRows.push(
      `<tr>
        <td><code>${escapeHtml(name)}</code></td>
        <td>${fmtMs(v.avg)}</td>
        <td>${fmtMs(v.med)}</td>
        <td>${fmtMs(v['p(90)'])}</td>
        <td><strong>${fmtMs(p95)}</strong></td>
        <td>${fmtMs(v.max)}</td>
        <td>${under200 ? '<span class="badge ok">&lt; 200ms</span>' : '<span class="badge warn">&ge; 200ms</span>'}</td>
      </tr>`
    );
  }

  const checks = collectChecks(data?.root_group);
  const checkRows = checks
    .map(
      (c) => `<tr>
        <td><small class="muted">${escapeHtml(c.group)}</small></td>
        <td><code>${escapeHtml(c.name)}</code></td>
        <td class="ok-txt">${c.passes.toLocaleString()}</td>
        <td class="${c.fails > 0 ? 'fail-txt' : 'muted'}">${c.fails.toLocaleString()}</td>
      </tr>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>k6 Report — ${escapeHtml(meta.service)} (${escapeHtml(meta.env)} / ${escapeHtml(meta.profile)})</title>
  <style>
    :root { --bg:#0f172a; --card:#1e293b; --card2:#263348; --bd:#334155; --txt:#f1f5f9; --muted:#94a3b8; --acc:#38bdf8; --ok:#22c55e; --warn:#f59e0b; --fail:#ef4444; }
    * { box-sizing:border-box; }
    body { margin:0; padding:24px 18px 48px; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif; background:var(--bg); color:var(--txt); line-height:1.55; }
    .wrap { max-width:1200px; margin:0 auto; }
    header, .card { background:var(--card); border:1px solid var(--bd); border-radius:14px; padding:20px 24px; margin-bottom:20px; }
    header h1 { margin:0 0 8px; font-size:22px; }
    .meta { display:flex; flex-wrap:wrap; gap:12px; font-size:13px; color:var(--muted); }
    .kpis { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:14px; margin-bottom:20px; }
    .kpi { background:var(--card); border:1px solid var(--bd); border-radius:12px; padding:16px; }
    .kpi .lbl { font-size:12.5px; color:var(--muted); }
    .kpi .val { font-size:22px; font-weight:700; margin-top:4px; }
    .kpi .sub { font-size:12px; color:var(--muted); margin-top:4px; }
    h2 { margin:0 0 12px; font-size:17px; }
    table { width:100%; border-collapse:collapse; font-size:13px; }
    th, td { padding:9px 10px; border-bottom:1px solid var(--bd); text-align:left; }
    th { background:var(--card2); color:#cbd5e1; }
    code { background:rgba(148,163,184,0.14); padding:1px 6px; border-radius:4px; font-size:12px; }
    .badge { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; font-weight:700; }
    .badge.ok { background:rgba(34,197,94,.18); color:#4ade80; }
    .badge.warn { background:rgba(245,158,11,.18); color:#fbbf24; }
    .badge.fail { background:rgba(239,68,68,.18); color:#f87171; }
    .ok-txt { color:#4ade80; font-weight:600; }
    .fail-txt { color:#f87171; font-weight:600; }
    .muted { color:var(--muted); }
  </style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>Performance Test Report — ${escapeHtml(meta.service)}</h1>
    <div class="meta">
      <span>Environment: <code>${escapeHtml(meta.env)}</code></span>
      <span>Profile: <code>${escapeHtml(meta.profile)}</code></span>
      <span>Generated: <code>${escapeHtml(meta.generatedAt)}</code></span>
    </div>
  </header>

  <section class="kpis">
    <div class="kpi">
      <div class="lbl">Requests &amp; Throughput</div>
      <div class="val">${totalReqs.toLocaleString()} req</div>
      <div class="sub">${rps.toFixed(2)} req/s · ${iterCount.toLocaleString()} iterations</div>
    </div>
    <div class="kpi">
      <div class="lbl">HTTP Error &amp; Checks</div>
      <div class="val ${failRate < 0.01 ? 'ok-txt' : 'fail-txt'}">${(failRate * 100).toFixed(2)}% errors</div>
      <div class="sub">Checks pass: ${(checkPass * 100).toFixed(2)}% · 429 count: ${count429}</div>
    </div>
    <div class="kpi">
      <div class="lbl">Latency (p95 / avg)</div>
      <div class="val">${fmtMs(p95Api ?? p95All)}</div>
      <div class="sub">All p95: ${fmtMs(p95All)} (avg ${fmtMs(avgAll)})${p95Media ? ` · Media p95: ${fmtMs(p95Media)}` : ''}</div>
    </div>
    <div class="kpi">
      <div class="lbl">Backend Server-Timing &amp; Traffic</div>
      <div class="val">${fmtMs(p95Backend)} (p95)</div>
      <div class="sub">Backend avg: ${fmtMs(avgBackend)} · Received: ${fmtBytes(bytesRecv)} (${fmtBytes(rateRecv)}/s)</div>
    </div>
  </section>

  <section class="card">
    <h2>1. Quality Gates (Thresholds)</h2>
    <table>
      <thead><tr><th>Metric</th><th>Condition</th><th>Status</th></tr></thead>
      <tbody>${thresholdRows.join('\n') || '<tr><td colspan="3" class="muted">No thresholds configured</td></tr>'}</tbody>
    </table>
  </section>

  <section class="card">
    <h2>2. Latency Breakdown (Trend Metrics &amp; &lt; 200ms Check)</h2>
    <table>
      <thead><tr><th>Metric</th><th>avg</th><th>med</th><th>p(90)</th><th>p(95)</th><th>max</th><th>&lt; 200ms</th></tr></thead>
      <tbody>${metricRows.join('\n')}</tbody>
    </table>
  </section>

  <section class="card">
    <h2>3. Functional Checks (${checks.length})</h2>
    <table>
      <thead><tr><th>Group</th><th>Check</th><th>Passes</th><th>Fails</th></tr></thead>
      <tbody>${checkRows || '<tr><td colspan="4" class="muted">No checks recorded</td></tr>'}</tbody>
    </table>
  </section>
</div>
</body>
</html>`;
}
