import http from 'k6/http';
import { ResolvedConfig } from '../config/types.ts';

function getByPath(obj: unknown, dotPath: string): string | null {
  const parts = dotPath.split('.');
  let cur: any = obj;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object') return null;
    cur = cur[part];
  }
  return typeof cur === 'string' && cur.length > 0 ? cur : null;
}

/**
 * Resolve auth token once in k6 setup() or from environment secrets.
 */
export function resolveSetupAuth(cfg: ResolvedConfig): string | null {
  const auth = cfg.auth;
  if (auth.type === 'none') {
    return null;
  }

  if (auth.type === 'static-bearer') {
    const envVar = auth.tokenEnv || 'API_TOKEN';
    const token = __ENV[envVar];
    if (!token) {
      throw new Error(`[auth] Missing env var "${envVar}" for service "${cfg.service}"`);
    }
    return token;
  }

  if (auth.type === 'login-once-setup') {
    const url = auth.loginPath.startsWith('http')
      ? auth.loginPath
      : `${cfg.apiBaseUrl}${auth.loginPath.startsWith('/') ? '' : '/'}${auth.loginPath}`;
    const res = http.post(url, JSON.stringify(auth.payload), {
      headers: { ...cfg.defaultHeaders, 'Content-Type': 'application/json' },
      tags: { service: cfg.service, env: cfg.env, flow: 'setup', name: 'POST setup login', kind: 'auth' },
    });
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`[auth] Setup login failed (${res.status}) at ${url}: ${res.body}`);
    }
    const token = getByPath(res.json(), auth.tokenPath);
    if (!token) {
      throw new Error(`[auth] Token not found at JSON path "${auth.tokenPath}"`);
    }
    return token;
  }

  return null;
}

export function buildAuthHeaders(cfg: ResolvedConfig, token?: string | null): Record<string, string> {
  if (!token || cfg.auth.type === 'none') return {};
  const headerName = cfg.auth.headerName || 'Authorization';
  const prefix = cfg.auth.prefix !== undefined ? cfg.auth.prefix : 'Bearer ';
  return { [headerName]: `${prefix}${token}` };
}

export function makeVuClientId(prefix = 'k6'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_vu${__VU}_it${__ITER}_${rand}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48);
}

export function makeRequestId(prefix = 'req'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${__VU}_${__ITER}_${rand}`.replace(/[^\w-]/g, '_').slice(0, 48);
}
