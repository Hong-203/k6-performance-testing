import { check, group } from 'k6';
import { HttpClient } from '../../../core/clients/http-client.ts';
import { pickRandom } from '../../../core/data/loader.ts';

export function runAdminAuthVerifyFlow(client: HttpClient): void {
  group('04. Quan tri - Xac thuc phien', () => {
    const resMe = client.get('/admin/auth/me', {
      tagName: 'GET /admin/auth/me',
      flow: 'admin-auth',
      kind: 'api',
    });
    check(resMe, {
      'admin auth/me 200': (r) => r.status === 200,
    });
  });
}

export function runAdminMoviesReadFlow(client: HttpClient, fallbackIds: string[]): void {
  let pickedId = pickRandom(fallbackIds);

  group('05. Quan tri Phim - Doc danh sach & chi tiet', () => {
    const resMeta = client.get('/admin/content/meta', {
      tagName: 'GET /admin/content/meta',
      flow: 'admin-movies-read',
      kind: 'api',
    });
    check(resMeta, { 'admin content/meta 200': (r) => r.status === 200 });

    const resList = client.get('/admin/content/movies?page=1&meta=1', {
      tagName: 'GET /admin/content/movies (list)',
      flow: 'admin-movies-read',
      kind: 'api',
    });
    const okList = check(resList, { 'admin content/movies 200': (r) => r.status === 200 });
    if (okList) {
      try {
        const rows = (resList.json() as any)?.rows || [];
        if (Array.isArray(rows) && rows.length > 0) {
          const picked = pickRandom(rows);
          if (picked?.id) pickedId = picked.id;
        }
      } catch (_) {}
    }

    const resSearch = client.get(`/admin/content/movies?q=${encodeURIComponent(pickedId)}&page=1`, {
      tagName: 'GET /admin/content/movies?q= (search)',
      flow: 'admin-movies-read',
      kind: 'api',
    });
    check(resSearch, { 'admin movies search 200': (r) => r.status === 200 });

    const resDetail = client.get(`/admin/content/movies/${pickedId}`, {
      tagName: 'GET /admin/content/movies/{id}',
      flow: 'admin-movies-read',
      kind: 'api',
    });
    check(resDetail, { 'admin movie detail 200': (r) => r.status === 200 });

    const resExtras = client.get(`/admin/content/movies/${pickedId}/extras`, {
      tagName: 'GET /admin/content/movies/{id}/extras',
      flow: 'admin-movies-read',
      kind: 'api',
    });
    check(resExtras, { 'admin movie extras 200': (r) => r.status === 200 });

    const resIngest = client.get(`/admin/content/movies/${pickedId}/ingest`, {
      tagName: 'GET /admin/content/movies/{id}/ingest',
      flow: 'admin-movies-read',
      kind: 'api',
    });
    check(resIngest, { 'admin movie ingest 200': (r) => r.status === 200 });

    const resHistory = client.get('/admin/content/history?page=1', {
      tagName: 'GET /admin/content/history',
      flow: 'admin-movies-read',
      kind: 'api',
    });
    check(resHistory, { 'admin content/history 200': (r) => r.status === 200 });

    const resJobs = client.get('/admin/content/jobs?kind=movie.publish', {
      tagName: 'GET /admin/content/jobs',
      flow: 'admin-movies-read',
      kind: 'api',
    });
    check(resJobs, { 'admin content/jobs 200': (r) => r.status === 200 });

    const resTrash = client.get('/admin/content/trash', {
      tagName: 'GET /admin/content/trash',
      flow: 'admin-movies-read',
      kind: 'api',
    });
    check(resTrash, { 'admin content/trash 200': (r) => r.status === 200 });
  });
}

export function runAdminMoviesWriteLifecycle(client: HttpClient): void {
  const uniqueSuffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const draftId = `k6-perf-${__VU}-${uniqueSuffix}`.slice(0, 40);

  group('05. Quan tri Phim - Tao nhap, sua, preview & xoa sach', () => {
    const basePayload = {
      slug: draftId,
      seoTitle: null,
      seoDescription: null,
      cast: [],
      type: 'movie',
      year: 2026,
      title: `K6 Perf Draft ${draftId}`,
      genres: ['Hành động'],
      countries: [],
      gallery: [],
      quality: 'HD',
      sources: [], // Không gắn source để DELETE xóa mềm hợp lệ không bị IN_USE
      episodes: [],
      ageRating: null,
      directors: [],
      imdbScore: null,
      posterUrl: 'https://picsum.photos/seed/k6perf/480/720.webp',
      audioBadge: null,
      backdropUrl: null,
      description: 'Bản nháp kiểm thử hiệu năng tự động từ k6, sẽ được xóa mềm ngay sau khi tạo.',
      durationSec: 5400,
      episodeCount: null,
      originalTitle: null,
      episodeNavVerified: false,
    };

    const resCreate = client.put(
      `/admin/content/movies/${draftId}`,
      { payload: basePayload, isNew: true },
      {
        tagName: 'PUT /admin/content/movies/{id} (create)',
        flow: 'admin-movies-write',
        kind: 'api',
      }
    );
    const okCreate = check(resCreate, {
      'admin create draft 200': (r) => r.status === 200,
    });
    if (!okCreate) return;

    let rev = 1;
    try {
      rev = (resCreate.json() as any)?.revision ?? 1;
    } catch (_) {}

    const resUpdate = client.put(
      `/admin/content/movies/${draftId}`,
      {
        payload: { ...basePayload, title: `K6 Perf Updated ${draftId}` },
        revision: rev,
      },
      {
        tagName: 'PUT /admin/content/movies/{id} (update)',
        flow: 'admin-movies-write',
        kind: 'api',
      }
    );
    check(resUpdate, { 'admin update draft 200': (r) => r.status === 200 });

    const resPreview = client.post(
      `/admin/content/movies/${draftId}/preview`,
      {},
      {
        tagName: 'POST /admin/content/movies/{id}/preview',
        flow: 'admin-movies-write',
        kind: 'api',
      }
    );
    const okPrev = check(resPreview, {
      'admin preview draft 201': (r) => r.status === 201 || r.status === 200,
    });
    if (okPrev) {
      try {
        const previewToken = (resPreview.json() as any)?.token;
        if (previewToken) {
          const resGetPrev = client.get(`/admin/content/preview/${previewToken}`, {
            tagName: 'GET /admin/content/preview/{token}',
            flow: 'admin-movies-write',
            kind: 'api',
          });
          check(resGetPrev, { 'admin get preview 200': (r) => r.status === 200 });
        }
      } catch (_) {}
    }

    const resDelete = client.del(
      `/admin/content/movies/${draftId}`,
      { reason: 'K6 performance test cleanup' },
      {
        tagName: 'DELETE /admin/content/movies/{id}',
        flow: 'admin-movies-write',
        kind: 'api',
      }
    );
    check(resDelete, { 'admin delete draft 200': (r) => r.status === 200 });
  });
}
