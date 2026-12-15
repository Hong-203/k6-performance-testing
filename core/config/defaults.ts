export const DEFAULT_HEADERS: Record<string, string> = {
  Accept: 'application/json',
};

export const DEFAULT_THRESHOLDS: Record<string, string[]> = {
  http_req_failed: ['rate<0.01'],
  checks: ['rate>0.99'],
};

export const DEFAULT_HTTP_TIMEOUT = '30s';
