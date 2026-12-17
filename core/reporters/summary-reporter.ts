import { ResolvedConfig } from '../config/types.ts';
import { renderHtmlReport } from './html-template.ts';

function formatTimestampCompact(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-` +
    `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

function formatSummaryLine(data: any, cfg: ResolvedConfig, htmlPath: string): string {
  const m = data?.metrics || {};
  const reqs = m.http_reqs?.values?.count ?? 0;
  const rps = (m.http_reqs?.values?.rate ?? 0).toFixed(2);
  const errPct = ((m.http_req_failed?.values?.rate ?? 0) * 100).toFixed(2);
  const chkPct = ((m.checks?.values?.rate ?? 1) * 100).toFixed(2);
  const apiP95 = m['http_req_duration{kind:api}']?.values?.['p(95)'];
  const apiP99 = m['http_req_duration{kind:api}']?.values?.['p(99)'];
  const allP95 = m.http_req_duration?.values?.['p(95)'];
  const beP95 = m.backend_app_dur?.values?.['p(95)'];
  const r429 = m.rate_limited_429?.values?.count ?? 0;

  return [
    '',
    `==================== [${cfg.service} | env=${cfg.env} | profile=${cfg.profile}] ====================`,
    `Requests : ${reqs} (${rps} req/s) | Errors: ${errPct}% | Checks: ${chkPct}% | 429: ${r429}`,
    `Latency  : API p95=${(apiP95 ?? allP95 ?? 0).toFixed(1)}ms | API p99=${(apiP99 ?? 0).toFixed(1)}ms | Backend p95=${(beP95 ?? 0).toFixed(1)}ms`,
    `HTML     : ${htmlPath}`,
    '========================================================================================',
    '',
  ].join('\n');
}

export function buildSummaryHandler(cfg: ResolvedConfig) {
  return function handleSummary(data: any): Record<string, string> {
    const now = new Date();
    const stamp = formatTimestampCompact(now);
    const serviceDir = `reports/${cfg.service}`;
    const basePrefix = `${cfg.service}-${cfg.env}-${cfg.profile}`;
    const uniqueName = `${basePrefix}-${stamp}`;

    const jsonPath = __ENV.SUMMARY_JSON_PATH || `${serviceDir}/${uniqueName}-summary.json`;
    const htmlPath = __ENV.SUMMARY_HTML_PATH || `${serviceDir}/${uniqueName}-report.html`;
    const latestHtmlPath = `${serviceDir}/${basePrefix}-latest-report.html`;

    const targetVUs = Math.max(...cfg.stages.map((s) => s.target || 0), 1);

    const html = renderHtmlReport(data, {
      service: cfg.service,
      env: cfg.env,
      profile: cfg.profile,
      baseUrl: cfg.baseUrl,
      targetVUs,
      flows: cfg.flows,
      generatedAt: now.toISOString(),
    });

    const jsonStr = JSON.stringify(data, null, 2);
    const outputs: Record<string, string> = {
      stdout: formatSummaryLine(data, cfg, htmlPath),
      [jsonPath]: jsonStr,
      [htmlPath]: html,
    };

    if (!__ENV.SUMMARY_HTML_PATH) {
      outputs[latestHtmlPath] = html;
    }

    return outputs;
  };
}
