import { sameOrigin, throttle } from './auth.js';
import {
  all, cleanEmail, cleanText, cleanUrl, decodeMoment, first,
  HttpError, json, nullableId, readJson, settingsFromRows, statement,
} from './shared.js';

const postFields = 'p.id, p.title, p.slug, p.excerpt, p.cover, p.category_id, p.published_at, p.updated_at, ' +
  'p.views, p.likes, p.pinned, p.allow_comments, c.name AS category_name, c.slug AS category_slug';
const postColumns = postFields + ', ' +
  "(WITH RECURSIVE thread(id) AS (SELECT id FROM comments WHERE post_id = p.id AND parent_id IS NULL AND status = 'approved' " +
  "UNION ALL SELECT d.id FROM comments d JOIN thread ON thread.id = d.parent_id WHERE d.status = 'approved') " +
  'SELECT count(*) FROM thread) AS comment_count';
const fromPosts = ' FROM posts p LEFT JOIN categories c ON c.id = p.category_id ';
const newest = 'p.published_at DESC, p.id DESC';
const published = "p.status = 'published'";

// Start with the latest replies and check just their ancestors. A hidden parent
// must also hide its replies in the sidebar, even when the replies are approved.
const recentCommentsSql = "SELECT c.id, c.post_id, c.parent_id, c.name, c.url, c.body, c.created_at, " +
  "p.slug AS post_slug, coalesce(p.title, '留言板') AS post_title " +
  "FROM comments c LEFT JOIN posts p ON p.id = c.post_id " +
  "WHERE c.status = 'approved' AND (p.status = 'published' OR c.post_id IS NULL) " +
  "AND (c.parent_id IS NULL OR EXISTS (WITH RECURSIVE ancestors(parent_id) AS (" +
  "SELECT parent_id FROM comments WHERE id = c.parent_id AND status = 'approved' " +
  "UNION ALL SELECT a.parent_id FROM comments a JOIN ancestors v ON a.id = v.parent_id WHERE a.status = 'approved') " +
  'SELECT 1 FROM ancestors WHERE parent_id IS NULL)) ORDER BY c.id DESC ';

function approvedCommentsStatement(db, postId) {
  return statement(db, "WITH RECURSIVE visible AS (" +
    "SELECT id, parent_id, name, url, body, created_at FROM comments " +
    "WHERE post_id IS ? AND parent_id IS NULL AND status = 'approved' " +
    "UNION ALL SELECT c.id, c.parent_id, c.name, c.url, c.body, c.created_at " +
    "FROM comments c JOIN visible v ON c.parent_id = v.id WHERE c.status = 'approved') " +
    "SELECT * FROM visible ORDER BY id", postId);
}

const categoryCounts = "SELECT c.*, parent.name AS parent_name, parent.slug AS parent_slug, " +
  "(SELECT count(*) FROM posts p WHERE p.status = 'published' AND p.category_id IN (" +
  "SELECT c.id UNION ALL SELECT id FROM categories WHERE parent_id = c.id)) AS count " +
  "FROM categories c LEFT JOIN categories parent ON parent.id = c.parent_id ORDER BY c.id";
const tagCounts = 'SELECT t.*, coalesce(n.total, 0) AS count FROM tags t LEFT JOIN (' +
  'SELECT pt.tag_id, count(*) AS total FROM post_tags pt JOIN posts p ON p.id = pt.post_id ' +
  "WHERE p.status = 'published' GROUP BY pt.tag_id) n ON n.tag_id = t.id ORDER BY t.name";
const siteStats = "WITH RECURSIVE visible(id, post_id) AS (" +
  "SELECT id, post_id FROM comments WHERE parent_id IS NULL AND status = 'approved' " +
  "UNION ALL SELECT c.id, c.post_id FROM comments c JOIN visible v ON c.parent_id = v.id WHERE c.status = 'approved') " +
  "SELECT count(*) AS posts, coalesce(sum(views), 0) AS views, min(published_at) AS first_post_at, " +
  "(SELECT count(*) FROM categories) AS categories, (SELECT count(*) FROM tags) AS tags, " +
  "(SELECT count(*) FROM links WHERE enabled = 1) AS links, " +
  "(SELECT count(*) FROM visible v LEFT JOIN posts p2 ON p2.id = v.post_id " +
  "WHERE v.post_id IS NULL OR p2.status = 'published') AS comments FROM posts p WHERE " + published;
