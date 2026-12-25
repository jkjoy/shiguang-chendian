import { authRoute, requireAdmin, sameOrigin } from './auth.js';
import { adminMedia } from './media.js';
import {
  all, cleanEmail, cleanText, cleanUrl, decodeMoment, first, HttpError, id,
  json, nullableId, readJson, run, settings, statement, validateSettings,
} from './shared.js';

const commentSelect = "SELECT d.*, coalesce(p.title, '留言板') AS post_title, p.slug AS post_slug " +
  'FROM comments d LEFT JOIN posts p ON p.id = d.post_id';
const postSelect = 'SELECT p.*, c.name AS category_name, c.slug AS category_slug, ' +
  "(SELECT json_group_array(tag_id) FROM post_tags WHERE post_id = p.id) AS tag_ids " +
  'FROM posts p LEFT JOIN categories c ON c.id = p.category_id';
const categorySelect = 'SELECT c.*, parent.name AS parent_name FROM categories c ' +
  'LEFT JOIN categories parent ON parent.id = c.parent_id';

const resources = {
  posts: {
    select: postSelect,
    list: 'SELECT id, title, slug, status, pinned, views, updated_at FROM posts ORDER BY updated_at DESC, id DESC',
    key: 'p.id',
    decode: post => ({ ...post, tag_ids: JSON.parse(post.tag_ids) }),
  },
  categories: { select: categorySelect, key: 'c.id', order: 'c.id' },
  tags: { select: 'SELECT * FROM tags', key: 'id', order: 'name, id' },
  pages: {
    select: 'SELECT * FROM pages',
    list: 'SELECT id, title, slug, status, layout, updated_at FROM pages ORDER BY updated_at DESC, id DESC',
    key: 'id',
  },
  links: { select: 'SELECT * FROM links', key: 'id', order: 'sort_order, id' },
  moments: { select: 'SELECT * FROM moments', key: 'id', order: 'created_at DESC, id DESC', decode: decodeMoment },
  comments: { select: commentSelect, key: 'd.id', order: 'd.id DESC' },
  gallery: { select: 'SELECT * FROM gallery', key: 'id', order: 'sort_order, id' },
};

async function dashboard(db) {
  const [stats, recentPosts, recentComments] = await Promise.all([
    first(db, "SELECT count(*) AS posts, count(*) FILTER (WHERE status = 'published') AS published, " +
      "count(*) FILTER (WHERE status = 'draft') AS drafts, coalesce(sum(views), 0) AS views, " +
      "(SELECT count(*) FROM categories) AS categories, (SELECT count(*) FROM tags) AS tags, " +
      "(SELECT count(*) FROM pages) AS pages, (SELECT count(*) FROM links) AS links, " +
      "(SELECT count(*) FROM moments) AS moments, (SELECT count(*) FROM comments) AS comments, " +
      "(SELECT count(*) FROM comments WHERE status = 'pending') AS pending FROM posts"),
    all(db, 'SELECT id, title, slug, status, updated_at, published_at, views FROM posts ORDER BY updated_at DESC, id DESC LIMIT 6'),
    all(db, commentSelect + ' ORDER BY d.id DESC LIMIT 6'),
  ]);
  return json({ stats, recentPosts, recentComments });
}

function slug(value, title) {
  const raw = cleanText(value, '链接别名', 100);
  const normalized = (raw || title).normalize('NFKC').toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '')
    .slice(0, 100).replace(/-+$/g, '');
  if (!normalized) throw new HttpError(400, '请填写有效的链接别名。');
  return normalized;
}

function choice(value, fallback, options, label) {
  if (value == null || value === '') return fallback;
  if (!options.includes(value)) throw new HttpError(400, label + '无效。');
  return value;
}

function flag(value, fallback) {
  if (value == null) return fallback;
  if ([true, 1, '1'].includes(value)) return 1;
  if ([false, 0, '0'].includes(value)) return 0;
  throw new HttpError(400, '开关值格式有误。');
}

function sortOrder(value) {
  if (value == null || value === '') return 0;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || Math.abs(parsed) > 1000000) throw new HttpError(400, '排序值无效。');
  return parsed;
}

