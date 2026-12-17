import { sleep } from 'k6';
import { resolveServiceConfig } from '../../../core/config/loader.ts';
import { resolveSetupAuth, SetupAuthData } from '../../../core/auth/token-provider.ts';
import { HttpClient } from '../../../core/clients/http-client.ts';
import { createSharedJson, pickRandom } from '../../../core/data/loader.ts';
import { buildSummaryHandler } from '../../../core/reporters/summary-reporter.ts';
import { templateServiceDef } from '../config/index.ts';
import { runSampleFlow } from '../flows/sample.flow.ts';

const cfg = resolveServiceConfig(templateServiceDef);
export const options = cfg.options;

const items = createSharedJson<{ id: number }>('template-items', open('../data/items.json'));

export function setup() {
  const auth = resolveSetupAuth(cfg);
  return { auth };
}

export default function (data: { auth: SetupAuthData }) {
  const client = new HttpClient(cfg, data.auth);
  const item = pickRandom(items);
  runSampleFlow(client, item.id);
  sleep(1);
}

export const handleSummary = buildSummaryHandler(cfg);