const publishedPages = "SELECT id, title, slug, layout, updated_at FROM pages WHERE status = 'published' ORDER BY id";
const links = 'SELECT * FROM links WHERE enabled = 1 ORDER BY sort_order, id';
const publishedPosts = 'SELECT ' + postColumns + fromPosts + 'WHERE ' + published;
const rankedPosts = 'SELECT p.title, p.slug FROM posts p WHERE ' + published;
const popularOrder = ' ORDER BY p.views DESC, ' + newest;
const pinnedOrder = ' AND p.pinned = 1 ORDER BY ' + newest + ' LIMIT 6';

// Each view is read in one D1 batch. The default /api/site keeps its full shape.
async function site(db, view) {
  const queries = { settings: 'SELECT key, value FROM settings' };
  const metadata = ['robots', 'feed', 'sitemap'].includes(view);
  const html = ['home', 'blog', 'page', 'categories', 'tags'].includes(view);
  if (metadata) {
    queries.settings += view === 'feed' ? " WHERE key IN ('site_url', 'title', 'description')" : " WHERE key = 'site_url'";
    if (view === 'feed') {
      queries.posts = 'SELECT title, slug, excerpt, published_at FROM posts p WHERE ' + published + ' ORDER BY ' + newest + ' LIMIT 20';
    }
    if (view === 'sitemap') {
      queries.posts = 'SELECT slug FROM posts p WHERE ' + published + ' ORDER BY ' + newest;
      queries.pages = "SELECT slug FROM pages WHERE status = 'published' ORDER BY id";
      queries.categories = 'SELECT slug FROM categories ORDER BY id';
      queries.tags = 'SELECT slug FROM tags ORDER BY name';
    }
  } else if (html) {
    queries.categories = view === 'categories' ? categoryCounts : 'SELECT id, parent_id, name, slug, description FROM categories ORDER BY id';
    queries.tags = view === 'tags' ? tagCounts : 'SELECT name, slug, description FROM tags ORDER BY name';
    queries.pages = publishedPages;
    queries.stats = 'SELECT count(*) AS posts FROM posts p WHERE ' + published;
    queries.popular = rankedPosts + popularOrder + ' LIMIT 5';
    if (view === 'home') queries.featured = rankedPosts + pinnedOrder;
    if (view === 'home' || view === 'blog') queries.comments = recentCommentsSql + 'LIMIT 5';
  } else {
    queries.categories = categoryCounts;
    queries.tags = tagCounts;
    queries.pages = publishedPages;
    queries.links = links;
    queries.stats = siteStats;
    queries.latest = publishedPosts + ' ORDER BY ' + newest + ' LIMIT 6';
    queries.popular = publishedPosts + popularOrder + ' LIMIT 6';
    queries.featured = publishedPosts + pinnedOrder;
    queries.comments = recentCommentsSql + 'LIMIT 8';
  }

  const results = await db.batch(Object.values(queries).map(sql => statement(db, sql)));
  const data = Object.fromEntries(Object.keys(queries).map((key, i) => [key, results[i].results]));
  const config = settingsFromRows(data.settings);
  if (metadata) {
    const { site_url, title, description } = config;
    data.settings = view === 'feed' ? { site_url, title, description } : { site_url };
  } else {
    data.settings = config;
    data.stats = data.stats[0];
    if (!html) {
      for (const item of [...data.categories, ...data.tags]) item.post_count = item.count;
    }
  }
  return json(data);
}

