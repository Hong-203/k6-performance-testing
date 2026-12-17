import { sleep } from 'k6';
import exec from 'k6/execution';
import { resolveServiceConfig } from '../../../core/config/loader.ts';
import { makeVuClientId, resolveSetupAuth, SetupAuthData } from '../../../core/auth/token-provider.ts';
import { HttpClient } from '../../../core/clients/http-client.ts';
import { createSharedJson } from '../../../core/data/loader.ts';
import { buildSummaryHandler } from '../../../core/reporters/summary-reporter.ts';
import { rapdemServiceDef } from '../config/index.ts';
import { runSystemAndHomeFlow } from '../flows/system-home.flow.ts';
import { runAdsFlow } from '../flows/ads.flow.ts';
import { runMovieDetailFlow, runMoviesSearchFlow } from '../flows/movies.flow.ts';
import { runCommentsFlow } from '../flows/comments.flow.ts';
import { runHlsStreamFlow } from '../flows/hls.flow.ts';

const cfg = resolveServiceConfig(rapdemServiceDef);
export const options = cfg.options;

const keywords = createSharedJson<string>('rapdem-keywords', open('../data/keywords.json'));
const pageSlugs = createSharedJson<string>('rapdem-pages', open('../data/pages.json'));
const placements = createSharedJson<string>('rapdem-placements', open('../data/placements.json'));

export function setup() {
  const auth = resolveSetupAuth(cfg);
  return { auth };
}

export default function (data: { auth: SetupAuthData }) {
  const isSmoke = cfg.profile === 'smoke' || cfg.profile === 'vu1';
  const isFirstIter = exec.scenario.iterationInTest === 0;

  const runStaticPages = isSmoke ? isFirstIter : Math.random() < 0.08;
  const runCommentWrite = isSmoke ? isFirstIter : Math.random() < 0.08;
  const runRefClick = isSmoke ? isFirstIter : Math.random() < 0.05;
  const runReport = isSmoke ? isFirstIter : cfg.includeReports && Math.random() < 0.02;

  const client = new HttpClient(cfg, data.auth);
  const clientId = makeVuClientId('k6_rapdem');
  const fallbackSlug = String(cfg.custom.fallbackSlug || 'naruto');

  const picked = runSystemAndHomeFlow(client, fallbackSlug, pageSlugs, runStaticPages);
  runAdsFlow(client, placements);
  sleep(1.5);

  runMoviesSearchFlow(client, keywords, runRefClick);
  sleep(1.5);

  const detail = runMovieDetailFlow(client, picked.slug, clientId, runReport);
  runCommentsFlow(client, detail.movieId, clientId, runCommentWrite);
  runHlsStreamFlow(client, detail.hlsMasterPath, cfg.skipMedia);
  sleep(1.5);
}

export const handleSummary = buildSummaryHandler(cfg);
