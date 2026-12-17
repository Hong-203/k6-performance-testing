import { sleep } from 'k6';
import { resolveServiceConfig } from '../../../core/config/loader.ts';
import { makeVuClientId, resolveSetupAuth, SetupAuthData } from '../../../core/auth/token-provider.ts';
import { HttpClient } from '../../../core/clients/http-client.ts';
import { createSharedJson, pickRandom } from '../../../core/data/loader.ts';
import { buildSummaryHandler } from '../../../core/reporters/summary-reporter.ts';
import { rapdemWatchServiceDef } from '../config/index.ts';
import { runMovieDetailFlow, runMoviesSearchFlow } from '../flows/movies.flow.ts';
import { runHlsStreamFlow } from '../flows/hls.flow.ts';

const cfg = resolveServiceConfig(rapdemWatchServiceDef);
export const options = cfg.options;

const keywords = createSharedJson<string>('rapdem-watch-keywords', open('../data/keywords.json'));

export function setup() {
  const auth = resolveSetupAuth(cfg);
  return { auth };
}

export default function (data: { auth: SetupAuthData }) {
  const client = new HttpClient(cfg, data.auth);
  const clientId = makeVuClientId('k6_watch');
  const fallbackSlug = String(cfg.custom.fallbackSlug || 'mnb');

  const maxSegments = parseInt(__ENV.WATCH_SEGMENTS || String(cfg.custom.watchSegments || 12), 10);
  const segmentSleepSec = parseFloat(__ENV.SEGMENT_SLEEP || String(cfg.custom.segmentSleepSec || 2));

  // 1. Duyệt danh sách, tìm kiếm & chọn phim
  const discovered = runMoviesSearchFlow(client, keywords, false, 'movies-browse');
  const chosenSlug = discovered.length > 0 ? pickRandom(discovered) : fallbackSlug;
  sleep(1);

  // 2. Mở chi tiết phim, lấy tập & ghi lượt xem
  const detail = runMovieDetailFlow(client, chosenSlug, clientId, false);

  // 3. Xem đoạn phim dài liên tục (mặc định 12 segments ~ 50-60s phim, nghỉ 2s/đoạn)
  runHlsStreamFlow(client, detail.hlsMasterPath, {
    skipMedia: cfg.skipMedia,
    maxSegments,
    segmentSleepSec,
    flowName: 'hls-watch-long',
  });

  sleep(1);
}

export const handleSummary = buildSummaryHandler(cfg);
