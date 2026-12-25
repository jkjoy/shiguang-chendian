import api from '../worker/index.js'
import {
  archiveBody, articleView, escapeHTML, galleryBody, icon, layout, linksBody, listingView,
  momentsBody, pageUrl, postUrl, slugPart, staticPage, taxonomyBody
} from './view.js'

const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-cache',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: http: data:; media-src 'self' https:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
}

const builtins = {
  '/about': { name: '关于', slug: 'about', layout: 'article' },
  '/links': { name: '友链', slug: 'links', layout: 'links' },
  '/moments': { name: '片刻', slug: 'moments', layout: 'moments' },
  '/gallery': { name: '影集', slug: 'gallery', layout: 'gallery' },
  '/archives': { name: '归档', slug: 'archives', layout: 'archives' },
  '/guestbook': { name: '留言板', slug: 'guestbook', layout: 'guestbook' }
}

const emptySite = { settings: {}, categories: [], tags: [] }

class BackendError extends Error {}

function originFor(site, url) {
  try {
    const configured = new URL(site.settings.site_url)
    if (['https:', 'http:'].includes(configured.protocol)) return configured.origin
  } catch { /* Use the requesting host when site_url is empty. */ }
  return url.origin
}

function writeXML(body) {
  return new Response(`<?xml version="1.0" encoding="utf-8"?>\n${body}`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' }
  })
}

function feed(site, origin, posts) {
  const { settings } = site
  const items = posts.slice(0, 20).map((post) => {
    const permalink = new URL(postUrl(post), origin).href
    return `<item><title>${escapeHTML(post.title)}</title><link>${escapeHTML(permalink)}</link><guid>${escapeHTML(permalink)}</guid><pubDate>${new Date(post.published_at).toUTCString()}</pubDate><description>${escapeHTML(post.excerpt)}</description></item>`
  }).join('\n')
  return writeXML(`<rss version="2.0"><channel><title>${escapeHTML(settings.title || '时光沉淀')}</title><link>${escapeHTML(origin)}</link><description>${escapeHTML(settings.description)}</description><language>zh-CN</language>\n${items}\n</channel></rss>`)
}

