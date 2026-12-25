import MarkdownIt from 'markdown-it'

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true })
const renderImage = markdown.renderer.rules.image
markdown.renderer.rules.image = (tokens, index, ...args) => {
  tokens[index].attrSet('loading', 'lazy')
  tokens[index].attrSet('decoding', 'async')
  return renderImage(tokens, index, ...args)
}
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeZone: 'Asia/Shanghai' })
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => entities[character])
export const slugPart = (value) => encodeURIComponent(value)
export const postUrl = (post) => `/posts/${slugPart(post.slug)}`
export const date = (value) => value && Number.isFinite(Date.parse(value)) ? dateFormat.format(new Date(value)) : ''

function safeUrl(value) {
  const url = String(value ?? '').trim()
  if (/^\/(?![\\/])[^\s]*$/.test(url)) return escapeHTML(url)
  try {
    const parsed = new URL(url)
    return ['https:', 'http:'].includes(parsed.protocol) ? escapeHTML(parsed.href) : ''
  } catch {
    return ''
  }
}

export const icon = (name) => `<i class="ph ph-${name}" aria-hidden="true"></i>`

function image(url, alt = '', className = '', eager = false) {
  const src = safeUrl(url)
  return src ? `<img src="${src}" alt="${escapeHTML(alt)}" class="${className}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">` : ''
}

function avatar(settings, className = '') {
  return image(settings.avatar, '', `avatar ${className}`) ||
    `<span class="avatar avatar-fallback ${className}" aria-hidden="true">${icon('sun-horizon')}</span>`
}

const navigation = [
  ['/', '首页'], ['/moments', '片刻'], ['/gallery', '影集'], ['/archives', '归档'], ['/links', '友链'], ['/about', '关于']
]

const builtinPageSlugs = new Set(['about', 'links', 'moments', 'gallery', 'archives', 'guestbook'])
export const pageUrl = (page) => builtinPageSlugs.has(page.slug) ? `/${page.slug}` : `/pages/${slugPart(page.slug)}`

function searchForm(query = '') {
  return `<form class="search-form" action="/search" method="get" role="search">
    ${icon('magnifying-glass')}
    <input type="search" name="q" aria-label="搜索文章" placeholder="输入标题、内容或关键词" value="${escapeHTML(query)}" maxlength="100" required>
    <button class="button primary" type="submit">搜索</button>
  </form>`
}

