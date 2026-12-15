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
  runRefClick: boolean
): void {
  group('01. Phim - Danh sach & Tim kiem', () => {
    const resList = client.get('/movies?page=1&limit=24&sort=updated', {
      tagName: 'GET /movies (list)',
      flow: 'movies-search',
      kind: 'api',
    });
    check(resList, { 'movies list 200': (r) => r.status === 200 });

    const q = pickRandom(keywords);
    const resSearch = client.get(`/movies?q=${encodeURIComponent(q)}&sort=views&page=1&limit=12`, {
      tagName: 'GET /movies?q= (search)',
      flow: 'movies-search',
      kind: 'api',
    });
    check(resSearch, { 'movies search 200': (r) => r.status === 200 });

    if (runRefClick) {
      const resRef = client.post(
        '/ref-clicks',
        { code: 'K6TEST01' },
        {
          tagName: 'POST /ref-clicks',
          flow: 'movies-search',
          kind: 'api',
          expectedRateLimit: true,
        }
      );
      check(resRef, { 'ref-clicks 204 or 429': (r) => r.status === 204 || r.status === 429 });
    }
  });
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
      const hlsSrc = sources.find(
        (s) => typeof s?.allowedEmbedUrl === 'string' && s.allowedEmbedUrl.startsWith('/api/v1/hls/play/')
      );
      if (hlsSrc) hlsMasterPath = hlsSrc.allowedEmbedUrl;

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
