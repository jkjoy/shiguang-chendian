import assert from 'node:assert/strict'
import test from 'node:test'
import { createBlog } from './helpers/blog.js'

function fixture(t, options) {
  const blog = createBlog(options)
  t.after(() => blog.db.close())
  const get = async path => {
    const response = await blog.fetch(path)
    assert.equal(response.status, 200, path)
    return path.startsWith('/api/') ? response.json() : response.text()
  }
  return { ...blog, get }
}

test('public API keeps full details while HTML and XML request smaller views', async t => {
  const { get } = fixture(t)
  const site = await get('/api/site')
  assert.ok(site.latest[0].excerpt)
  assert.ok(site.featured[0].pinned)
  assert.ok(site.links.length > 0)
  assert.equal(site.stats.posts, (await get('/api/archives')).posts.length)
  assert.equal(site.stats.comments, site.comments.length)
  assert.ok((await get('/api/feed')).posts[0].body)
  const home = await get('/api/site?view=home')
  assert.ok(!('latest' in home || 'links' in home))
  assert.deepEqual(home.popular, site.popular.slice(0, 5).map(({ title, slug }) => ({ title, slug })))
  assert.deepEqual(home.comments, site.comments.slice(0, 5))
  const feed = await get('/api/site?view=feed')
  assert.deepEqual(Object.keys(feed.posts[0]).sort(), ['excerpt', 'published_at', 'slug', 'title'])
  assert.ok(!('comments' in feed))
})

test('metadata uses the configured origin, unique URLs and bounded SQL reads', async t => {
  const { db, get, queries, fetch } = fixture(t)
  db.exec(`INSERT INTO settings VALUES ('site_url', 'https://journal.test');
    INSERT INTO pages(title, slug, status) VALUES ('常见问题', 'faq', 'published'), ('草稿', 'hidden', 'draft');
    INSERT INTO posts(title, slug) VALUES ('未发布文章', 'unpublished');`)
  for (const [path, budget] of [['/robots.txt', 1], ['/feed.xml', 2], ['/sitemap.xml', 5]]) {
    queries.length = 0
    const body = await get(path)
    assert.ok(queries.length <= budget, path)
    assert.doesNotMatch(queries.join(' '), /comments|\bbody\b|\bviews\b/)
    assert.ok(body.includes('https://journal.test/'))
    assert.doesNotMatch(body, /unpublished|hidden|blog\.test/)
    assert.equal((await fetch(path, { method: 'HEAD' })).body, null)
  }
  const xml = await get('/sitemap.xml')
  assert.ok(xml.includes('/pages/faq</loc>'))
  assert.ok(xml.includes('/tags</loc>'))
  assert.ok(xml.includes('/about</loc>'))
  assert.doesNotMatch(xml, /\/pages\/about/)
  assert.ok((await get('/pages/about')).includes('rel="canonical" href="https://journal.test/about"'))
  assert.ok((await get('/rss')).includes('/posts/walk-up-the-creek</link>'))
})

