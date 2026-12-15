import { check, group, sleep } from 'k6';
import { HttpClient } from '../../../core/clients/http-client.ts';

export function runHlsStreamFlow(
  client: HttpClient,
  hlsMasterPath: string | null,
  skipMedia: boolean
): void {
  if (!hlsMasterPath) return;

  group('01. Phim - Phat HLS + Edge verify', () => {
    const resMaster = client.get(hlsMasterPath, {
      tagName: 'GET /hls/master.m3u8',
      flow: 'hls-stream',
      kind: 'api',
      absolutePath: true,
    });
    check(resMaster, { 'master.m3u8 200': (r) => r.status === 200 });

    if (resMaster.status !== 200 || typeof resMaster.body !== 'string') return;

    const variantPath = resMaster.body
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.includes('/index.m3u8'));
    if (!variantPath) return;

    const resIndex = client.get(variantPath, {
      tagName: 'GET /hls/index.m3u8',
      flow: 'hls-stream',
      kind: 'api',
      absolutePath: true,
    });
    check(resIndex, { 'index.m3u8 200': (r) => r.status === 200 });

    if (resIndex.status !== 200 || typeof resIndex.body !== 'string') return;

    const keyMatch = resIndex.body.match(/URI="([^"]+)"/);
    if (keyMatch) {
      const resKey = client.get(keyMatch[1], {
        tagName: 'GET /hls-key',
        flow: 'hls-stream',
        kind: 'api',
        absolutePath: true,
        responseType: 'binary',
      });
      check(resKey, {
        'hls-key 200 (16 bytes)': (r) => {
          const buf = r.body as ArrayBuffer | null;
          return r.status === 200 && Boolean(buf) && buf!.byteLength === 16;
        },
      });
    }

    if (!skipMedia) {
      const segPaths = resIndex.body
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('/hls-edge/'))
        .slice(0, 2);

      for (const seg of segPaths) {
        const resSeg = client.get(seg, {
          tagName: 'GET /hls-edge/*.png',
          flow: 'hls-stream',
          kind: 'media',
          absolutePath: true,
          responseType: 'binary',
        });
        check(resSeg, { 'segment .png 200': (r) => r.status === 200 });
        sleep(1);
      }
    }
  });
}