function markdown(value, max = 180000) {
  cleanText(value, '正文', max);
  if (value && value.length > max) throw new HttpError(400, '正文过长。');
  return value ?? '';
}

function publicationDate(value, status) {
  if (value == null || value === '') return status === 'published' ? new Date().toISOString() : null;
  if (typeof value !== 'string') throw new HttpError(400, '发布日期格式有误。');
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new HttpError(400, '发布日期格式有误。');
  return date.toISOString();
}

function publication(value) {
  return choice(value, 'draft', ['draft', 'published'], '发布状态');
}

function selectedTags(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 24) throw new HttpError(400, '每篇文章最多有 24 个标签。');
  return [...new Set(value.map(id))];
}

function momentImages(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 12) throw new HttpError(400, '每条动态最多有 12 张图片。');
  return value.map(image => cleanUrl(image, '图片地址', { required: true }));
}

function fields(resource, input) {
  if (resource === 'posts') {
    const title = cleanText(input.title, '文章标题', 180, true);
    const status = publication(input.status);
    return {
      title,
      slug: slug(input.slug, title),
      excerpt: cleanText(input.excerpt, '摘要', 1400),
      body: markdown(input.body),
      cover: cleanUrl(input.cover, '封面地址'),
      category_id: nullableId(input.category_id),
      status,
      pinned: flag(input.pinned, 0),
      allow_comments: flag(input.allow_comments, 1),
      published_at: publicationDate(input.published_at, status),
      updated_at: new Date().toISOString(),
    };
  }
  if (resource === 'categories' || resource === 'tags') {
    const name = cleanText(input.name, '名称', 80, true);
    const data = { name, slug: slug(input.slug, name), description: cleanText(input.description, '简介', 500) };
    if (resource === 'categories') data.parent_id = nullableId(input.parent_id);
    return data;
  }
  if (resource === 'pages') {
    const title = cleanText(input.title, '页面标题', 180, true);
    return {
      title,
      slug: slug(input.slug, title),
      body: markdown(input.body),
      layout: choice(input.layout, 'article', ['article', 'links', 'moments', 'gallery', 'archives', 'guestbook'], '页面布局'),
      status: publication(input.status),
      updated_at: new Date().toISOString(),
    };
  }
  if (resource === 'links') {
    return {
      name: cleanText(input.name, '站点名称', 120, true),
      url: cleanUrl(input.url, '站点地址', { required: true, relative: false }),
      avatar: cleanUrl(input.avatar, '头像地址'),
      description: cleanText(input.description, '站点简介', 500),
      sort_order: sortOrder(input.sort_order),
      enabled: flag(input.enabled, 1),
    };
  }
  if (resource === 'moments') {
    const body = markdown(input.body, 10000);
    const images = momentImages(input.images);
    if (!body.trim() && !images.length) throw new HttpError(400, '请填写动态内容或添加图片。');
    return { body, images: JSON.stringify(images), status: publication(input.status), updated_at: new Date().toISOString() };
  }
  if (resource === 'gallery') {
    return {
      title: cleanText(input.title, '图片标题', 120, true),
      caption: cleanText(input.caption, '图片说明', 500),
      image: cleanUrl(input.image, '图片地址', { required: true }),
      sort_order: sortOrder(input.sort_order),
      enabled: flag(input.enabled, 1),
    };
  }
  return {
    name: cleanText(input.name, '昵称', 60, true),
    email: cleanEmail(input.email),
    url: cleanUrl(input.url, '个人网站', { relative: false }),
    body: cleanText(input.body, '评论', 2500, true),
    status: choice(input.status, 'pending', ['pending', 'approved', 'rejected'], '审核状态'),
  };
}

function insertStatement(db, resource, data) {
  const values = Object.values(data);
  return statement(db, 'INSERT INTO ' + resource + ' (' + Object.keys(data).join(', ') + ') VALUES (' +
    values.map(() => '?').join(', ') + ') RETURNING id', ...values);
}