test('pagination canonicalizes the actual page and drops unrelated parameters', async t => {
  const { get } = fixture(t)
  const first = await get('/?page=-1&ref=other')
  assert.ok(first.includes('rel="canonical" href="https://blog.test/"'))
  assert.ok(first.includes('class="hero has-image"'))
  const last = await get('/?page=900&ref=other')
  assert.ok(last.includes('rel="canonical" href="https://blog.test/?page=2"'))
  assert.ok(last.includes('href="/" rel="prev"'))
  assert.doesNotMatch(last, /class="hero /)
  assert.ok((await get('/posts/walk-up-the-creek')).includes('property="og:image" content="https://blog.test/images/green-creek.webp"'))
})

test('search displays literal matches in context, escapes text and preserves queries across pages', async t => {
  const { get, db } = fixture(t)
  const term = 'C++[x] & <b>'
  const body = '很长的开头'.repeat(80) + ' ' + term + ' 后续正文'
  const add = db.prepare("INSERT INTO posts(title, slug, body, status, published_at) VALUES (?, ?, ?, 'published', '2026-01-01')")
  for (let i = 0; i < 7; i++) add.run('代码笔记', 'code-' + i, body)
  const params = new URLSearchParams({ q: term })
  const result = await get(`/search?${params}`)
  assert.ok(result.includes('共 7 篇'))
  assert.ok(result.includes('<mark>C++[x] &amp; &lt;b&gt;</mark> 后续正文'))
  assert.ok(result.includes(`href="/search?${params}&amp;page=2"`))
  assert.doesNotMatch(result, /<b>|(?:很长的开头){10}|snippet=1/)
  const second = await get(`/search?${params}&page=2`)
  assert.ok(second.includes(`href="/search?${params}" rel="prev"`))
  assert.ok(second.includes('name="robots" content="noindex,follow"'))
  assert.ok((await get('/search?q=cloudflare')).includes('<mark>Cloudflare</mark>'))
  const passage = await get('/search?q=浅滩')
  assert.ok(passage.includes('过了第二道<mark>浅滩</mark>'))
  assert.doesNotMatch(passage, /## 沿溪往上/)
  assert.ok((await get('/search?q=不存在的文章')).includes('没有找到匹配的文章'))
  const api = await get(`/api/posts?${params}`)
  assert.ok(!('snippet' in api.posts[0] || 'body' in api.posts[0]))
})

test('category and tag counts include published posts in child categories', async t => {
  const { db, get } = fixture(t, { seed: false })
  db.exec(`INSERT INTO categories(name,slug,parent_id) VALUES ('主分类','main',NULL),('子分类','sub',1);
    INSERT INTO tags(name,slug) VALUES ('标签一','one'),('空标签','empty');
    INSERT INTO posts(title,slug,category_id,status,published_at) VALUES
      ('父级文章','a',1,'published','2026-01-01'),('子级文章','b',2,'published','2026-01-02'),('草稿','c',2,'draft',NULL);
    INSERT INTO post_tags VALUES (2,1),(3,1);`)
  const { categories, tags } = await get('/api/site')
  assert.deepEqual(categories.map(item => [item.count, item.post_count]), [[2, 2], [1, 1]])
  assert.equal(tags.find(tag => tag.slug === 'one').count, 1)
  assert.equal(tags.find(tag => tag.slug === 'empty').count, 0)
  assert.equal((await get('/api/posts?category=main')).total, 2)
  assert.ok((await get('/categories')).includes('<small>2 篇</small>'))
  assert.ok((await get('/tags')).includes('<small>0 篇</small>'))
  assert.ok((await get('/category/main')).includes('子级文章'))
  assert.doesNotMatch(await get('/tag/one'), /草稿/)
})

test('recent comments only show replies with fully approved ancestors on public posts', async t => {
  const { db, get } = fixture(t, { seed: false })
  db.exec(`INSERT INTO posts(title,slug,status,published_at) VALUES ('文章','post','published','2026-01-01'),('草稿','draft','draft',NULL);
    INSERT INTO comments(post_id,parent_id,name,body,status) VALUES
      (1,NULL,'甲','公开','approved'),(1,1,'乙','回复','approved'),(1,2,'丙','再回复','approved'),
      (1,NULL,'丁','未审核','pending'),(1,4,'戊','不可见','approved'),(1,5,'己','不可见','approved'),
      (2,NULL,'庚','不可见','approved'),(NULL,NULL,'辛','留言','approved');`)
  const comments = (await get('/api/comments')).comments
  assert.deepEqual(comments.map(c => c.id), [8, 3, 2, 1])
  assert.equal((await get('/api/site')).stats.comments, 4)
  assert.equal((await get('/api/posts/post')).post.comment_count, 3)
  assert.equal((await get('/api/guestbook')).comments.length, 1)
  db.exec("UPDATE comments SET status = 'rejected' WHERE id = 1")
  assert.deepEqual((await get('/api/site?view=home')).comments.map(c => c.id), [8])
  assert.equal((await get('/api/posts/post')).comments.length, 0)
  assert.doesNotMatch(await get('/'), /不可见|未审核|再回复/)
})

test('built-in layouts and custom pages use their own published content', async t => {
  const { db, get, fetch } = fixture(t)
  db.exec(`INSERT INTO pages(title,slug,layout,status) VALUES ('朋友','friends','links','published');
    INSERT INTO links(name,url,enabled) VALUES ('隐藏链接','https://hidden.test',0);`)
  for (const path of ['/links', '/pages/friends']) {
    const html = await get(path)
    assert.match(html, /BlogFinder/)
    assert.doesNotMatch(html, /隐藏链接/)
  }
  assert.match(await get('/archives'), /沿着溪水走到山里/)
  assert.match(await get('/gallery'), /山雨过后/)
  assert.match(await get('/moments'), /楼下走了一小圈/)
  assert.match(await get('/guestbook'), /远山/)
  for (const path of ['/category/missing', '/posts/missing', '/pages/missing', '/missing']) {
    assert.equal((await fetch(path)).status, 404)
  }
})

test('empty installations render with the default settings', async t => {
  const { get } = fixture(t, { seed: false })
  assert.match(await get('/'), /这里暂时没有文章/)
  assert.match(await get('/feed.xml'), /<title>时光沉淀<\/title>/)
  assert.match(await get('/sitemap.xml'), /https:\/\/blog.test\/about/)
  assert.match(await get('/archives'), /暂时没有归档文章/)
})
