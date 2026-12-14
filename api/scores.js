// The leaderboard's server function on Vercel: /api/scores. The logic is in _board.js; here it
// is connected to the project's Vercel Blob store (BLOB_READ_WRITE_TOKEN is set by Vercel).
import { put, list } from '@vercel/blob';
import { handlers } from './_board.js';

const { GET, POST } = handlers({
  async list(prefix) {
    /** @type {string[]} */
    const paths = [];
    /** @type {string | undefined} */
    let cursor;
    // A day's scores fit in a few pages; stop at 5000 to stay quick whatever happens
    for (let page = 0; page < 5; page++) {
      /** @type {import('@vercel/blob').ListBlobResult} */
      const r = await list({ prefix, cursor, limit: 1000 });
      paths.push(...r.blobs.map(b => b.pathname));
      if (!r.hasMore) break;
      cursor = r.cursor;
    }
    return paths;
  },
  async put(path, body) {
    await put(path, body, { access: 'public', contentType: 'application/json', addRandomSuffix: false });
  },
});

export { GET, POST };
