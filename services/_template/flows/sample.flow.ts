import { check, group } from 'k6';
import { HttpClient } from '../../../core/clients/http-client.ts';

export function runSampleFlow(client: HttpClient, itemId: number): void {
  group('Sample API Flow', () => {
    const res = client.get(`/public/crocodiles/${itemId}/`, {
      tagName: 'GET /public/crocodiles/{id}',
      flow: 'sample',
      kind: 'api',
    });
    check(res, {
      'status is 200': (r) => r.status === 200,
    });
  });
}
