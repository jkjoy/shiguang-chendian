const one = (selector, node = document) => node.querySelector(selector)
const all = (selector, node = document) => [...node.querySelectorAll(selector)]
const motion = matchMedia('(prefers-reduced-motion: reduce)')

function read(storage, key, fallback = null) {
  try {
    return JSON.parse(window[storage].getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}

function save(storage, key, value) {
  try {
    window[storage].setItem(key, JSON.stringify(value))
  } catch { /* The feature also works without persistent storage. */ }
}

const theme = one('[data-theme-toggle]')
theme?.setAttribute('aria-pressed', String(document.documentElement.dataset.theme === 'dark'))
theme?.addEventListener('click', () => {
  const selected = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
  document.documentElement.dataset.theme = selected
  theme.setAttribute('aria-pressed', String(selected === 'dark'))
  try {
    localStorage.setItem('sunny-theme', selected)
  } catch { /* The theme still applies until the next navigation. */ }
})

const menu = one('[data-menu]')
menu?.addEventListener('click', () => {
  const nav = one('#mobile-nav')
  nav.hidden = !nav.hidden
  menu.setAttribute('aria-expanded', String(!nav.hidden))
})

const search = one('#search-dialog')
const searchInput = one('input[name="q"]', search)
const historyKey = 'sunny-search-history'
const historySection = one('[data-history]', search)
function searchHistory() {
  const stored = read('localStorage', historyKey, [])
  return Array.isArray(stored) ? stored.filter(term => typeof term === 'string' && term.trim() && term.length <= 100).slice(0, 6) : []
}
function openSearch() {
  const history = searchHistory()
  const list = one('.tags', historySection)
  list.replaceChildren()
  for (const term of history) {
    const entry = document.createElement('a')
    entry.href = `/search?${new URLSearchParams({ q: term })}`
    entry.textContent = term
    list.append(entry)
  }
  historySection.hidden = !history.length
  search.showModal()
  searchInput.focus()
  searchInput.select()
}
one('[data-search]')?.addEventListener('click', (event) => {
  if (!search.showModal || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  openSearch()
})
one('[data-clear-history]', search).addEventListener('click', () => {
  save('localStorage', historyKey, [])
  one('.tags', historySection).replaceChildren()
  historySection.hidden = true
  searchInput.focus()
})
searchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.isComposing) {
    event.preventDefault()
    search.close()
  }
})
for (const form of all('.search-form')) {
  form.addEventListener('submit', (event) => {
    const input = form.elements.q
    const term = input.value.trim()
    input.value = term
    if (!term) {
      event.preventDefault()
      input.reportValidity()
      return
    }
    const previous = searchHistory().filter(value => value !== term)
    save('localStorage', historyKey, [term, ...previous].slice(0, 6))
  })
}
document.addEventListener('keydown', (event) => {
  if (event.isComposing || !search.showModal || event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey) || one('dialog[open]')) return
  event.preventDefault()
  openSearch()
})

for (const dialog of all('dialog')) {
  one('[data-close]', dialog).addEventListener('click', () => dialog.close())
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return
    const { left, right, top, bottom } = dialog.getBoundingClientRect()
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) dialog.close()
  })
}

const top = one('[data-top]')
if (top) {
  const updateTop = () => {
    const hidden = window.scrollY < 400
    if (top.hidden !== hidden) top.hidden = hidden
  }
  window.addEventListener('scroll', updateTop, { passive: true })
  window.addEventListener('pageshow', updateTop)
  updateTop()
  top.addEventListener('click', () => window.scrollTo({ top: 0, behavior: motion.matches ? 'auto' : 'smooth' }))
}

const contents = one('.toc-panel')
if (contents) {
  const sidebar = contents.parentElement
  const header = one('.article-header')
  const mobile = matchMedia('(max-width: 740px)')
  const placeContents = () => {
    contents.open = !mobile.matches
    if (mobile.matches) header.after(contents)
    else sidebar.prepend(contents)
  }
  mobile.addEventListener('change', placeContents)
  placeContents()
}

