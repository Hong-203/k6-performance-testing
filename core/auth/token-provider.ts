import http from 'k6/http';
import { ResolvedConfig } from '../config/types.ts';

export type SetupAuthData =
  | { type: 'none' }
  | { type: 'header'; headerName: string; headerValue: string }
  | {
      type: 'session-csrf';
      cookieName: string;
      cookieValue: string;
      csrfHeader: string;
      csrfValue: string;
    };

function getByPath(obj: unknown, dotPath: string): string | null {
  const parts = dotPath.split('.');
  let cur: any = obj;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object') return null;
    cur = cur[part];
  }
  return typeof cur === 'string' && cur.length > 0 ? cur : null;
}

function extractCookieValue(res: any, cookieName: string): string | null {
  const cookieJar = res.cookies && res.cookies[cookieName];
  if (Array.isArray(cookieJar) && cookieJar.length > 0 && cookieJar[0]?.value) {
    return String(cookieJar[0].value);
  }
  const setCookie = res.headers?.['Set-Cookie'] || res.headers?.['set-cookie'];
  if (typeof setCookie === 'string') {
    const match = setCookie.match(new RegExp(`${cookieName}=([^;]+)`));
    if (match) return match[1];
  }
  return null;
}

/**
 * Resolve auth context once in k6 setup() or from environment variables.
 */
export function resolveSetupAuth(cfg: ResolvedConfig): SetupAuthData {
  const auth = cfg.auth;
  if (auth.type === 'none') {
    return { type: 'none' };
  }

  if (auth.type === 'static-bearer') {
    const envVar = auth.tokenEnv || 'API_TOKEN';
    const token = __ENV[envVar];
    if (!token) {
      throw new Error(`[auth] Missing env var "${envVar}" for service "${cfg.service}"`);
    }
    const headerName = auth.headerName || 'Authorization';
    const prefix = auth.prefix !== undefined ? auth.prefix : 'Bearer ';
    return { type: 'header', headerName, headerValue: `${prefix}${token}` };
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
    const headerName = auth.headerName || 'Authorization';
    const prefix = auth.prefix !== undefined ? auth.prefix : 'Bearer ';
    return { type: 'header', headerName, headerValue: `${prefix}${token}` };
  }

  if (auth.type === 'session-csrf') {
    const cookieName = auth.cookieName || 'rapdem_admin';
    const csrfHeader = auth.csrfHeader || 'X-CSRF';
    const sessionEnv = auth.sessionEnv || 'ADMIN_SESSION';
    const csrfEnv = auth.csrfEnv || 'ADMIN_CSRF';

    // Nếu người dùng truyền sẵn session cookie (và/hoặc csrf) từ ngoài thì dùng luôn
    let cookieValue = __ENV[sessionEnv] || '';
    let csrfValue = __ENV[csrfEnv] || '';

    if (!cookieValue) {
      const email = __ENV[auth.emailEnv || 'ADMIN_EMAIL'];
      const password = __ENV[auth.passwordEnv || 'ADMIN_PASSWORD'];
      if (!email || !password) {
        throw new Error(
          `[auth] Missing ${auth.emailEnv || 'ADMIN_EMAIL'} / ${auth.passwordEnv || 'ADMIN_PASSWORD'} (or ${sessionEnv}) for "${cfg.service}"`
        );
      }

      const loginUrl = auth.loginPath.startsWith('http')
        ? auth.loginPath
        : `${cfg.apiBaseUrl}${auth.loginPath.startsWith('/') ? '' : '/'}${auth.loginPath}`;
      const resLogin = http.post(loginUrl, JSON.stringify({ email, password }), {
        headers: { ...cfg.defaultHeaders, 'Content-Type': 'application/json' },
        tags: { service: cfg.service, env: cfg.env, flow: 'admin-auth', name: 'POST /admin/auth/login', kind: 'auth' },
      });
      if (resLogin.status < 200 || resLogin.status >= 300) {
        throw new Error(`[auth] Admin login failed (${resLogin.status}): ${resLogin.body}`);
      }
      cookieValue = extractCookieValue(resLogin, cookieName) || '';
      if (!cookieValue) {
        throw new Error(`[auth] Cookie "${cookieName}" not returned by ${loginUrl}`);
      }
    }

    if (!csrfValue) {
      const mePath = auth.mePath || '/admin/auth/me';
      const meUrl = mePath.startsWith('http')
        ? mePath
        : `${cfg.apiBaseUrl}${mePath.startsWith('/') ? '' : '/'}${mePath}`;
      const resMe = http.get(meUrl, {
        headers: { ...cfg.defaultHeaders, Cookie: `${cookieName}=${cookieValue}` },
        tags: { service: cfg.service, env: cfg.env, flow: 'admin-auth', name: 'GET /admin/auth/me', kind: 'auth' },
      });
      if (resMe.status < 200 || resMe.status >= 300) {
        throw new Error(`[auth] Failed to fetch CSRF from ${meUrl} (${resMe.status}): ${resMe.body}`);
      }
      csrfValue = getByPath(resMe.json(), 'csrf') || '';
      if (!csrfValue) {
        throw new Error(`[auth] Missing "csrf" field in ${meUrl} response`);
      }
    }

    return {
      type: 'session-csrf',
      cookieName,
      cookieValue,
      csrfHeader,
      csrfValue,
    };
  }

  return { type: 'none' };
}

export function buildAuthHeaders(
  authData?: SetupAuthData | string | null,
  isWrite = false
): Record<string, string> {
  if (!authData) return {};
  if (typeof authData === 'string') {
    return { Authorization: `Bearer ${authData}` };
  }
  if (authData.type === 'header') {
    return { [authData.headerName]: authData.headerValue };
  }
  if (authData.type === 'session-csrf') {
    const hdrs: Record<string, string> = {
      Cookie: `${authData.cookieName}=${authData.cookieValue}`,
    };
    if (isWrite) {
      hdrs[authData.csrfHeader] = authData.csrfValue;
    }
    return hdrs;
  }
  return {};
}

export function makeVuClientId(prefix = 'k6'): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_vu${__VU}_it${__ITER}_${rand}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48);
}

export function makeRequestId(prefix = 'req'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${__VU}_${__ITER}_${rand}`.replace(/[^\w-]/g, '_').slice(0, 48);
}