async function postList(db, params) {
  const filters = [published];
  const values = [];
  const category = params.get('category');
  const tag = params.get('tag');
  const query = cleanText(params.get('q'), '搜索词', 120);
  if (category) {
    filters.push('(c.slug = ? OR c.parent_id = (SELECT id FROM categories WHERE slug = ?))');
    values.push(category, category);
  }
  if (tag) {
    filters.push('EXISTS (SELECT 1 FROM post_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.post_id = p.id AND t.slug = ?)');
    values.push(tag);
  }
  if (query) {
    filters.push('(instr(lower(p.title), lower(?)) OR instr(lower(p.excerpt), lower(?)) OR instr(lower(p.body), lower(?)))');
    values.push(query, query, query);
  }
  const where = fromPosts + 'WHERE ' + filters.join(' AND ');
  const { total, page_size } = await first(db,
    "SELECT count(*) AS total, (SELECT value FROM settings WHERE key = 'page_size') AS page_size" + where, ...values);
  const size = Math.min(24, Math.max(4, Number(page_size) || 8));
  const pages = Math.max(1, Math.ceil(total / size));
  const requestedPage = Number(params.get('page'));
  const page = Number.isSafeInteger(requestedPage) ? Math.min(pages, Math.max(1, requestedPage)) : 1;
  const order = query ? newest : 'p.pinned DESC, ' + newest;
  // Send a short passage for body matches without transferring the full article.
  const snippet = query && params.get('snippet') === '1'
    ? ', substr(p.body, max(1, instr(lower(p.body), lower(?)) - 24), 168) AS snippet' : '';
  const posts = await all(db, 'SELECT ' + postColumns + snippet + where + ' ORDER BY ' + order + ' LIMIT ? OFFSET ?',
    ...(snippet ? [query] : []), ...values, size, (page - 1) * size);
  return json({ posts, page, pages, total });
}

async function postDetail(db, slug) {
  const post = await first(db, 'SELECT ' + postFields + ', p.body' + fromPosts +
    'WHERE ' + published + ' AND p.slug = ?', slug);
  if (!post) throw new HttpError(404, '找不到这篇文章。');
  const postOrder = [post.published_at, post.id];
  const [tags, related, previous, next, comments] = await db.batch([
    statement(db, 'SELECT t.id, t.name, t.slug FROM tags t JOIN post_tags pt ON t.id = pt.tag_id WHERE pt.post_id = ? ORDER BY t.name', post.id),
    statement(db, 'SELECT ' + postColumns + fromPosts +
      'WHERE ' + published + ' AND p.id <> ? AND (p.category_id = ? OR EXISTS (' +
      'SELECT 1 FROM post_tags other JOIN post_tags mine ON other.tag_id = mine.tag_id ' +
      'WHERE mine.post_id = ? AND other.post_id = p.id)) ORDER BY ' + newest + ' LIMIT 4',
    post.id, post.category_id, post.id),
    statement(db, 'SELECT p.title, p.slug FROM posts p WHERE ' + published +
      ' AND (p.published_at, p.id) < (?, ?) ORDER BY ' + newest + ' LIMIT 1', ...postOrder),
    statement(db, 'SELECT p.title, p.slug FROM posts p WHERE ' + published +
      ' AND (p.published_at, p.id) > (?, ?) ORDER BY p.published_at, p.id LIMIT 1', ...postOrder),
    approvedCommentsStatement(db, post.id),
  ]);
  post.tags = tags.results;
  post.comment_count = comments.results.length;
  return json({
    post,
    comments: comments.results,
    related: related.results,
    previous: previous.results[0] || null,
    next: next.results[0] || null,
  });
}