function sitemap(site, origin, posts) {
  const paths = new Set([
    '/', '/categories', '/tags', ...Object.keys(builtins),
    ...posts.map(postUrl),
    ...(site.pages || []).map(pageUrl),
    ...site.categories.map((item) => `/category/${slugPart(item.slug)}`),
    ...site.tags.map((item) => `/tag/${slugPart(item.slug)}`)
  ])
  return writeXML(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...paths].map((path) => `<url><loc>${escapeHTML(new URL(path, origin).href)}</loc></url>`).join('')}</urlset>`)
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, '') || '/'
    const method = request.method
    const get = method === 'GET' || method === 'HEAD'

    if (url.pathname.startsWith('/admin/') || /^\/(?:assets|images)\//.test(url.pathname)) {
      return env.ASSETS.fetch(request)
    }
    if (path === '/admin' && get) return Response.redirect(new URL('/admin/', url), 308)
    if (path === '/api' || path.startsWith('/api/')) return api.fetch(request, env)
    if (!get) return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } })

    let site = emptySite
    const load = async (endpoint, required = true) => {
      const response = await api.fetch(new Request(new URL(endpoint, url)), env)
      if (response.status === 404 && !required) return null
      if (!response.ok) throw new BackendError(`${endpoint}: ${response.status}`)
      return response.json()
    }
    const loadSite = async (view) => { site = await load(`/api/site?view=${view}`) }
    const page = (data, status = 200) => new Response(method === 'HEAD' ? null : layout({
      path, site, origin: originFor(site, url), ...data
    }), { headers, status })
    const notFound = () => page({
      title: '页面不存在',
      noindex: true,
      content: staticPage(site, { title: '页面不存在', body: '这个地址暂时没有内容。', aside: false })
    }, 404)

    try {
      if (path === '/robots.txt') {
        await loadSite('robots')
        const body = `User-agent: *\nDisallow: /admin/\nDisallow: /api/\nSitemap: ${originFor(site, url)}/sitemap.xml\n`
        return new Response(method === 'HEAD' ? null : body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
      }
      if (['/rss', '/rss.xml', '/feed', '/feed.xml', '/sitemap.xml'].includes(path)) {
        const isMap = path === '/sitemap.xml'
        await loadSite(isMap ? 'sitemap' : 'feed')
        const response = (isMap ? sitemap : feed)(site, originFor(site, url), site.posts)
        return method === 'HEAD' ? new Response(null, { headers: response.headers }) : response
      }

      const postPath = path.match(/^\/posts\/([^/]+)$/)
      if (postPath) {
        const [data] = await Promise.all([load(`/api/posts/${postPath[1]}`, false), loadSite('blog')])
        if (!data) return notFound()
        return page({ title: data.post.title, description: data.post.excerpt, cover: data.post.cover, content: articleView(site, data, site.comments) })
      }

      const filter = path.match(/^\/(category|tag)\/([^/]+)$/)
      if (path === '/' || path === '/search' || filter) {
        const params = new URLSearchParams()
        const number = Number(url.searchParams.get('page'))
        if (Number.isSafeInteger(number) && number > 1) params.set('page', String(number))
        if (path === '/search') params.set('q', (url.searchParams.get('q') || '').trim().slice(0, 100))
        const slug = filter ? decodeURIComponent(filter[2]) : ''
        const requestParams = new URLSearchParams(params)
        if (filter) requestParams.set(filter[1], slug)
        if (params.get('q')) requestParams.set('snippet', '1')
        const [listing] = await Promise.all([
          load(`/api/posts?${requestParams}`), loadSite(path === '/' ? 'home' : 'blog')
        ])
        const taxonomy = filter ? site[filter[1] === 'category' ? 'categories' : 'tags'].find((item) => item.slug === slug) : null
        if (filter && !taxonomy) return notFound()
        const title = taxonomy ? taxonomy.name : (path === '/search' ? `搜索${params.get('q') ? ` · ${params.get('q')}` : ''}` : '')
        return page({
          title,
          pageNumber: listing.page,
          searchQuery: params.get('q'),
          description: taxonomy?.description,
          noindex: path === '/search',
          content: listingView(site, listing, { path, params, title, active: filter?.[1] === 'category' ? slug : '', home: path === '/', comments: site.comments })
        })
      }

      if (path === '/tags' || path === '/categories') {
        const isTag = path === '/tags'
        await loadSite(isTag ? 'tags' : 'categories')
        const title = isTag ? '标签' : '分类'
        return page({ title, content: staticPage(site, { title, supplement: taxonomyBody(isTag ? site.tags : site.categories, isTag ? 'tag' : 'category') }) })
      }

      const builtin = builtins[path]
      const custom = path.match(/^\/pages\/([^/]+)$/)
      if (builtin || custom) {
        const [data] = await Promise.all([load(`/api/pages/${builtin?.slug || custom[1]}`, false), loadSite('page')])
        if (!data && !builtin) return notFound()
        const title = data?.page.title || builtin.name
        const body = data?.page.body || (path === '/about' ? site.settings.description : '')
        const mode = data?.page.layout || builtin?.layout || 'article'
        let supplement
        let comments
        if (mode === 'links') supplement = linksBody((await load('/api/links')).links)
        if (mode === 'moments') supplement = momentsBody(site.settings, (await load('/api/moments')).moments)
        if (mode === 'gallery') supplement = galleryBody((await load('/api/gallery')).gallery)
        if (mode === 'archives') supplement = archiveBody((await load('/api/archives?view=summary')).posts)
        if (mode === 'guestbook') comments = (await load('/api/guestbook')).comments
        return page({ path: data ? pageUrl(data.page) : path, title, content: staticPage(site, { title, body, supplement, comments, aside: mode !== 'gallery' }) })
      }
      await loadSite('page')
      return notFound()
    } catch (error) {
      if (error instanceof URIError) return notFound()
      console.error('SSR:', error)
      return page({
        title: '暂时无法访问',
        noindex: true,
        content: `<section class="message-page"><h1>暂时无法访问</h1><p>博客服务暂时不可用，请稍后刷新。</p><a class="button" href="/">${icon('house')} 返回首页</a></section>`
      }, 503)
    }
  }
}
