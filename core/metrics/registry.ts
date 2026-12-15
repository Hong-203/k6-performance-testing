import { Counter, Rate, Trend } from 'k6/metrics';
import { RefinedResponse, ResponseType } from 'k6/http';

export const serverAppDur = new Trend('backend_app_dur', true);
export const rateLimited429 = new Counter('rate_limited_429');
export const slaPassRate = new Rate('sla_pass_rate');

export function recordServerTiming<RT extends ResponseType | undefined>(
  res: RefinedResponse<RT>,
  tags?: Record<string, string>
): void {
  const headers = res.headers || {};
  const st = headers['Server-Timing'] || headers['server-timing'];
  if (!st) return;
  const match = st.match(/dur=([\d.]+)/);
  if (match) {
    serverAppDur.add(parseFloat(match[1]), tags);
  }
}

export function track429<RT extends ResponseType | undefined>(
  res: RefinedResponse<RT>,
  tags?: Record<string, string>
): void {
  if (res.status === 429) {
    rateLimited429.add(1, tags);
  }
}