async function createComment(request, db, slug = null) {
  const input = await readJson(request);
  const name = cleanText(input.name, '昵称', 60, true);
  const email = cleanEmail(input.email);
  const url = cleanUrl(input.url, '个人网站', { relative: false });
  const body = cleanText(input.body, '评论', 2500, true);
  const parent = nullableId(input.parent_id);
  let postId = null;
  if (slug !== null) {
    const post = await first(db, "SELECT id, allow_comments FROM posts WHERE slug = ? AND status = 'published'", slug);
    if (!post) throw new HttpError(404, '找不到这篇文章。');
    if (!post.allow_comments) throw new HttpError(403, '该文章已关闭评论。');
    postId = post.id;
  }
  await throttle(db, request, 'comment', 6, 10 * 60, '留言过于频繁，请稍后再试。');
  const record = await first(db, "WITH RECURSIVE ancestors(id, parent_id) AS (" +
    "SELECT id, parent_id FROM comments WHERE id = ? AND post_id IS ? AND status = 'approved' " +
    "UNION ALL SELECT d.id, d.parent_id FROM comments d JOIN ancestors a ON a.parent_id = d.id WHERE d.status = 'approved') " +
    "INSERT INTO comments(post_id, parent_id, name, email, url, body) " +
    "SELECT ?, ?, ?, ?, ?, ? WHERE (? IS NULL OR EXISTS (SELECT 1 FROM ancestors WHERE parent_id IS NULL)) " +
    "AND (? IS NULL OR EXISTS (SELECT 1 FROM posts WHERE id = ? AND status = 'published' AND allow_comments = 1)) RETURNING id",
  parent, postId, postId, parent, name, email, url, body, parent, postId, postId);
  if (!record) throw new HttpError(409, '该留言或文章已更新，请刷新后再试。');
  return json({ ok: true, id: record.id, status: 'pending', message: '留言已提交，等待审核。' }, 201);
}

async function countInteraction(db, slug, kind) {
  const column = kind === 'view' ? 'views' : 'likes';
  const count = await first(db, 'UPDATE posts SET ' + column + ' = ' + column +
    " + 1 WHERE slug = ? AND status = 'published' RETURNING " + column, slug);
  if (!count) throw new HttpError(404, '找不到这篇文章。');
  return json(count);
}

export async function publicRoute(request, db, parts, params) {
  const [resource, slug, action] = parts;
  if (request.method === 'GET' && !action) {
    if (resource === 'posts') return slug ? postDetail(db, slug) : postList(db, params);
    if (resource === 'pages' && slug) {
      const page = await first(db, "SELECT id, title, slug, body, layout, created_at, updated_at " +
        "FROM pages WHERE slug = ? AND status = 'published'", slug);
      if (!page) throw new HttpError(404, '找不到这个页面。');
      return json({ page });
    }
    if (!slug) {
      if (resource === 'site') return site(db, params.get('view'));
      if (resource === 'links') return json({ links: await all(db, links) });
      if (resource === 'archives') {
        const sql = params.get('view') === 'summary' ? 'SELECT title, slug, published_at FROM posts p WHERE ' + published : publishedPosts;
        return json({ posts: await all(db, sql + ' ORDER BY ' + newest) });
      }
      if (resource === 'feed') {
        return json({ posts: await all(db, 'SELECT ' + postColumns + ', p.body' + fromPosts +
          'WHERE ' + published + ' ORDER BY ' + newest + ' LIMIT 20') });
      }
      if (resource === 'moments') {
        return json({ moments: (await all(db, "SELECT id, body, images, created_at, updated_at " +
          "FROM moments WHERE status = 'published' ORDER BY created_at DESC, id DESC")).map(decodeMoment) });
      }
      if (resource === 'gallery') {
        return json({ gallery: await all(db, 'SELECT * FROM gallery WHERE enabled = 1 ORDER BY sort_order, id') });
      }
      if (resource === 'comments') return json({ comments: await all(db, recentCommentsSql + 'LIMIT 8') });
      if (resource === 'guestbook') return json({ comments: (await approvedCommentsStatement(db, null).all()).results });
    }
  }
  if (request.method === 'POST') {
    sameOrigin(request);
    if (resource === 'guestbook' && !slug) return createComment(request, db);
    if (resource === 'posts' && slug) {
      if (action === 'comments') return createComment(request, db, slug);
      if (action === 'like' || action === 'view') return countInteraction(db, slug, action);
    }
  }
  throw new HttpError(404, '找不到请求的接口。');
}
