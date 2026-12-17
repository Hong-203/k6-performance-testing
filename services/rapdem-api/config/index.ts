import { ServiceDefinition } from '../../../core/config/types.ts';

export const rapdemServiceDef: ServiceDefinition = {
  name: 'rapdem-api',
  description: 'Web xem phim Rạp Đêm (Hệ thống, Phim + HLS, Bình luận, Quảng cáo)',
  defaultEnv: 'dev',
  flows: ['system-home', 'ads', 'movies-search', 'movie-detail', 'comments', 'hls-stream'],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:api}': ['p(95)<500'],
    'http_req_duration{kind:media}': ['p(95)<4000'],
    checks: ['rate>0.99'],
  },
  envs: {
    dev: {
      env: 'dev',
      baseUrl: 'https://rapdemdev.bigk.click',
      apiPrefix: '/api/v1',
      auth: { type: 'none' },
      custom: {
        fallbackSlug: 'mnb',
      },
    },
    staging: {
      env: 'staging',
      baseUrl: 'https://rapdemdev.bigk.click',
      apiPrefix: '/api/v1',
      auth: { type: 'none' },
      custom: {
        fallbackSlug: 'mnb',
      },
    },
  },
};

export const rapdemWatchServiceDef: ServiceDefinition = {
  name: 'rapdem-movies-watch',
  description: '01. Phim — Mô phỏng xem phim dài (1, 50, 100, 150 VUs đồng thời)',
  defaultEnv: 'dev',
  flows: ['movies-browse', 'movie-detail', 'hls-watch-long'],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    // Yêu cầu API: đạt <= 200ms (p95) và không quá 210ms (p99)
    'http_req_duration{kind:api}': ['p(95)<=200', 'p(99)<=210'],
    'http_req_duration{kind:media}': ['p(95)<6000'], // Mỗi segment ~4–6s; tải < 6s để không buffering
    checks: ['rate>0.99'],
  },
  envs: {
    dev: {
      env: 'dev',
      baseUrl: 'https://rapdemdev.bigk.click',
      apiPrefix: '/api/v1',
      auth: { type: 'none' },
      profiles: {
        // 1 VU giữ liên tục 2 phút mô phỏng xem 1 đoạn phim dài
        vu1: [
          { duration: '2s', target: 1 },
          { duration: '2m', target: 1 },
        ],
        // 50 VUs giữ tải 2.5 phút
        load50: [
          { duration: '30s', target: 50 },
          { duration: '2m30s', target: 50 },
          { duration: '20s', target: 0 },
        ],
        // 100 VUs giữ tải 2.5 phút
        load100: [
          { duration: '45s', target: 100 },
          { duration: '2m30s', target: 100 },
          { duration: '30s', target: 0 },
        ],
        // 150 VUs giữ tải 3 phút
        load150: [
          { duration: '1m', target: 150 },
          { duration: '3m', target: 150 },
          { duration: '30s', target: 0 },
        ],
      },
      custom: {
        fallbackSlug: 'mnb',
        watchSegments: 12, // 12 segments (~50-60s phim thật mỗi phiên xem)
        segmentSleepSec: 2,
      },
    },
  },
};

export const rapdemAdminMoviesDef: ServiceDefinition = {
  name: 'rapdem-admin-movies',
  description: '05. Quản trị · Phim — Quản lý kho phim CMS (~5 VUs đồng thời)',
  defaultEnv: 'dev',
  flows: ['admin-auth', 'admin-movies-read', 'admin-movies-write'],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    // Yêu cầu API: đạt <= 200ms (p95) và không quá 210ms (p99)
    'http_req_duration{kind:api}': ['p(95)<=200', 'p(99)<=210'],
    checks: ['rate>0.99'],
  },
  envs: {
    dev: {
      env: 'dev',
      baseUrl: 'https://rapdemdev.bigk.click',
      apiPrefix: '/api/v1',
      auth: {
        type: 'session-csrf',
        loginPath: '/admin/auth/login',
        mePath: '/admin/auth/me',
        cookieName: 'rapdem_admin',
        csrfHeader: 'X-CSRF',
        emailEnv: 'ADMIN_EMAIL',
        passwordEnv: 'ADMIN_PASSWORD',
        sessionEnv: 'ADMIN_SESSION',
        csrfEnv: 'ADMIN_CSRF',
      },
      profiles: {
        vu1: [
          { duration: '2s', target: 1 },
          { duration: '45s', target: 1 },
        ],
        smoke: [{ duration: '20s', target: 2 }],
        load5: [
          { duration: '15s', target: 5 },
          { duration: '2m', target: 5 },
          { duration: '10s', target: 0 },
        ],
      },
    },
  },
};