const lightbox = one('#image-dialog')
let images = []
let imageIndex = 0
function paintImage() {
  const trigger = images[imageIndex]
  const preview = one('figure img', lightbox)
  preview.src = trigger.dataset.lightbox
  preview.alt = trigger.dataset.caption || ''
  one('figcaption', lightbox).textContent = preview.alt
  for (const control of all('[data-image-step]', lightbox)) control.hidden = images.length < 2
}
function advanceImage(by) {
  imageIndex = (imageIndex + by + images.length) % images.length
  paintImage()
}
for (const image of all('[data-lightbox-group] .prose img, .prose[data-lightbox-group] img')) {
  if (image.closest('a')) continue
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'inline-image'
  button.dataset.lightbox = image.src
  button.dataset.caption = image.alt
  button.setAttribute('aria-label', image.alt || '查看图片')
  image.replaceWith(button)
  button.append(image)
}
for (const trigger of all('[data-lightbox]')) {
  trigger.addEventListener('click', () => {
    images = all('[data-lightbox]', trigger.closest('[data-lightbox-group]'))
    imageIndex = images.indexOf(trigger)
    paintImage()
    lightbox.showModal()
  })
}
for (const button of all('[data-image-step]', lightbox)) {
  button.addEventListener('click', () => advanceImage(Number(button.dataset.imageStep)))
}
lightbox.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowLeft') advanceImage(-1)
  if (event.key === 'ArrowRight') advanceImage(1)
})

async function post(endpoint, body = {}) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  const payload = await response.json()
  if (!response.ok) throw new Error(payload.error || payload.message || '请求未成功，请重试。')
  return payload
}

const article = one('[data-view]')
if (article && !read('sessionStorage', article.dataset.view)) {
  post(article.dataset.view).then(({ views }) => {
    save('sessionStorage', article.dataset.view, true)
    one('[data-view-count]', article).textContent = Number(views).toLocaleString('zh-CN')
  }).catch(() => {})
}
const like = one('[data-like]')
if (like) {
  const key = like.dataset.like
  if (read('localStorage', key)) like.setAttribute('aria-pressed', 'true')
  like.addEventListener('click', async () => {
    if (like.getAttribute('aria-pressed') === 'true') return
    like.disabled = true
    try {
      const { likes } = await post(key)
      save('localStorage', key, true)
      like.setAttribute('aria-pressed', 'true')
      one('span', like).textContent = likes
    } catch {
      like.title = '暂时无法点赞，请重试'
    } finally {
      like.disabled = false
    }
  })
}
const share = one('[data-share]')
share?.addEventListener('click', async () => {
  const url = location.href.split('#')[0]
  try {
    if (navigator.share) return await navigator.share({ title: document.title, url })
    await navigator.clipboard.writeText(url)
    one('span', share).textContent = '已复制链接'
  } catch (error) {
    if (error.name !== 'AbortError') one('span', share).textContent = '复制失败'
  }
})

const comment = one('[data-comment-form]')
if (comment) {
  const status = one('.form-message', comment)
  const target = one('.reply-target', comment)
  const parent = one('input[name="parent_id"]', comment)
  const body = one('textarea', comment)
  const resetReply = () => {
    parent.value = ''
    target.hidden = true
  }
  one('[data-clear-reply]', target).addEventListener('click', resetReply)
  for (const reply of all('[data-reply]')) {
    reply.addEventListener('click', () => {
      parent.value = reply.dataset.reply
      one('span', target).textContent = `回复 ${reply.dataset.name}`
      target.hidden = false
      comment.scrollIntoView({ block: 'start', behavior: motion.matches ? 'auto' : 'smooth' })
      body.focus({ preventScroll: true })
    })
  }
  comment.addEventListener('submit', async (event) => {
    event.preventDefault()
    const button = one('button[type="submit"]', comment)
    const values = Object.fromEntries(new FormData(comment))
    values.parent_id = values.parent_id ? Number(values.parent_id) : null
    status.hidden = true
    button.disabled = true
    try {
      await post(comment.dataset.endpoint, values)
      body.value = ''
      resetReply()
      status.textContent = '留言已提交，审核通过后会显示。'
      status.dataset.error = 'false'
    } catch (error) {
      status.textContent = error.message
      status.dataset.error = 'true'
    } finally {
      status.hidden = false
      button.disabled = false
    }
  })
}
