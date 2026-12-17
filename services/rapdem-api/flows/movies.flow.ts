import { check, group } from 'k6';
import { HttpClient } from '../../../core/clients/http-client.ts';
import { makeRequestId } from '../../../core/auth/token-provider.ts';
import { pickRandom } from '../../../core/data/loader.ts';

export interface MovieDetailResult {
  movieId: string;
  hlsMasterPath: string | null;
}

export function runMoviesSearchFlow(
  client: HttpClient,
  keywords: string[],
  runRefClick: boolean,
  flowName = 'movies-search'
): string[] {
  const discoveredSlugs: string[] = [];

  group('01. Phim - Danh sach & Tim kiem', () => {
    const resHealth = client.get('/health', {
      tagName: 'GET /health',
      flow: flowName,
      kind: 'api',
    });
    check(resHealth, { 'health 200': (r) => r.status === 200 });

    const resList = client.get('/movies?page=1&pageSize=24&sort=updated&fields=card', {
      tagName: 'GET /movies (list)',
      flow: flowName,
      kind: 'api',
    });
    const okList = check(resList, { 'movies list 200': (r) => r.status === 200 });
    if (okList) {
      try {
        const items = (resList.json() as any)?.items || [];
        for (const it of items) {
          if (it?.slug) discoveredSlugs.push(it.slug);
        }
      } catch (_) {}
    }

    const q = pickRandom(keywords);
    const resSuggest = client.get(`/movies/suggest?q=${encodeURIComponent(q)}&pageSize=8`, {
      tagName: 'GET /movies/suggest',
      flow: flowName,
      kind: 'api',
    });
    check(resSuggest, { 'movies suggest 200': (r) => r.status === 200 });

    const resSearch = client.get(`/movies?q=${encodeURIComponent(q)}&sort=views&page=1&pageSize=12`, {
      tagName: 'GET /movies?q= (search)',
      flow: flowName,
      kind: 'api',
    });
    check(resSearch, { 'movies search 200': (r) => r.status === 200 });

    const resRandom = client.get('/movies/random', {
      tagName: 'GET /movies/random',
      flow: flowName,
      kind: 'api',
    });
    check(resRandom, { 'movies random 200': (r) => r.status === 200 });

    if (runRefClick) {
      const resRef = client.post(
        '/ref-clicks',
        { code: 'K6TEST01' },
        {
          tagName: 'POST /ref-clicks',
          flow: flowName,
          kind: 'api',
          expectedRateLimit: true,
        }
      );
      check(resRef, { 'ref-clicks 204 or 429': (r) => r.status === 204 || r.status === 429 });
    }
  });

  return discoveredSlugs;
}

export function runMovieDetailFlow(
  client: HttpClient,
  slug: string,
  clientId: string,
  runReport: boolean
): MovieDetailResult {
  let movieId = slug;
  let hlsMasterPath: string | null = null;

  group('01. Phim - Chi tiet & View', () => {
    const resDetail = client.get(`/movies/${slug}`, {
      tagName: 'GET /movies/{id}',
      flow: 'movie-detail',
      kind: 'api',
    });
    const okDetail = check(resDetail, { 'movie detail 200': (r) => r.status === 200 });

    if (okDetail) {
      const movie = resDetail.json() as any;
      movieId = movie?.id || slug;

      // Nếu là phim bộ có danh sách tập, gọi API chi tiết 1 tập (API-04)
      const seasons: any[] = Array.isArray(movie?.seasons) ? movie.seasons : [];
      const firstEp = seasons[0]?.episodes?.[0];
      if (firstEp?.id) {
        const resEp = client.get(`/movies/${movieId}/episodes/${firstEp.id}`, {
          tagName: 'GET /movies/{id}/episodes/{episodeId}',
          flow: 'movie-detail',
          kind: 'api',
        });
        const okEp = check(resEp, { 'movie episode detail 200': (r) => r.status === 200 });
        if (okEp) {
          try {
            const epSources: any[] = (resEp.json() as any)?.sources || [];
            const epHls = epSources.find((s) => {
              const u = s?.url || s?.allowedEmbedUrl || '';
              return typeof u === 'string' && u.startsWith('/api/v1/hls/play/');
            });
            if (epHls) hlsMasterPath = epHls.url || epHls.allowedEmbedUrl;
          } catch (_) {}
        }
      }

      const resPvPlay = client.post(
        '/page-views',
        { path: `/xem/${slug}`, device: 'desktop', event: 'play' },
        { tagName: 'POST /page-views (play)', flow: 'movie-detail', kind: 'api' }
      );
      check(resPvPlay, { 'page-views play 202': (r) => r.status === 202 });

      const resView = client.post(`/movies/${movieId}/views`, null, {
        tagName: 'POST /movies/{id}/views',
        flow: 'movie-detail',
        kind: 'api',
        headers: { 'X-Client-Id': clientId },
      });
      check(resView, { 'movie views 202': (r) => r.status === 202 });

      const sources: any[] = Array.isArray(movie?.sources) ? movie.sources : [];
      if (!hlsMasterPath) {
        const hlsSrc = sources.find((s) => {
          const u = s?.url || s?.allowedEmbedUrl || '';
          return typeof u === 'string' && u.startsWith('/api/v1/hls/play/');
        });
        if (hlsSrc) hlsMasterPath = hlsSrc.url || hlsSrc.allowedEmbedUrl;
      }

      let subUrl: string | null = null;
      for (const s of sources) {
        if (Array.isArray(s?.subtitles) && s.subtitles.length > 0 && s.subtitles[0]?.url) {
          subUrl = s.subtitles[0].url;
          break;
        }
      }
      if (subUrl && subUrl.startsWith('/api/v1/subtitles/')) {
        const resSub = client.get(subUrl, {
          tagName: 'GET /subtitles/{name}',
          flow: 'movie-detail',
          kind: 'api',
          absolutePath: true,
        });
        check(resSub, { 'subtitle vtt 200': (r) => r.status === 200 });
      }

      if (runReport) {
        const resRep = client.post(
          '/reports',
          {
            clientRequestId: makeRequestId('rep'),
            movieId,
            category: 'Khác',
            description: 'k6 smoke test check',
            device: 'desktop',
          },
          {
            tagName: 'POST /reports',
            flow: 'movie-detail',
            kind: 'api',
            expectedRateLimit: true,
          }
        );
        check(resRep, { 'reports 201 or 429': (r) => r.status === 201 || r.status === 429 });
      }
    }
  });

  return { movieId, hlsMasterPath };
}
