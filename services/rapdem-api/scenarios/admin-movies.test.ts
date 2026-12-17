import { sleep } from 'k6';
import exec from 'k6/execution';
import { resolveServiceConfig } from '../../../core/config/loader.ts';
import { resolveSetupAuth, SetupAuthData } from '../../../core/auth/token-provider.ts';
import { HttpClient } from '../../../core/clients/http-client.ts';
import { buildSummaryHandler } from '../../../core/reporters/summary-reporter.ts';
import { rapdemAdminMoviesDef } from '../config/index.ts';
import {
  runAdminAuthVerifyFlow,
  runAdminMoviesReadFlow,
  runAdminMoviesWriteLifecycle,
} from '../flows/admin-movies.flow.ts';

const cfg = resolveServiceConfig(rapdemAdminMoviesDef);
export const options = cfg.options;

const FALLBACK_MOVIE_IDS = ['mnb', 'dytrr', 'jwhebvjhd'];

export function setup() {
  // Tự động đăng nhập POST /admin/auth/login + lấy X-CSRF từ GET /admin/auth/me
  const auth = resolveSetupAuth(cfg);
  return { auth };
}

export default function (data: { auth: SetupAuthData }) {
  const client = new HttpClient(cfg, data.auth);
  const enableWrite =
    String(__ENV.ADMIN_WRITE || '').toLowerCase() === 'true' ||
    ((cfg.profile === 'smoke' || cfg.profile === 'vu1') && exec.scenario.iterationInTest === 0);

  // 1. Kiểm tra phiên quản trị
  runAdminAuthVerifyFlow(client);

  // 2. Đọc danh sách phim, chi tiết, extras, ingest, lịch sử, jobs, trash
  runAdminMoviesReadFlow(client, FALLBACK_MOVIE_IDS);

  // 3. Luồng ghi an toàn (tạo nháp -> sửa -> preview -> xóa mềm) khi bật ADMIN_WRITE=true
  if (enableWrite && (cfg.profile === 'smoke' || cfg.profile === 'vu1' || Math.random() < 0.25)) {
    runAdminMoviesWriteLifecycle(client);
  }

  sleep(1.5);
}

export const handleSummary = buildSummaryHandler(cfg);
