import { sleep } from 'k6';
import { resolveServiceConfig } from '../../../core/config/loader.ts';
import { resolveSetupAuth } from '../../../core/auth/token-provider.ts';
import { HttpClient } from '../../../core/clients/http-client.ts';
import { createSharedJson, pickRandom } from '../../../core/data/loader.ts';
import { buildSummaryHandler } from '../../../core/reporters/summary-reporter.ts';
import { templateServiceDef } from '../config/index.ts';
import { runSampleFlow } from '../flows/sample.flow.ts';

const cfg = resolveServiceConfig(templateServiceDef);
export const options = cfg.options;

const items = createSharedJson<{ id: number }>('template-items', open('../data/items.json'));

export function setup() {
  const token = resolveSetupAuth(cfg);
  return { token };
}

export default function (data: { token: string | null }) {
  const client = new HttpClient(cfg, data.token);
  const item = pickRandom(items);
  runSampleFlow(client, item.id);
  sleep(1);
}

export const handleSummary = buildSummaryHandler(cfg);
