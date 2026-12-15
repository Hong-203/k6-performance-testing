import { ResolvedConfig } from '../config/types.ts';
import { renderHtmlReport } from './html-template.ts';

function formatSummaryLine(data: any, cfg: ResolvedConfig): string {
  const m = data?.metrics || {};
  const reqs = m.http_reqs?.values?.count ?? 0;
  const rps = (m.http_reqs?.values?.rate ?? 0).toFixed(2);
  const errPct = ((m.http_req_failed?.values?.rate ?? 0) * 100).toFixed(2);
  const chkPct = ((m.checks?.values?.rate ?? 1) * 100).toFixed(2);
  const apiP95 = m['http_req_duration{kind:api}']?.values?.['p(95)'];
  const allP95 = m.http_req_duration?.values?.['p(95)'];
  const beP95 = m.backend_app_dur?.values?.['p(95)'];
  const r429 = m.rate_limited_429?.values?.count ?? 0;

  return [
    '',
    `==================== [${cfg.service} | env=${cfg.env} | profile=${cfg.profile}] ====================`,
    `Requests : ${reqs} (${rps} req/s) | Errors: ${errPct}% | Checks: ${chkPct}% | 429: ${r429}`,
    `Latency  : API p95=${(apiP95 ?? allP95 ?? 0).toFixed(1)}ms | All p95=${(allP95 ?? 0).toFixed(1)}ms | Backend p95=${(beP95 ?? 0).toFixed(1)}ms`,
    '========================================================================================',
    '',
  ].join('\n');
}

export function buildSummaryHandler(cfg: ResolvedConfig) {
  return function handleSummary(data: any): Record<string, string> {
    const baseName = `${cfg.service}-${cfg.env}-${cfg.profile}`;
    const jsonPath = __ENV.SUMMARY_JSON_PATH || `reports/${baseName}-summary.json`;
    const htmlPath = __ENV.SUMMARY_HTML_PATH || `reports/${baseName}-report.html`;

    const html = renderHtmlReport(data, {
      service: cfg.service,
      env: cfg.env,
      profile: cfg.profile,
      generatedAt: new Date().toISOString(),
    });

    return {
      stdout: formatSummaryLine(data, cfg),
      [jsonPath]: JSON.stringify(data, null, 2),
      [htmlPath]: html,
    };
  };
}
