import { check, group } from 'k6';
import { HttpClient } from '../../../core/clients/http-client.ts';
import { makeRequestId } from '../../../core/auth/token-provider.ts';

export function runCommentsFlow(
  client: HttpClient,
  movieId: string,
  clientId: string,
  runWriteLifecycle: boolean
): void {
  const clientHeaders = { 'X-Client-Id': clientId };

  group('02. Binh luan', () => {
    const resList = client.get(`/movies/${movieId}/comments?sort=new&page=1`, {
      tagName: 'GET /movies/{id}/comments',
      flow: 'comments',
      kind: 'api',
      headers: clientHeaders,
    });
    check(resList, { 'comments list 200': (r) => r.status === 200 });

    if (runWriteLifecycle) {
      const resPost = client.post(
        `/movies/${movieId}/comments`,
        {
          body: `[k6] Binh luan kiem thu hieu nang #${__VU}-${__ITER}`,
          spoiler: false,
          clientRequestId: makeRequestId('cmt'),
        },
        {
          tagName: 'POST /movies/{id}/comments',
          flow: 'comments',
          kind: 'api',
          headers: clientHeaders,
          expectedRateLimit: true,
        }
      );
      check(resPost, { 'post comment 201 or 429': (r) => r.status === 201 || r.status === 429 });

      if (resPost.status === 201) {
        let createdId: string | null = null;
        try {
          createdId = (resPost.json() as any)?.comment?.id || null;
        } catch (_) {}

        if (createdId) {
          const resVote = client.put(
            `/comments/${createdId}/vote`,
            { value: 1 },
            {
              tagName: 'PUT /comments/{id}/vote',
              flow: 'comments',
              kind: 'api',
              headers: clientHeaders,
              expectedRateLimit: true,
            }
          );
          check(resVote, { 'vote 200 or 429': (r) => r.status === 200 || r.status === 429 });

          const resFlag = client.post(`/comments/${createdId}/flags`, null, {
            tagName: 'POST /comments/{id}/flags',
            flow: 'comments',
            kind: 'api',
            headers: clientHeaders,
            expectedRateLimit: true,
          });
          check(resFlag, { 'flag 202 or 429': (r) => r.status === 202 || r.status === 429 });

          const resDel = client.del(`/comments/${createdId}`, null, {
            tagName: 'DELETE /comments/{id}',
            flow: 'comments',
            kind: 'api',
            headers: clientHeaders,
            expectedRateLimit: true,
          });
          check(resDel, { 'delete own comment 200 or 429': (r) => r.status === 200 || r.status === 429 });
        }
      }
    }
  });
}
