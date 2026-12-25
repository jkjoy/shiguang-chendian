import { all, first, HttpError, json, run } from './shared.js';

const MAX_IMAGE = 1024 * 1024;
const metadata = 'id, name, mime_type, size, created_at';
const mediaPath = "'/api/media/' || media.id";
const mediaReferenced = [
  'SELECT 1 FROM posts WHERE instr(cover, ' + mediaPath + ') OR instr(body, ' + mediaPath + ')',
  'SELECT 1 FROM pages WHERE instr(body, ' + mediaPath + ')',
  'SELECT 1 FROM moments WHERE instr(body, ' + mediaPath + ') OR instr(images, ' + mediaPath + ')',
  'SELECT 1 FROM gallery WHERE instr(image, ' + mediaPath + ')',
  'SELECT 1 FROM links WHERE instr(avatar, ' + mediaPath + ')',
  'SELECT 1 FROM settings WHERE instr(value, ' + mediaPath + ')',
].map(query => ' AND NOT EXISTS (' + query + ')').join('');

async function readImage(request) {
  const tooLarge = () => new HttpError(413, '单张图片大小不能超过 1 MiB。');
  if (Number(request.headers.get('content-length')) > MAX_IMAGE) throw tooLarge();
  if (!request.body) throw new HttpError(400, '请选择图片。');
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_IMAGE) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  if (!size) throw new HttpError(400, '请选择图片。');
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function imageType(bytes) {
  const tag = (offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length));
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.length >= 24 && tag(0, 8) === '\x89PNG\r\n\x1a\n' && tag(12, 4) === 'IHDR') return 'image/png';
  if (bytes.length >= 13 && ['GIF87a', 'GIF89a'].includes(tag(0, 6))) return 'image/gif';
  if (bytes.length >= 16 && tag(0, 4) === 'RIFF' && tag(8, 4) === 'WEBP' &&
    ['VP8 ', 'VP8L', 'VP8X'].includes(tag(12, 4))) return 'image/webp';
  if (bytes.length >= 16 && tag(4, 4) === 'ftyp') {
    const size = new DataView(bytes.buffer).getUint32(0);
    if (size >= 16 && size <= bytes.length && size % 4 === 0) {
      if (['avif', 'avis'].includes(tag(8, 4))) return 'image/avif';
      for (let offset = 16; offset < size; offset += 4) {
        if (['avif', 'avis'].includes(tag(offset, 4))) return 'image/avif';
      }
    }
  }
  throw new HttpError(415, '请选择 JPEG、PNG、GIF、WebP 或 AVIF 图片。');
}

function withUrl(row) {
  return { ...row, url: '/api/media/' + row.id };
}

function mediaId(value) {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new HttpError(404, '找不到这张图片。');
  return value;
}

function fileName(request, mimeType) {
  const fallback = 'image.' + mimeType.split('/')[1];
  const value = request.headers.get('x-media-name');
  if (!value) return fallback;
  try {
    return decodeURIComponent(value).split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 160) || fallback;
  } catch {
    return fallback;
  }
}

export async function adminMedia(request, db, selector) {
  if (!selector && request.method === 'GET') {
    const rows = await all(db, 'SELECT ' + metadata + ' FROM media ORDER BY created_at DESC, id');
    return json({ items: rows.map(withUrl) });
  }
  if (!selector && request.method === 'POST') {
    const bytes = await readImage(request);
    const mimeType = imageType(bytes);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const id = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    const created = await first(db, 'INSERT INTO media(id, name, mime_type, size, data) VALUES (?, ?, ?, ?, ?) ' +
      'ON CONFLICT(id) DO NOTHING RETURNING ' + metadata,
    id, fileName(request, mimeType), mimeType, bytes.byteLength, bytes.buffer);
    const item = created || await first(db, 'SELECT ' + metadata + ' FROM media WHERE id = ?', id);
    if (!item) throw new HttpError(409, '图片在上传期间被删除，请重新上传。');
    return json({ item: withUrl(item) }, created ? 201 : 200);
  }
  if (selector && request.method === 'DELETE') {
    const id = mediaId(selector);
    const result = await run(db, 'DELETE FROM media WHERE id = ?' + mediaReferenced, id);
    if (!result.meta.changes) {
      if (!await first(db, 'SELECT id FROM media WHERE id = ?', id)) throw new HttpError(404, '找不到这张图片。');
      throw new HttpError(409, '这张图片仍被内容引用，请移除引用后再删除。');
    }
    return json({ ok: true });
  }
  throw new HttpError(405, '请求方式不受支持。');
}

export async function publicMedia(request, db, selector) {
  const head = request.method === 'HEAD';
  if (!head && request.method !== 'GET') throw new HttpError(405, '请求方式不受支持。');
  const id = mediaId(selector);
  const etag = '"' + id + '"';
  const conditional = (request.headers.get('if-none-match') || '').split(',').some(value => {
    const tag = value.trim();
    return tag === '*' || tag.replace(/^W\//, '') === etag;
  });
  const fields = head || conditional ? 'mime_type, size' : 'mime_type, size, data';
  const item = await first(db, 'SELECT ' + fields + ' FROM media WHERE id = ?', id);
  if (!item) throw new HttpError(404, '找不到这张图片。');
  const headers = {
    'cache-control': 'public, max-age=31536000, immutable',
    'content-security-policy': "default-src 'none'; sandbox",
    'content-type': item.mime_type,
    'x-content-type-options': 'nosniff',
    etag,
  };
  if (conditional) return new Response(null, { status: 304, headers });
  return new Response(head ? null : new Uint8Array(item.data), {
    headers: { ...headers, 'content-length': String(item.size) },
  });
}
