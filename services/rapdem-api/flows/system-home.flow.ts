import { check, group } from 'k6';
import { HttpClient } from '../../../core/clients/http-client.ts';
import { pickRandom } from '../../../core/data/loader.ts';

export interface HomePickResult {
  slug: string;
  movieId: string;
}

export function runSystemAndHomeFlow(
  client: HttpClient,
  fallbackSlug: string,
  pageSlugs: string[],
  runStaticPages: boolean
): HomePickResult {
  let chosenSlug = fallbackSlug;
  let chosenMovieId = fallbackSlug;

  group('00-01. He thong & Trang chu', () => {
    const resConfig = client.get('/site-config', {
      tagName: 'GET /site-config',
      flow: 'system-home',
      kind: 'api',
    });
    check(resConfig, { 'site-config 200': (r) => r.status === 200 });

    const resHome = client.get('/home?locale=vi', {
      tagName: 'GET /home',
      flow: 'system-home',
      kind: 'api',
    });
    check(resHome, { 'home 200': (r) => r.status === 200 });

    if (resHome.status === 200) {
      try {
        const body = resHome.json() as any;
        const allMovies: any[] = [];
        for (const sec of body?.sections || []) {
          if (Array.isArray(sec?.movies)) allMovies.push(...sec.movies);
        }
        if (allMovies.length > 0) {
          const picked = pickRandom(allMovies);
          if (picked?.slug) chosenSlug = picked.slug;
          if (picked?.id) chosenMovieId = picked.id;
        }
      } catch (_) {}
    }

    const resPvView = client.post(
      '/page-views',
      { path: '/', device: 'desktop', event: 'view', first: __ITER === 0 },
      { tagName: 'POST /page-views (view)', flow: 'system-home', kind: 'api' }
    );
    check(resPvView, { 'page-views view 202': (r) => r.status === 202 });

    if (runStaticPages && pageSlugs.length > 0) {
      const slug = pickRandom(pageSlugs);
      const resPage = client.get(`/pages/${slug}`, {
        tagName: 'GET /pages/{slug}',
        flow: 'system-home',
        kind: 'api',
      });
      check(resPage, { 'pages/{slug} 200': (r) => r.status === 200 });

      const resRobots = client.get('/robots.txt', {
        tagName: 'GET /robots.txt',
        flow: 'system-home',
        kind: 'api',
      });
      check(resRobots, { 'robots.txt 200': (r) => r.status === 200 });

      const resSitemap = client.get('/sitemap.xml', {
        tagName: 'GET /sitemap.xml',
        flow: 'system-home',
        kind: 'api',
      });
      check(resSitemap, { 'sitemap.xml 200': (r) => r.status === 200 });
    }
  });

  return { slug: chosenSlug, movieId: chosenMovieId };
}
