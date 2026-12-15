import { check, group } from 'k6';
import { HttpClient } from '../../../core/clients/http-client.ts';
import { makeRequestId } from '../../../core/auth/token-provider.ts';
import { pickRandom } from '../../../core/data/loader.ts';

export function runAdsFlow(client: HttpClient, placements: string[]): void {
  group('03. Quang cao', () => {
    const placementId = pickRandom(placements);
    const resAds = client.get(
      `/ads/eligible?placementId=${encodeURIComponent(placementId)}&viewportClass=desktop&route=/`,
      { tagName: 'GET /ads/eligible', flow: 'ads', kind: 'api' }
    );
    const okAd = check(resAds, { 'ads/eligible 200': (r) => r.status === 200 });

    let creativeId: string | undefined;
    let campaignId: string | undefined;
    if (okAd) {
      try {
        const adData = resAds.json() as any;
        const creative = adData?.creative || (Array.isArray(adData?.creatives) ? adData.creatives[0] : null);
        if (creative?.id) creativeId = creative.id;
        if (creative?.campaignId) campaignId = creative.campaignId;
      } catch (_) {}
    }

    const eventsToSend = creativeId ? ['ad_request', 'ad_loaded', 'ad_visible'] : ['ad_request'];
    for (const evType of eventsToSend) {
      const payload: Record<string, unknown> = {
        eventId: makeRequestId(`ad_${evType}`),
        eventType: evType,
        placementId,
        timestamp: new Date().toISOString(),
        context: { device: 'desktop', route: '/' },
      };
      if (creativeId) payload.creativeId = creativeId;
      if (campaignId) payload.campaignId = campaignId;

      const resAdEv = client.post('/ads/events', payload, {
        tagName: 'POST /ads/events',
        flow: 'ads',
        kind: 'api',
      });
      check(resAdEv, { 'ads/events 202': (r) => r.status === 202 });
    }
  });
}
