import { check, group, sleep } from 'k6';
import { HttpClient } from '../../../core/clients/http-client.ts';

export interface HlsWatchOptions {
  skipMedia?: boolean;
  maxSegments?: number;
  segmentSleepSec?: number;
  flowName?: string;
}

export function runHlsStreamFlow(
  client: HttpClient,
  hlsMasterPath: string | null,
  opts: HlsWatchOptions | boolean = {}
): void {
  if (!hlsMasterPath) return;

  const resolved: HlsWatchOptions =
    typeof opts === 'boolean' ? { skipMedia: opts } : opts;
  const skipMedia = Boolean(resolved.skipMedia);
  const maxSegments = resolved.maxSegments ?? 2;
  const segmentSleepSec = resolved.segmentSleepSec ?? 1;
  const flowName = resolved.flowName || 'hls-stream';

  group('01. Phim - Phat HLS + Edge verify', () => {
    const resMaster = client.get(hlsMasterPath, {
      tagName: 'GET /hls/master.m3u8',
      flow: flowName,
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
      flow: flowName,
      kind: 'api',
      absolutePath: true,
    });
    check(resIndex, { 'index.m3u8 200': (r) => r.status === 200 });

    if (resIndex.status !== 200 || typeof resIndex.body !== 'string') return;

    // Một số variant có EXT-X-KEY AES-128, một số bản copy trực tiếp không có
    const keyMatch = resIndex.body.match(/URI="([^"]+)"/);
    if (keyMatch) {
      const resKey = client.get(keyMatch[1], {
        tagName: 'GET /hls-key',
        flow: flowName,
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
      // Hỗ trợ cả /hls-edge/*.jpg, /hls-edge/*.png, /tg/...
      const segPaths = resIndex.body
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && !l.startsWith('#') && (l.startsWith('/hls-edge/') || l.startsWith('/tg/') || l.startsWith('/')))
        .slice(0, maxSegments);

      for (let i = 0; i < segPaths.length; i++) {
        const resSeg = client.get(segPaths[i], {
          tagName: 'GET /hls-edge/* (segment)',
          flow: flowName,
          kind: 'media',
          absolutePath: true,
          responseType: 'binary',
        });
        check(resSeg, {
          'segment media 200': (r) => {
            const buf = r.body as ArrayBuffer | null;
            return r.status === 200 && Boolean(buf) && buf!.byteLength > 100;
          },
        });
        if (i < segPaths.length - 1 && segmentSleepSec > 0) {
          sleep(segmentSleepSec);
        }
      }
    }
  });
}