export function layout({ site, path, title, description, cover, content, origin, noindex = false, pageNumber = 1, searchQuery }) {
  const { settings = {}, categories = [], tags = [] } = site
  const name = settings.title || '时光沉淀'
  const pageTitle = title ? `${title} · ${name}` : name
  const summary = description || settings.description || '分享生活、旅行与技术的个人博客。'
  const canonical = new URL(origin)
  canonical.pathname = path
  if (searchQuery) canonical.searchParams.set('q', searchQuery)
  if (pageNumber > 1) canonical.searchParams.set('page', pageNumber)
  const footer = settings.footer || name
  const extraPages = (site.pages || []).filter((page) => !builtinPageSlugs.has(page.slug))
  const menus = navigation.map(([href, label]) => `<a href="${href}"${href === path ? ' aria-current="page"' : ''}>${label}</a>`).join('')
  const categoryLinks = categories.map((item) => `<a href="/category/${slugPart(item.slug)}">${escapeHTML(item.name)}</a>`).join('')
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="${escapeHTML(summary)}">
  ${noindex ? '<meta name="robots" content="noindex,follow">' : ''}
  <meta property="og:site_name" content="${escapeHTML(name)}">
  <meta property="og:title" content="${escapeHTML(pageTitle)}">
  <meta property="og:description" content="${escapeHTML(summary)}">
  <meta property="og:url" content="${escapeHTML(canonical.href)}">
  ${cover && safeUrl(cover) ? `<meta property="og:image" content="${escapeHTML(new URL(cover, origin).href)}">` : ''}
  <link rel="canonical" href="${escapeHTML(canonical.href)}">
  <link rel="alternate" type="application/rss+xml" title="${escapeHTML(name)}" href="/feed.xml">
  <title>${escapeHTML(pageTitle)}</title>
  <link rel="icon" href="/assets/sun.png" type="image/png">
  <script src="/assets/theme.js"></script>
  <link rel="stylesheet" href="/assets/icons/style.css">
  <link rel="stylesheet" href="/assets/blog.css">
  <script type="module" src="/assets/blog.js"></script>
</head>
<body>
  <a class="skip" href="#main">跳转到正文</a>
  <header class="site-header">
    <div class="frame header-inner">
      <a class="brand" href="/">
        <span class="brand-symbol">${icon('sun-horizon')}</span>
        <span class="brand-name">${escapeHTML(name)}<small>${escapeHTML(settings.subtitle || 'SUNNY ISLE JOURNAL')}</small></span>
      </a>
      <nav class="main-nav" aria-label="主导航">
        ${menus}
      </nav>
      <div class="header-actions">
        <a class="icon-button search-toggle" data-search href="/search" aria-label="搜索" title="搜索 (Ctrl / ⌘ + K)" aria-haspopup="dialog">${icon('magnifying-glass')}</a>
        <button type="button" class="icon-button theme-toggle" data-theme-toggle aria-label="切换配色" title="切换配色">${icon('moon')}${icon('sun')}</button>
        <button type="button" class="icon-button menu-toggle" data-menu aria-expanded="false" aria-controls="mobile-nav" aria-label="菜单">${icon('list')}</button>
      </div>
    </div>
    <nav id="mobile-nav" class="mobile-nav frame" hidden aria-label="移动导航">${menus}<a href="/guestbook">留言</a>${categoryLinks}</nav>
  </header>
  <main id="main" class="frame">${content}</main>
  <footer class="site-footer">
    <div class="frame footer-inner">
      <a class="footer-brand" href="/">${icon('sun-horizon')} ${escapeHTML(footer)}</a>
      <nav aria-label="页脚导航"><a href="/guestbook">留言板</a>${extraPages.map((page) => `<a href="/pages/${slugPart(page.slug)}">${escapeHTML(page.title)}</a>`).join('')}<a href="/feed.xml">RSS</a><a href="/admin/">管理</a></nav>
    </div>
  </footer>
  <button class="icon-button back-top" data-top aria-label="返回顶部" title="返回顶部" hidden>${icon('arrow-up')}</button>
  <dialog class="search-dialog" id="search-dialog" aria-labelledby="search-title">
    <header><h2 id="search-title">搜索手记</h2><button type="button" class="icon-button" data-close aria-label="关闭">${icon('x')}</button></header>
    ${searchForm(searchQuery)}
    <div class="search-hints" data-history hidden>
      <div class="history-heading"><h3>最近搜索</h3><button class="text-button" type="button" data-clear-history>清空记录</button></div>
      <div class="tags"></div>
    </div>
    ${tags.length ? `<div class="search-hints"><h3>浏览标签</h3>${tagLinks(tags.slice(0, 12))}</div>` : ''}
  </dialog>
  <dialog class="image-dialog" id="image-dialog">
    <button class="icon-button" type="button" data-close aria-label="关闭图片">${icon('x')}</button>
    <button class="icon-button image-prev" type="button" data-image-step="-1" aria-label="上一张">${icon('caret-left')}</button>
    <figure><img alt=""><figcaption></figcaption></figure>
    <button class="icon-button image-next" type="button" data-image-step="1" aria-label="下一张">${icon('caret-right')}</button>
  </dialog>
</body>
</html>`
}

function tagLinks(tags) {
  return `<div class="tags">${tags.map((tag) => `<a href="/tag/${slugPart(tag.slug)}"># ${escapeHTML(tag.name)}</a>`).join('')}</div>`
}

function meta(post) {
  return `<div class="post-meta">
    <time datetime="${escapeHTML(post.published_at)}">${icon('calendar-blank')} ${date(post.published_at)}</time>
    <span title="阅读量">${icon('eye')} <span data-view-count>${Number(post.views || 0).toLocaleString('zh-CN')}</span></span>
    <a href="${postUrl(post)}#comments" title="评论">${icon('chat-circle')} ${Number(post.comment_count || 0)}</a>
  </div>`
}

function highlight(value, match) {
  if (!match) return escapeHTML(value)
  return value.split(match).map((part, i) => i % 2 ? `<mark>${escapeHTML(part)}</mark>` : escapeHTML(part)).join('')
}

function searchExcerpt(post, match) {
  if (!match || match.test(post.title)) return post.excerpt
  let text = post.excerpt
  if (!match.test(text)) {
    const paragraph = post.snippet?.split(/\n\s*\n/).find(part => match.test(part))
    if (!paragraph) return post.excerpt
    // Strip Markdown markup, unless the searched text is itself part of it.
    const plain = markdown.parse(paragraph, {}).filter(token => token.type === 'inline')
      .map(token => token.children.map(child => child.type.endsWith('break') ? ' ' : child.content).join('')).join(' ')
    text = match.test(plain) ? plain : paragraph
  }
  const index = text.search(match)
  // Keep the hit near the start even when cards are clamped to two lines.
  const before = Array.from(text.slice(0, index).trimStart())
  const context = before.length > 12 ? '…' + before.slice(-12).join('') : before.join('')
  return context + text.slice(index).trimEnd()
}

function card(post, match) {
  const href = postUrl(post)
  const cover = image(post.cover, '', 'card-cover')
  const excerpt = searchExcerpt(post, match)
  return `<article class="post-card${cover ? ' has-cover' : ''}">
    ${cover ? `<a class="card-photo" href="${href}" tabindex="-1" aria-hidden="true">${cover}</a>` : ''}
    <div class="card-content">
      <div class="card-labels">
        ${post.category_slug ? `<a class="category-label" href="/category/${slugPart(post.category_slug)}">${escapeHTML(post.category_name)}</a>` : ''}
        ${post.pinned ? `<span class="pin-label">${icon('push-pin')} 置顶</span>` : ''}
      </div>
      <h2><a href="${href}">${highlight(post.title, match)}</a></h2>
      ${excerpt ? `<p>${highlight(excerpt, match)}</p>` : ''}
      ${meta(post)}
    </div>
  </article>`
}

function sideSection(title, glyph, body) {
  return `<section class="side-panel"><h2>${icon(glyph)} ${title}</h2>${body}</section>`
}

function ranked(posts) {
  return `<ol class="ranked">${posts.map((post, index) => `<li><span>${String(index + 1).padStart(2, '0')}</span><a href="${postUrl(post)}">${escapeHTML(post.title)}</a></li>`).join('')}</ol>`
}

function sidebar(site, comments = [], toc = '') {
  const { settings, stats = {}, popular = [], tags = [], categories = [] } = site
  const description = settings.description || '在日常里捡拾风景，也记下一点技术和生活。'
  const github = safeUrl(settings.social_github)
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.social_email || '') ? encodeURIComponent(settings.social_email).replace('%40', '@') : ''
  const music = safeUrl(settings.music_url)
  const counters = [['文章', stats.posts ?? 0, '/archives'], ['分类', stats.categories ?? categories.length, '/categories'], ['标签', stats.tags ?? tags.length, '/tags']]
  return `<aside class="sidebar">
    ${toc}
    <section class="profile">
      ${image(settings.hero_secondary_image, '', 'profile-cover')}
      <div class="profile-main">
        ${avatar(settings)}
        <div><h2>${escapeHTML(settings.author || '林间')}</h2><a href="/about">关于博主 ${icon('arrow-up-right')}</a></div>
        ${github || email ? `<div class="profile-social">
          ${github ? `<a href="${github}" aria-label="GitHub" title="GitHub" rel="noopener noreferrer" target="_blank">${icon('github-logo')}</a>` : ''}
          ${email ? `<a href="mailto:${email}" aria-label="联系邮箱" title="联系邮箱">${icon('envelope-simple')}</a>` : ''}
        </div>` : ''}
      </div>
      <p>${escapeHTML(description)}</p>
      <div class="profile-counts">${counters.map(([label, count, href]) => `<a href="${href}"><strong>${Number(count || 0)}</strong><span>${label}</span></a>`).join('')}</div>
    </section>
    ${music ? sideSection(escapeHTML(settings.music_title || '背景音乐'), 'music-notes', `<audio controls preload="none" src="${music}" aria-label="背景音乐"></audio>`) : ''}
    ${popular.length ? sideSection('热门手记', 'trend-up', ranked(popular.slice(0, 5))) : ''}
    ${tags.length ? sideSection('标签', 'hash', tagLinks(tags.slice(0, 16))) : ''}
    ${comments.length ? sideSection('最近留言', 'chat-teardrop-text', `<ul class="recent-comments">
      ${comments.slice(0, 5).map((comment) => `<li><a href="${comment.post_slug ? `/posts/${slugPart(comment.post_slug)}` : '/guestbook'}#comment-${Number(comment.id)}"><strong>${escapeHTML(comment.name)}</strong><span>${escapeHTML(comment.body)}</span></a></li>`).join('')}
    </ul>`) : ''}
  </aside>`
}

function categoryNav(categories, active) {
  const current = categories.find((category) => category.slug === active)
  const parent = current?.parent_id || current?.id
  const visible = categories.filter((category) => !category.parent_id || category.parent_id === parent)
  return `<nav class="category-tabs" aria-label="文章分类">
    <a href="/" ${active ? '' : 'aria-current="page"'}>全部</a>
    ${visible.map((category) => `<a href="/category/${slugPart(category.slug)}" ${active === category.slug ? 'aria-current="page"' : ''}>${escapeHTML(category.name)}</a>`).join('')}
  </nav>`
}

function pagination(path, params, listing) {
  const { page, pages } = listing
  if (pages <= 1) return ''
  const make = (number) => {
    const query = new URLSearchParams(params)
    if (number === 1) query.delete('page')
    else query.set('page', number)
    return `${path}${query.size ? `?${escapeHTML(query.toString())}` : ''}`
  }
  return `<nav class="pager" aria-label="文章分页">
    ${page > 1 ? `<a class="button" href="${make(page - 1)}" rel="prev">${icon('arrow-left')} 上一页</a>` : ''}
    <span>${page} / ${pages}</span>
    ${page < pages ? `<a class="button" href="${make(page + 1)}" rel="next">下一页 ${icon('arrow-right')}</a>` : ''}
  </nav>`
}

export function listingView(site, listing, { path, params, title, active, home, comments }) {
  const { settings, categories = [], featured = [] } = site
  const searching = path === '/search'
  const query = params.get('q') || ''
  const match = query ? new RegExp('(' + query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'iu') : null
  const primaryUrl = safeUrl(settings.hero_primary_url) || '#posts'
  const secondaryUrl = safeUrl(settings.hero_secondary_url) || '/about'
  const heroTitle = settings.hero_title || '把日子，写成手记。'
  const heroImage = image(settings.hero_image, '', 'hero-image', true)
  const homeSections = home && listing.page === 1 ? `
    <section class="hero${heroImage ? ' has-image' : ''}">
      ${heroImage}
      <div class="hero-copy">
        <h1>${escapeHTML(heroTitle)}</h1>
        <p>${escapeHTML(settings.hero_subtitle || '记下走过的路、折腾过的代码，以及那些值得留住的日常。')}</p>
        <div class="hero-actions">
          <a class="button hero-primary" href="${primaryUrl}">${escapeHTML(settings.hero_primary_label || '读我的手记')} ${icon('arrow-down-right')}</a>
          <a class="hero-secondary" href="${secondaryUrl}">${escapeHTML(settings.hero_secondary_label || '关于我')} ${icon('arrow-up-right')}</a>
        </div>
      </div>
    </section>
    ${settings.announcement ? `<div class="announcement">${icon('megaphone-simple')}<span>${escapeHTML(settings.announcement)}</span></div>` : ''}
  ` : ''
  const mode = ['grid', 'compact'].includes(settings.homepage_layout) ? ` mode-${settings.homepage_layout}` : ''
  return `${homeSections}
    <div class="body-grid" id="posts">
      <section class="feed${searching ? ' search-results' : ''}">
        ${searching ? `<div class="feed-head"><h1>搜索手记</h1><span>共 ${listing.total} 篇</span></div>
          ${searchForm(query)}` :
          `<div class="feed-head"><h${homeSections ? '2' : '1'}>${escapeHTML(title || '最近更新')}</h${homeSections ? '2' : '1'}>${home ? `<a href="/archives">全部归档 ${icon('arrow-up-right')}</a>` : ''}</div>`}
        ${home || active ? categoryNav(categories, active) : ''}
        <div class="post-list${mode}">
          ${listing.posts.length ? listing.posts.map(post => card(post, match)).join('') : query
            ? '<p class="empty">没有找到匹配的文章。试试更短的关键词，或<a href="/archives">浏览全部归档</a>。</p>'
            : '<p class="empty">这里暂时没有文章。</p>'}
        </div>
        ${pagination(path, params, listing)}
      </section>
      <div class="sidebar-wrap">${sidebar(site, comments)}${home && featured.length ? sideSection('置顶手记', 'push-pin', ranked(featured)) : ''}</div>
    </div>`
}

function renderMarkdown(body, prefix = 'heading') {
  const tokens = markdown.parse(String(body ?? ''), {})
  const headings = []
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    if (token.type !== 'heading_open') continue
    const title = tokens[index + 1]?.content ?? ''
    const id = `${prefix}-${headings.length + 1}`
    token.attrSet('id', id)
    headings.push({ id, title, level: token.tag })
  }
  return { html: markdown.renderer.render(tokens, markdown.options, {}), headings }
}

function commentsView(apiPath, comments, enabled = true) {
  const approved = Array.isArray(comments) ? comments : []
  const ids = new Set(approved.map((comment) => comment.id))
  const byParent = new Map()
  for (const comment of approved) {
    const parent = ids.has(comment.parent_id) ? comment.parent_id : null
    if (!byParent.has(parent)) byParent.set(parent, [])
    byParent.get(parent).push(comment)
  }
  const list = (parent, depth = 0) => (byParent.get(parent) || []).map((comment) => {
    const id = Number(comment.id)
    const url = safeUrl(comment.url)
    const name = escapeHTML(comment.name)
    const author = url ? `<a href="${url}" rel="ugc nofollow noopener" target="_blank">${name}</a>` : name
    return `<div class="comment${depth ? ' reply' : ''}" id="comment-${id}">
      <div class="comment-avatar">${escapeHTML(Array.from(comment.name || '?')[0])}</div>
      <div class="comment-inner">
        <div class="comment-meta"><strong>${author}</strong><time datetime="${escapeHTML(comment.created_at)}">${date(comment.created_at)}</time>
        ${enabled ? `<button type="button" class="text-button" data-reply="${id}" data-name="${name}">回复</button>` : ''}</div>
        <p>${escapeHTML(comment.body)}</p>
        ${list(comment.id, Math.min(depth + 1, 3))}
      </div>
    </div>`
  }).join('')
  return `<section class="comment-section" id="comments">
    <h2>${icon('chat-circle-text')} 评论 <span>${approved.length}</span></h2>
    ${enabled ? `<form class="comment-form" data-comment-form data-endpoint="${escapeHTML(apiPath)}">
      <input type="hidden" name="parent_id">
      <div class="reply-target" hidden><span></span><button class="text-button" type="button" data-clear-reply>取消回复</button></div>
      <label>留言<textarea name="body" rows="4" maxlength="2500" required placeholder="留下你的想法"></textarea></label>
      <div class="comment-fields">
        <label>昵称<input name="name" autocomplete="nickname" maxlength="50" required></label>
        <label>邮箱<input name="email" type="email" autocomplete="email" maxlength="254" required></label>
        <label>网站（选填）<input name="url" type="url" autocomplete="url" maxlength="500"></label>
      </div>
      <footer><span>邮箱仅供站长审核。</span><button type="submit" class="button primary">发送留言 ${icon('paper-plane-tilt')}</button></footer>
      <p class="form-message" aria-live="polite" hidden></p>
    </form>` : '<p class="muted">评论已关闭。</p>'}
    <div class="comment-list">${approved.length ? list(null) : '<p class="muted">暂时没有评论。</p>'}</div>
  </section>`
}

export function articleView(site, data, comments) {
  const { post, related = [], previous, next } = data
  const { settings } = site
  const { html, headings } = renderMarkdown(post.body)
  const tableOfContents = headings.length ? `<details class="side-panel toc-panel" open>
    <summary>${icon('list-bullets')} 文章目录 ${icon('caret-down')}</summary>
    <nav class="toc" aria-label="文章目录">${headings.map((heading) => `<a href="#${heading.id}" class="toc-${heading.level}">${escapeHTML(heading.title)}</a>`).join('')}</nav>
  </details>` : ''
  return `<div class="body-grid inner-grid">
    <div>
      <article class="article" data-view="/api/posts/${slugPart(post.slug)}/view">
        <a class="back-link" href="/">${icon('arrow-left')} 所有手记</a>
        <header class="article-header">
          ${post.category_slug ? `<a class="category-label" href="/category/${slugPart(post.category_slug)}">${escapeHTML(post.category_name)}</a>` : ''}
          <h1>${escapeHTML(post.title)}</h1>
          <div class="article-author">${avatar(settings)} <a href="/about">${escapeHTML(settings.author || '林间')}</a> ${meta(post)}</div>
        </header>
        ${image(post.cover, '', 'article-cover', true)}
        <div class="prose" data-lightbox-group>${html}</div>
        <footer class="article-actions">
          ${tagLinks(post.tags || [])}
          <div>
            <button type="button" class="button" data-like="/api/posts/${slugPart(post.slug)}/like" aria-label="点赞" aria-pressed="false">${icon('heart')} <span>${Number(post.likes || 0)}</span></button>
            <button type="button" class="button" data-share>${icon('share-network')} <span>分享</span></button>
          </div>
        </footer>
      </article>
      ${previous || next ? `<nav class="adjacent-posts" aria-label="相邻文章">
        ${previous ? `<a href="${postUrl(previous)}"><small>${icon('arrow-left')} 上一篇</small>${escapeHTML(previous.title)}</a>` : '<span></span>'}
        ${next ? `<a href="${postUrl(next)}"><small>下一篇 ${icon('arrow-right')}</small>${escapeHTML(next.title)}</a>` : ''}
      </nav>` : ''}
      ${related.length ? `<section class="related"><h2>延伸阅读</h2>${ranked(related)}</section>` : ''}
      ${commentsView(`/api/posts/${slugPart(post.slug)}/comments`, data.comments, Boolean(post.allow_comments))}
    </div>
    ${sidebar(site, comments, tableOfContents)}
  </div>`
}

export function archiveBody(posts) {
  const yearAndMonth = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'long', timeZone: 'Asia/Shanghai' })
  const years = Map.groupBy(posts, (post) => post.published_at && Number.isFinite(Date.parse(post.published_at)) ? yearAndMonth.format(new Date(post.published_at)) : '其他')
  return posts.length ? [...years].map(([year, entries]) => `<section class="archive-year">
    <h2>${escapeHTML(year)} <small>${entries.length} 篇</small></h2>
    <ul>${entries.map((post) => `<li><time datetime="${escapeHTML(post.published_at)}">${date(post.published_at)}</time><a href="${postUrl(post)}">${escapeHTML(post.title)}</a></li>`).join('')}</ul>
  </section>`).join('') : '<p class="empty">暂时没有归档文章。</p>'
}

export function galleryBody(gallery) {
  return gallery.length ? `<div class="gallery" data-lightbox-group>${gallery.map((entry) => {
    const src = safeUrl(entry.image)
    if (!src) return ''
    return `<figure><button class="gallery-image" type="button" data-lightbox="${src}" data-caption="${escapeHTML(entry.caption || entry.title)}" aria-label="查看${escapeHTML(entry.title)}">${image(entry.image, entry.title)}</button><figcaption><strong>${escapeHTML(entry.title)}</strong>${entry.caption ? `<span>${escapeHTML(entry.caption)}</span>` : ''}</figcaption></figure>`
  }).join('')}</div>` : '<p class="empty">影集正在整理。</p>'
}

export function linksBody(links) {
  return links.length ? `<div class="friend-links">${links.map((link) => {
    const url = safeUrl(link.url)
    if (!url) return ''
    return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="friend">
      ${image(link.avatar, '', 'avatar') || `<span class="avatar avatar-fallback">${icon('link-simple')}</span>`}
      <div><strong>${escapeHTML(link.name)}</strong><p>${escapeHTML(link.description)}</p></div>
      ${icon('arrow-up-right')}
    </a>`
  }).join('')}</div>` : '<p class="empty">暂无友链。</p>'
}

export function momentsBody(settings, moments) {
  return moments.length ? `<div class="moments">${moments.map((moment) => {
    const supplied = Array.isArray(moment.images) ? moment.images : []
    return `<article class="moment" data-lightbox-group>
      <header>${avatar(settings)}<div><strong>${escapeHTML(settings.author || '林间')}</strong><time datetime="${escapeHTML(moment.created_at)}">${date(moment.created_at)}</time></div></header>
      <div class="prose">${renderMarkdown(moment.body, `moment-${Number(moment.id)}`).html}</div>
      ${supplied.length ? `<div class="moment-images">${supplied.map((src) => safeUrl(src) ? `<button class="gallery-image" type="button" data-lightbox="${safeUrl(src)}" aria-label="查看照片">${image(src, '')}</button>` : '').join('')}</div>` : ''}
    </article>`
  }).join('')}</div>` : '<p class="empty">暂时没有动态。</p>'
}

export function staticPage(site, { title, body = '', supplement = '', comments, aside = true }) {
  return `<div class="${aside ? 'body-grid ' : ''}inner-grid">
    <div>
      <article class="article standalone">
        <a class="back-link" href="/">${icon('arrow-left')} 返回首页</a>
        <header class="article-header"><h1>${escapeHTML(title)}</h1></header>
        ${body ? `<div class="prose" data-lightbox-group>${renderMarkdown(body).html}</div>` : ''}
        ${supplement}
      </article>
      ${comments ? commentsView('/api/guestbook', comments) : ''}
    </div>
    ${aside ? sidebar(site) : ''}
  </div>`
}

export function taxonomyBody(items, kind) {
  return items.length ? `<div class="taxonomy-list">${items.map((item) => `<a href="/${kind}/${slugPart(item.slug)}"><span>${kind === 'tag' ? '# ' : ''}${escapeHTML(item.name)}</span><small>${Number(item.count || 0)} 篇</small></a>`).join('')}</div>` : '<p class="empty">暂无内容。</p>'
}