function updateStatement(db, resource, data, recordId) {
  return statement(db, 'UPDATE ' + resource + ' SET ' + Object.keys(data).map(key => key + ' = ?').join(', ') +
    ' WHERE id = ? RETURNING id', ...Object.values(data), recordId);
}

async function getItem(db, definition, recordId) {
  const item = await first(db, definition.select + ' WHERE ' + definition.key + ' = ?', recordId);
  if (!item) throw new HttpError(404, '找不到这条记录。');
  return definition.decode ? definition.decode(item) : item;
}

async function changeItem(db, definition, resource, proposed, recordId) {
  const existing = recordId == null ? null : await getItem(db, definition, recordId);
  const input = { ...existing, ...proposed };
  const data = fields(resource, input);
  if (resource === 'comments' && !existing) {
    data.post_id = nullableId(input.post_id);
    data.parent_id = nullableId(input.parent_id);
    if (data.parent_id !== null && !await first(db, 'SELECT id FROM comments WHERE id = ? AND post_id IS ?', data.parent_id, data.post_id)) {
      throw new HttpError(400, '上级评论无效。');
    }
  }
  const operation = existing ? updateStatement(db, resource, data, recordId) : insertStatement(db, resource, data);
  let written;
  if (resource === 'posts' && (!existing || Object.hasOwn(proposed, 'tag_ids'))) {
    const tags = selectedTags(input.tag_ids);
    const changes = [operation];
    if (existing) changes.push(statement(db, 'DELETE FROM post_tags WHERE post_id = ?', recordId));
    for (const tag of tags) {
      const assignment = existing
        ? statement(db, 'INSERT INTO post_tags(post_id, tag_id) VALUES (?, ?)', recordId, tag)
        : statement(db, 'INSERT INTO post_tags(post_id, tag_id) VALUES ((SELECT id FROM posts WHERE slug = ?), ?)', data.slug, tag);
      changes.push(assignment);
    }
    written = (await db.batch(changes))[0].results[0];
  } else {
    written = await operation.first();
  }
  if (!written) throw new HttpError(404, '找不到这条记录。');
  return json({ item: await getItem(db, definition, written.id) }, existing ? 200 : 201);
}

export async function adminRoute(request, env, parts) {
  const [resource, selector] = parts;
  const method = request.method;
  if (method !== 'GET') sameOrigin(request);
  if (!selector && ['session', 'setup', 'login', 'logout', 'account'].includes(resource)) return authRoute(request, env, resource);
  await requireAdmin(request, env);
  const db = env.DB;
  if (resource === 'media') return adminMedia(request, db, selector);
  if (resource === 'dashboard' && !selector && method === 'GET') return dashboard(db);
  if (resource === 'settings' && !selector) {
    if (method === 'PUT') {
      const input = await readJson(request);
      const changes = validateSettings(input.settings);
      if (changes.length) {
        await db.batch(changes.map(([key, value]) => statement(db,
          'INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value)));
      }
    } else if (method !== 'GET') {
      throw new HttpError(405, '请求方式不受支持。');
    }
    return json({ settings: await settings(db) });
  }
  if (!Object.hasOwn(resources, resource) || parts.length > 2) throw new HttpError(404, '找不到请求的接口。');
  const definition = resources[resource];
  const recordId = selector ? id(selector) : null;
  if (method === 'GET') {
    if (recordId !== null) return json({ item: await getItem(db, definition, recordId) });
    if (definition.list) return json({ items: await all(db, definition.list) });
    const rows = await all(db, definition.select + ' ORDER BY ' + definition.order);
    return json({ items: definition.decode ? rows.map(definition.decode) : rows });
  }
  if ((method === 'POST' && recordId === null) || (method === 'PUT' && recordId !== null)) {
    return changeItem(db, definition, resource, await readJson(request), recordId);
  }
  if (method === 'DELETE' && recordId !== null) {
    const result = await run(db, 'DELETE FROM ' + resource + ' WHERE id = ?', recordId);
    if (!result.meta.changes) throw new HttpError(404, '找不到这条记录。');
    return json({ ok: true });
  }
  throw new HttpError(405, '请求方式不受支持。');
}
