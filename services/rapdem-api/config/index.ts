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
        fallbackSlug: 'naruto',
      },
    },
    staging: {
      env: 'staging',
      baseUrl: 'https://rapdemdev.bigk.click',
      apiPrefix: '/api/v1',
      auth: { type: 'none' },
      custom: {
        fallbackSlug: 'naruto',
      },
    },
  },
};
