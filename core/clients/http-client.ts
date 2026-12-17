import http, { Params, RefinedResponse, ResponseType } from 'k6/http';
import { DEFAULT_HTTP_TIMEOUT } from '../config/defaults.ts';
import { ResolvedConfig } from '../config/types.ts';
import { buildAuthHeaders, SetupAuthData } from '../auth/token-provider.ts';
import { recordServerTiming, track429 } from '../metrics/registry.ts';

export type RequestKind = 'api' | 'media' | 'auth' | 'static';

export interface RequestOptions {
  tagName: string;
  flow?: string;
  kind?: RequestKind;
  headers?: Record<string, string>;
  absolutePath?: boolean; // true = ghép với baseUrl (bỏ qua apiPrefix), mặc định false = ghép apiBaseUrl
  expectedRateLimit?: boolean;
  responseType?: ResponseType;
  timeout?: string;
}

const rateLimitCallback = http.expectedStatuses({ min: 200, max: 299 }, 429);

export class HttpClient {
  private readonly cfg: ResolvedConfig;
  private readonly authData?: SetupAuthData | string | null;

  constructor(cfg: ResolvedConfig, authData?: SetupAuthData | string | null) {
    this.cfg = cfg;
    this.authData = authData;
  }

  private resolveUrl(pathOrUrl: string, absolutePath?: boolean): string {
    if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
      return pathOrUrl;
    }
    const normalized = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
    const prefixBase = absolutePath ? this.cfg.baseUrl : this.cfg.apiBaseUrl;
    return `${prefixBase}${normalized}`;
  }

  private buildParams(
    opts: RequestOptions,
    isWrite: boolean,
    extraHeaders?: Record<string, string>
  ): Params {
    const tags: Record<string, string> = {
      service: this.cfg.service,
      env: this.cfg.env,
      profile: this.cfg.profile,
      name: opts.tagName,
      kind: opts.kind || 'api',
    };
    if (opts.flow) {
      tags.flow = opts.flow;
    }

    const authHeaders = buildAuthHeaders(this.authData, isWrite);

    const params: Params = {
      headers: {
        ...this.cfg.defaultHeaders,
        ...authHeaders,
        ...(extraHeaders || {}),
        ...(opts.headers || {}),
      },
      tags,
      timeout: opts.timeout || DEFAULT_HTTP_TIMEOUT,
    };

    if (opts.expectedRateLimit) {
      params.responseCallback = rateLimitCallback;
    }
    if (opts.responseType) {
      params.responseType = opts.responseType;
    }
    return params;
  }

  private postProcess<RT extends ResponseType | undefined>(
    res: RefinedResponse<RT>,
    opts: RequestOptions
  ): RefinedResponse<RT> {
    const metricTags: Record<string, string> = {
      service: this.cfg.service,
      env: this.cfg.env,
      name: opts.tagName,
    };
    if (opts.flow) {
      metricTags.flow = opts.flow;
    }
    recordServerTiming(res, metricTags);
    track429(res, metricTags);

    if (res.status === 0 || res.status >= 500) {
      console.error(
        JSON.stringify({
          level: 'error',
          ts: new Date().toISOString(),
          service: this.cfg.service,
          env: this.cfg.env,
          vu: __VU,
          iter: __ITER,
          name: opts.tagName,
          url: res.url,
          status: res.status,
          error: res.error || undefined,
        })
      );
    }
    return res;
  }

  get(pathOrUrl: string, opts: RequestOptions): RefinedResponse<any> {
    const url = this.resolveUrl(pathOrUrl, opts.absolutePath);
    const res = http.get(url, this.buildParams(opts, false));
    return this.postProcess(res, opts);
  }

  post(pathOrUrl: string, body: unknown, opts: RequestOptions): RefinedResponse<any> {
    const url = this.resolveUrl(pathOrUrl, opts.absolutePath);
    const isJsonObj = body !== null && body !== undefined && typeof body === 'object';
    const payload = isJsonObj ? JSON.stringify(body) : (body as string | null);
    const extraHeaders = isJsonObj ? { 'Content-Type': 'application/json' } : undefined;
    const res = http.post(url, payload, this.buildParams(opts, true, extraHeaders));
    return this.postProcess(res, opts);
  }

  put(pathOrUrl: string, body: unknown, opts: RequestOptions): RefinedResponse<any> {
    const url = this.resolveUrl(pathOrUrl, opts.absolutePath);
    const isJsonObj = body !== null && body !== undefined && typeof body === 'object';
    const payload = isJsonObj ? JSON.stringify(body) : (body as string | null);
    const extraHeaders = isJsonObj ? { 'Content-Type': 'application/json' } : undefined;
    const res = http.put(url, payload, this.buildParams(opts, true, extraHeaders));
    return this.postProcess(res, opts);
  }

  patch(pathOrUrl: string, body: unknown, opts: RequestOptions): RefinedResponse<any> {
    const url = this.resolveUrl(pathOrUrl, opts.absolutePath);
    const isJsonObj = body !== null && body !== undefined && typeof body === 'object';
    const payload = isJsonObj ? JSON.stringify(body) : (body as string | null);
    const extraHeaders = isJsonObj ? { 'Content-Type': 'application/json' } : undefined;
    const res = http.patch(url, payload, this.buildParams(opts, true, extraHeaders));
    return this.postProcess(res, opts);
  }

  del(pathOrUrl: string, body: unknown, opts: RequestOptions): RefinedResponse<any> {
    const url = this.resolveUrl(pathOrUrl, opts.absolutePath);
    const isJsonObj = body !== null && body !== undefined && typeof body === 'object';
    const payload = isJsonObj ? JSON.stringify(body) : (body as string | null);
    const extraHeaders = isJsonObj ? { 'Content-Type': 'application/json' } : undefined;
    const res = http.del(url, payload, this.buildParams(opts, true, extraHeaders));
    return this.postProcess(res, opts);
  }
}
