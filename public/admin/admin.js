const $ = (selector, scope = document) => scope.querySelector(selector);
const boot = $('#boot');
const auth = $('#auth');
const shell = $('#shell');
const content = $('#content');
const filePicker = $('#media-upload');
const markdown = window.markdownit?.({ html: false, linkify: true, breaks: false });
const state = { authenticated: false, route: '', renderId: 0, dirty: false, toastTimer: null };
const imageFields = new Set(['cover', 'avatar', 'image', 'images', 'hero_image', 'hero_secondary_image']);
const uploadMax = 1024 ** 2;

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const number = value => Number(value || 0).toLocaleString('zh-CN');
const date = value => value && Number.isFinite(Date.parse(value))
  ? new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' }).format(new Date(value))
  : '—';
const dateInput = value => {
  const time = new Date(value || NaN);
  if (!Number.isFinite(time.getTime())) return '';
  return new Date(time.getTime() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const statusNames = {
  draft: '草稿', published: '已发布', pending: '待审核', approved: '已通过',
  rejected: '已拒绝', enabled: '已启用', disabled: '已停用',
};
const publication = [['draft', '草稿'], ['published', '已发布']];
const moderation = [['pending', '待审核'], ['approved', '已通过'], ['rejected', '已拒绝']];
const visibility = [['enabled', '已启用'], ['disabled', '已停用']];
const pageLayouts = [
  ['article', '正文'], ['archives', '归档'], ['links', '友情链接'], ['moments', '随笔'],
  ['gallery', '相册'], ['guestbook', '留言板'],
];
const collections = {
  posts: { label: '文章', singular: '文章', heading: '文章管理', status: publication },
  categories: { label: '分类', singular: '分类', heading: '分类管理' },
  tags: { label: '标签', singular: '标签', heading: '标签管理' },
  pages: { label: '独立页面', singular: '页面', heading: '独立页面', status: publication },
  links: { label: '友情链接', singular: '友链', heading: '友情链接', status: visibility },
  moments: { label: '随笔', singular: '随笔', heading: '随笔管理', status: publication },
  gallery: { label: '相册', singular: '照片', heading: '相册管理', status: visibility },
  comments: { label: '评论', singular: '评论', heading: '评论审核', status: moderation },
};

const settingGroups = [
  ['站点信息', [
    ['title', '站点名称', 'text', { required: true }], ['subtitle', '站点副标题'],
    ['description', '站点简介', 'textarea'], ['author', '作者名称'], ['avatar', '作者头像地址'],
    ['site_url', '站点正式地址', 'text', { placeholder: 'https://example.com' }],
  ]],
  ['显示与联系', [
    ['announcement', '公告', 'textarea'], ['footer', '页脚文字', 'textarea'],
    ['homepage_layout', '首页列表布局', 'select', { options: [['feed', '图文列表'], ['grid', '网格卡片'], ['compact', '紧凑列表']] }],
    ['page_size', '每页文章数', 'number', { min: 4, max: 24 }],
    ['social_github', 'GitHub 地址'], ['social_email', '联系邮箱', 'email'],
    ['music_title', '音乐标题'], ['music_url', '音频文件地址'],
  ]],
  ['首页横幅', [
    ['hero_title', '横幅标题'], ['hero_subtitle', '横幅副标题'],
    ['hero_image', '主横幅图片地址'], ['hero_secondary_image', '副横幅图片地址'],
    ['hero_primary_label', '主按钮文字'], ['hero_primary_url', '主按钮地址'],
    ['hero_secondary_label', '副按钮文字'], ['hero_secondary_url', '副按钮地址'],
  ]],
];

async function api(path, { method = 'GET', body, file } = {}) {
  const headers = { Accept: 'application/json' };
  if (file) {
    headers['Content-Type'] = file.type || 'application/octet-stream';
    headers['X-Media-Name'] = encodeURIComponent(file.name);
  } else if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`/api/admin/${path}`, {
    method, headers, credentials: 'same-origin', cache: 'no-store',
    body: file || (body === undefined ? undefined : JSON.stringify(body)),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && state.authenticated && path !== 'login') {
      showLogin('会话已过期，请重新登录。');
    }
    throw new Error(data.error || `请求失败（${response.status}）`);
  }
  return data;
}

function notice(message, error = false) {
  const toast = $('#toast');
  clearTimeout(state.toastTimer);
  toast.textContent = message;
  toast.classList.toggle('error', error);
  toast.hidden = false;
  state.toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 6300 : 2800);
}

function formError(element, message = '') {
  element.textContent = message;
  element.hidden = !message;
  if (message) element.scrollIntoView({ block: 'nearest' });
}

function setNavigation(open) {
  $('#sidebar').classList.toggle('open', open);
  $('#menu-toggle').setAttribute('aria-expanded', String(open));
}

function showLogin(message, setup = false) {
  state.authenticated = false;
  state.renderId += 1;
  state.dirty = false;
  state.route = '';
  boot.hidden = true;
  shell.hidden = true;
  content.replaceChildren();
  auth.hidden = false;
  document.title = setup ? '创建管理员 · 时光沉淀' : '登录后台 · 时光沉淀';
  $('#auth-title').textContent = setup ? '创建管理员' : '登录后台';
  $('#setup-help').hidden = !setup;
  const form = $('#login-form');
  form.reset();
  for (const input of [form.elements.code, form.elements.confirm]) {
    input.disabled = !setup;
    input.closest('label').hidden = !setup;
  }
  form.elements.password.autocomplete = setup ? 'new-password' : 'current-password';
  form.elements.password.minLength = setup ? 12 : 0;
  form.elements.password.placeholder = setup ? '至少 12 个字符' : '';
  form.elements.username.value = setup ? 'admin' : '';
  $('button', form).textContent = setup ? '创建并登录' : '登录';
  formError($('#auth-error'), message);
  (setup ? form.elements.code : form.elements.username).focus();
}

$('#copy-query').addEventListener('click', async () => {
  const code = $('#copy-query code');
  try {
    await navigator.clipboard.writeText(code.textContent);
    notice('已复制查询语句');
  } catch {
    window.getSelection().selectAllChildren(code);
    notice('请手动复制选中的查询语句');
  }
});

function showShell(username) {
  state.authenticated = true;
  boot.hidden = true;
  auth.hidden = true;
  shell.hidden = false;
  const name = username || '管理员';
  state.username = name;
  $('#account').innerHTML = `<span class="avatar" aria-hidden="true">${escapeHtml(name[0].toUpperCase())}</span><span>${escapeHtml(name)}</span>`;
  renderRoute();
}

$('#login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button');
  const data = new FormData(form);
  button.disabled = true;
  formError($('#auth-error'));
  try {
    const username = data.get('username').trim();
    const password = data.get('password');
    const setup = data.has('code');
    if (setup && password !== data.get('confirm')) throw new Error('两次输入的密码不一致。');
    const session = await api(setup ? 'setup' : 'login', {
      method: 'POST', body: { username, password, code: data.get('code') || undefined },
    });
    form.reset();
    showShell(session.username || username);
  } catch (error) {
    formError($('#auth-error'), error.message);
  } finally {
    button.disabled = false;
  }
});

$('#logout').addEventListener('click', async event => {
  if (state.dirty && !confirm('当前表单有未保存的修改。确定退出？')) return;
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await api('logout', { method: 'POST', body: {} });
    history.replaceState(null, '', location.pathname);
    showLogin();
  } catch (error) {
    notice(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$('#menu-toggle').addEventListener('click', () => setNavigation(!$('#sidebar').classList.contains('open')));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('#sidebar').classList.contains('open')) {
    setNavigation(false);
    $('#menu-toggle').focus();
  }
});
window.addEventListener('beforeunload', event => {
  if (state.dirty) {
    event.preventDefault();
    event.returnValue = '';
  }
});
window.addEventListener('hashchange', () => {
  if (state.dirty && !confirm('当前表单有未保存的修改。确定离开？')) {
    history.replaceState(null, '', `#${state.route}`);
    return;
  }
  state.dirty = false;
  renderRoute();
});

const pageHeading = (title, actions = '') => `<div class="page-heading"><h1>${escapeHtml(title)}</h1>${actions ? `<div class="actions">${actions}</div>` : ''}</div>`;
const linkButton = (href, label, style = '') => `<a class="button ${style}" href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
const statusBadge = value => Object.hasOwn(statusNames, value) ? `<span class="status ${value}">${statusNames[value]}</span>` : '';
const empty = message => `<p class="empty">${escapeHtml(message)}</p>`;
const panelHeading = (label, action = '') => `<div class="panel-heading"><h2>${escapeHtml(label)}</h2>${action}</div>`;
const uploadButton = (target = '', label = '上传图片') => `<button type="button" class="button upload-button" data-upload="${target}"><i class="ph ph-upload-simple" aria-hidden="true"></i>${label}</button>`;

async function renderRoute() {
  if (!state.authenticated) return;
  const route = location.hash.slice(1) || 'dashboard';
  const [rawSection, id, extra] = route.split('/');
  const utilitySections = { dashboard: '概览', media: '媒体库', settings: '站点设置', account: '账号安全' };
  const section = Object.hasOwn(collections, rawSection) || Object.hasOwn(utilitySections, rawSection) ? rawSection : 'dashboard';
  const sectionLabel = collections[section]?.label || utilitySections[section];
  const itemId = id === 'new' || /^[1-9]\d*$/.test(id || '') ? id : null;
  const listFilter = new URLSearchParams(id && id.startsWith('?') ? id.slice(1) : '');
  const renderId = ++state.renderId;
  state.route = route;
  setNavigation(false);
  for (const link of document.querySelectorAll('[data-section]')) {
    if (link.dataset.section === section) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('#breadcrumbs').innerHTML = `<span>管理后台 / </span><strong>${escapeHtml(sectionLabel)}</strong>`;
  document.title = `${sectionLabel} · 时光沉淀博客管理`;
  content.innerHTML = `${pageHeading(sectionLabel)}<div class="panel" role="status">正在读取…</div>`;
  content.setAttribute('aria-busy', 'true');
  window.scrollTo(0, 0);
  try {
    let render;
    if (section === 'dashboard') render = await dashboard();
    else if (section === 'media') render = await mediaLibrary();
    else if (section === 'settings') render = await settings();
    else if (section === 'account') render = renderAccount;
    else if (itemId && !extra && !(section === 'comments' && itemId === 'new')) render = await editor(section, itemId);
    else render = await collection(section, listFilter.get('status'));
    if (renderId === state.renderId) {
      render();
      content.focus({ preventScroll: true });
    }
  } catch (error) {
    if (renderId !== state.renderId) return;
    content.innerHTML = `${pageHeading(sectionLabel)}<p class="form-error" role="alert">${escapeHtml(error.message)}</p><button type="button" class="button" id="retry">重新加载</button>`;
    $('#retry').addEventListener('click', renderRoute);
  } finally {
    if (renderId === state.renderId) content.removeAttribute('aria-busy');
  }
}

async function dashboard() {
  const { stats = {}, recentPosts = [], recentComments = [] } = await api('dashboard');
  const tiles = [
    ['#posts', '文章', stats.posts, `${number(stats.published)} 篇已发布 · ${number(stats.drafts)} 篇草稿`, 'article'],
    ['#posts', '文章阅读', stats.views, '总阅读次数', 'eye'],
    ['#comments/?status=pending', '待审核评论', stats.pending, `${number(stats.comments)} 条评论`, 'chats'],
    ['#moments', '随笔', stats.moments, '随笔总数', 'clock'],
  ];
  const tileHTML = tiles.map(([href, label, value, note, icon]) => `<a class="stat" href="${href}"><span><span class="stat-label">${label}</span><strong class="stat-value">${number(value)}</strong><span class="stat-note">${note}</span></span><span class="stat-icon" aria-hidden="true"><i class="ph ph-${icon}"></i></span></a>`).join('');
  const recent = (items, name, render) => items.length ? `<ul class="recent-list">${items.map(item => `<li>${render(item)}</li>`).join('')}</ul>` : empty(`暂无${name}`);
  const posts = recent(recentPosts, '文章', item => `<a href="#posts/${Number(item.id)}"><span><strong>${escapeHtml(item.title)}</strong><small>${date(item.updated_at || item.created_at)}</small></span>${statusBadge(item.status)}</a>`);
  const comments = recent(recentComments, '评论', item => `<a href="#comments/${Number(item.id)}"><span><strong>${escapeHtml(item.name)} · ${escapeHtml(item.body)}</strong><small>${escapeHtml(item.post_title || '留言板')}</small></span>${statusBadge(item.status)}</a>`);
  return () => {
    content.innerHTML = `${pageHeading('概览', linkButton('#posts/new', '＋ 写文章', 'primary'))}
      <section class="stats" aria-label="站点数据">${tileHTML}</section>
      <div class="dashboard-grid">
        <section class="panel">${panelHeading('最近编辑的文章', linkButton('#posts', '全部文章', 'ghost'))}${posts}</section>
        <section class="panel">${panelHeading('最新评论', linkButton('#comments', '查看评论', 'ghost'))}${comments}</section>
      </div>`;
  };
}

function itemTitle(item, section) {
  if (section === 'comments') return item.name;
  if (section === 'moments') return item.body?.split('\n').find(line => line.trim())?.slice(0, 85) || '随笔';
  return item.title || item.name;
}

function itemStatus(item) {
  return item.status || (item.enabled == null ? '' : Number(item.enabled) ? 'enabled' : 'disabled');
}

function itemContext(item, section) {
  if (section === 'comments') return item.body;
  if (section === 'links') return item.url;
  if (section === 'gallery') return item.caption;
  if (section === 'categories') return item.parent_name ? `${item.parent_name} / ${item.slug}` : item.slug;
  return item.slug || item.description;
}

function tableRows(items, section) {
  const showStatus = Boolean(collections[section].status);
  const order = ['links', 'gallery'].includes(section);
  const time = ['posts', 'pages', 'comments', 'moments'].includes(section);
  const rows = items.map(item => {
    const title = escapeHtml(itemTitle(item, section));
    const context = itemContext(item, section);
    const href = `#${section}/${Number(item.id)}`;
    const postInfo = section === 'posts' ? `<td>${number(item.views)}</td>` : '';
    const commentInfo = section === 'comments' ? `<td>${escapeHtml(item.post_title || '留言板')}</td>` : '';
    const rowActions = `${linkButton(href, section === 'comments' ? '审核' : '编辑', 'ghost')}${section === 'comments' ? '' : `<button type="button" class="button ghost danger" data-delete="${Number(item.id)}">删除</button>`}`;
    return `<tr>
      <td class="name-cell"><a class="row-title" href="${href}">${title}</a>${Number(item.pinned) ? '<span class="pin">置顶</span>' : ''}${context ? `<span class="row-subtitle">${escapeHtml(context)}</span>` : ''}</td>
      ${showStatus ? `<td>${statusBadge(itemStatus(item))}</td>` : ''}${postInfo}${commentInfo}
      ${order ? `<td>${number(item.sort_order)}</td>` : ''}
      ${time ? `<td class="table-date">${date(item.updated_at || item.created_at)}</td>` : ''}
      <td><div class="row-actions">${rowActions}</div></td>
    </tr>`;
  }).join('');
  const colCount = 2 + Number(showStatus) + Number(order || time) + Number(['posts', 'comments'].includes(section));
  return rows || `<tr><td colspan="${colCount}">${empty('暂无符合条件的内容')}</td></tr>`;
}

async function collection(section, initialStatus) {
  const { items = [] } = await api(section);
  const { heading, singular, status } = collections[section];
  const options = status?.map(([value, label]) => `<option value="${value}">${label}</option>`).join('') || '';
  const columns = [
    section === 'comments' ? '评论者' : '名称', status && '状态', section === 'posts' && '阅读',
    section === 'comments' && '来源', ['links', 'gallery'].includes(section) && '排序',
    ['posts', 'pages', 'comments', 'moments'].includes(section) && '日期', '操作',
  ].filter(Boolean).map(label => `<th scope="col">${label}</th>`).join('');
  return () => {
    content.innerHTML = `${pageHeading(heading, section === 'comments' ? '' : linkButton(`#${section}/new`, `＋ 新建${singular}`, 'primary'))}
      <section class="table-panel" aria-label="${heading}">
        <div class="list-header"><label class="sr-only" for="list-search">搜索${singular}</label><input id="list-search" type="search" placeholder="搜索${singular}">
          ${status ? `<label class="sr-only" for="list-status">筛选状态</label><select id="list-status" aria-label="筛选状态"><option value="">所有状态</option>${options}</select>` : ''}
          <span id="count" class="count" aria-live="polite"></span>
        </div>
        <div class="table-overflow"><table><thead><tr>${columns}</tr></thead><tbody id="list-body"></tbody></table></div>
      </section>`;
    const search = $('#list-search');
    const filter = $('#list-status');
    if (filter && status.some(([value]) => value === initialStatus)) filter.value = initialStatus;
    const redraw = () => {
      const query = search.value.toLowerCase().trim();
      const filtered = items.filter(item => (!filter?.value || filter.value === itemStatus(item)) &&
        (!query || [itemTitle(item, section), itemContext(item, section), item.post_title].some(value => String(value ?? '').toLowerCase().includes(query))));
      $('#list-body').innerHTML = tableRows(filtered, section);
      $('#count').textContent = `${filtered.length} / ${items.length} 项`;
    };
    search.addEventListener('input', redraw);
    filter?.addEventListener('change', redraw);
    $('#list-body').addEventListener('click', async event => {
      const button = event.target.closest('[data-delete]');
      if (!button) return;
      const item = items.find(item => String(item.id) === button.dataset.delete);
      if (item && await deleteItem(section, item, button)) {
        items.splice(items.indexOf(item), 1);
        if (document.contains(search)) redraw();
      }
    });
    redraw();
  };
}

async function deleteItem(section, item, button) {
  const label = collections[section].singular;
  if (!confirm(`确定删除${label}「${itemTitle(item, section) || '未命名'}」？`)) return false;
  button.disabled = true;
  try {
    await api(`${section}/${Number(item.id)}`, { method: 'DELETE', body: {} });
    notice(`${label}已删除`);
    return true;
  } catch (error) {
    notice(error.message, true);
    return false;
  } finally {
    button.disabled = false;
  }
}

function field([name, label, type = 'text', options = {}], data) {
  const value = data[name] ?? options.default ?? '';
  const title = `<span>${escapeHtml(label)}${options.required ? '<em> *</em>' : ''}</span>`;
  const description = options.hint ? `<small>${escapeHtml(options.hint)}</small>` : '';
  const attrs = [options.required && 'required', options.placeholder && `placeholder="${escapeHtml(options.placeholder)}"`,
    options.min != null && `min="${options.min}"`, options.max != null && `max="${options.max}"`,
  ].filter(Boolean).join(' ');
  if (type === 'checkbox') {
    return `<label class="field checkbox"><input type="checkbox" name="${name}" ${Number(value) ? 'checked' : ''}>${title}</label>`;
  }
  if (type === 'select') {
    const choices = options.options.map(([key, text]) => `<option value="${escapeHtml(key)}" ${String(value) === String(key) ? 'selected' : ''}>${escapeHtml(text)}</option>`).join('');
    return `<label class="field">${title}<select name="${name}" ${attrs}>${choices}</select>${description}</label>`;
  }
  const id = `field-${name}`;
  let control;
  if (type === 'textarea') {
    const text = Array.isArray(value) ? value.join('\n') : value;
    control = `<textarea name="${name}" id="${id}" rows="${options.rows || 3}" ${attrs}>${escapeHtml(text)}</textarea>`;
  } else {
    control = `<input type="${type}" name="${name}" id="${id}" value="${escapeHtml(type === 'datetime-local' ? dateInput(value) : value)}" ${attrs} ${options.spellcheck === false ? 'spellcheck="false"' : ''}>`;
  }
  if (imageFields.has(name)) {
    return `<div class="field"><label for="${id}">${title}</label><div class="upload-field">${control}${uploadButton(name, '上传')}</div>${description}</div>`;
  }
  return `<label class="field">${title}${control}${description}</label>`;
}

function fields(specs, item) {
  return `<div class="fields">${specs.map(spec => field(spec, item)).join('')}</div>`;
}

const panel = (title, inner, style = '') => `<section class="panel ${style}">${panelHeading(title)}${inner}</section>`;
const required = { required: true };
const slugField = ['slug', '网址别名', 'text', {
  placeholder: 'hello-sunny', spellcheck: false, hint: '留空时根据标题或名称生成。',
}];
const publishField = ['status', '发布状态', 'select', { options: publication, default: 'draft' }];
const enabledField = ['enabled', '前台显示', 'checkbox', { default: 1 }];
const sortField = ['sort_order', '排序', 'number', { default: 0, hint: '数字越小越靠前' }];

function markdownEditor(label, value = '') {
  return `<section class="panel markdown-panel">${panelHeading(label)}
    <div class="editor-toolbar" aria-label="Markdown 工具">
      <button type="button" class="button ghost" data-insert="heading" title="二级标题" aria-label="二级标题">H2</button>
      <button type="button" class="button ghost" data-insert="bold" title="粗体" aria-label="粗体"><strong>B</strong></button>
      <button type="button" class="button ghost" data-insert="link" title="链接" aria-label="链接">↗</button>
      <button type="button" class="button ghost" data-insert="quote" title="引用" aria-label="引用">❝</button>
      <button type="button" class="button ghost" data-insert="code" title="代码块" aria-label="代码块">&lt;/&gt;</button>
      ${uploadButton('body')}
      <button type="button" class="button preview-toggle" aria-pressed="false" aria-controls="markdown-preview">预览</button>
    </div>
    <div class="markdown-grid"><label class="sr-only" for="markdown-body">${escapeHtml(label)}（Markdown）</label><textarea id="markdown-body" name="body" spellcheck="false" placeholder="支持 Markdown 格式">${escapeHtml(value)}</textarea><div class="markdown-preview" id="markdown-preview" aria-label="正文预览" hidden></div></div>
  </section>`;
}

function wireMarkdown(form) {
  const textarea = $('#markdown-body', form);
  if (!textarea) return;
  const preview = $('#markdown-preview', form);
  const toggle = $('.preview-toggle', form);
  const insertions = {
    heading: ['## ', '', '标题'], bold: ['**', '**', '粗体文字'],
    link: ['[', '](https://example.com)', '链接文字'], quote: ['> ', '', '引用文字'],
    code: ['```\n', '\n```', '代码'],
  };
  let previewFrame = 0;
  const renderPreview = () => {
    if (preview.hidden) return;
    cancelAnimationFrame(previewFrame);
    previewFrame = requestAnimationFrame(() => {
      preview.innerHTML = textarea.value ? (markdown?.render(textarea.value) || `<pre>${escapeHtml(textarea.value)}</pre>`) : empty('输入正文后即可预览');
    });
  };
  toggle.addEventListener('click', () => {
    preview.hidden = !preview.hidden;
    toggle.setAttribute('aria-pressed', String(!preview.hidden));
    textarea.parentElement.classList.toggle('split', !preview.hidden);
    renderPreview();
  });
  textarea.addEventListener('input', renderPreview);
  for (const button of form.querySelectorAll('[data-insert]')) {
    button.addEventListener('click', () => {
      const [prefix, suffix, placeholder] = insertions[button.dataset.insert];
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selection = textarea.value.slice(start, end) || placeholder;
      const lineBreak = ['heading', 'quote', 'code'].includes(button.dataset.insert) && start && textarea.value[start - 1] !== '\n' ? '\n' : '';
      const selectionStart = start + lineBreak.length + prefix.length;
      textarea.setRangeText(`${lineBreak}${prefix}${selection}${suffix}`, start, end, 'end');
      textarea.focus();
      textarea.setSelectionRange(selectionStart, selectionStart + selection.length);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
}

const imagePreview = name => `<img alt="图片预览" class="cover-preview" data-image-preview="${name}" hidden>`;

function wireImages(form) {
  for (const preview of form.querySelectorAll('[data-image-preview]')) {
    const input = form.elements.namedItem(preview.dataset.imagePreview);
    const update = () => {
      const source = input.value.trim();
      preview.hidden = true;
      if (/^(https?:\/\/[^\s]+|\/(?!\/)[^\s]+)$/i.test(source)) preview.src = source;
      else preview.removeAttribute('src');
    };
    preview.addEventListener('load', () => { preview.hidden = false; });
    preview.addEventListener('error', () => { preview.hidden = true; });
    input.addEventListener('change', update);
    update();
  }
}

function postFields(item, categories, tags) {
  const choices = [['', '未分类'], ...categories.map(category => [category.id, category.name])];
  const main = panel('基本信息', fields([
    ['title', '文章标题', 'text', required], slugField, ['excerpt', '摘要', 'textarea'],
  ], item));
  const selectedTags = (item.tag_ids || []).map(String);
  const tagChecks = tags.length ? `<fieldset class="checks field"><legend>标签</legend>${tags.map(tag => `<label><input type="checkbox" name="tag_ids" value="${Number(tag.id)}" ${selectedTags.includes(String(tag.id)) ? 'checked' : ''}>${escapeHtml(tag.name)}</label>`).join('')}</fieldset>` : `<p class="stat-note">暂无标签，可在${linkButton('#tags', '标签管理', 'ghost')}中添加。</p>`;
  const side = panel('发布', fields([
    publishField, ['published_at', '发布日期', 'datetime-local', { hint: '首次发布时留空会使用当前时间。' }],
    ['pinned', '置顶文章', 'checkbox'], ['allow_comments', '允许评论', 'checkbox', { default: 1 }],
  ], item)) + panel('分类与封面', `<div class="fields">${field(['category_id', '分类', 'select', { options: choices }], item)}${tagChecks}${field(['cover', '封面图片地址'], item)}${imagePreview('cover')}</div>`);
  return `<div class="editor-grid"><div class="editor-main">${main}${markdownEditor('文章正文', item.body)}</div><div class="editor-side">${side}</div></div>`;
}

function pageFields(section, item, categories) {
  if (section === 'posts') return postFields(item, categories.primary, categories.tags);
  if (section === 'pages' || section === 'moments') {
    const isPage = section === 'pages';
    const info = isPage ? fields([
      ['title', '页面标题', 'text', required], slugField,
      ['layout', '页面模板', 'select', { options: pageLayouts, default: 'article' }], publishField,
    ], item) : fields([
      publishField, ['images', '图片地址', 'textarea', { hint: '每行一张图片，支持站内路径与完整网址。' }],
    ], item);
    return `<div class="editor-grid"><div class="editor-main">${markdownEditor(isPage ? '页面正文' : '随笔正文', item.body)}</div><div class="editor-side">${panel(isPage ? '页面信息' : '发布', info)}</div></div>`;
  }
  if (section === 'comments') {
    const meta = `<div class="comment-meta"><span>${escapeHtml(item.name)}${item.email ? ` · ${escapeHtml(item.email)}` : ''}</span><span>${escapeHtml(item.post_title || '留言板')} · ${date(item.created_at)}</span>${item.url ? `<span>${escapeHtml(item.url)}</span>` : ''}</div>`;
    return `<div class="editor-grid">${panel('评论内容', `${meta}<p class="comment-body">${escapeHtml(item.body)}</p>`)}${panel('审核结果', fields([['status', '状态', 'select', { options: moderation }]], item))}</div>`;
  }
  const common = [['name', '名称', 'text', required], slugField, ['description', '描述', 'textarea']];
  const group = {
    categories: [...common, ['parent_id', '上级分类', 'select', {
      options: [['', '顶级分类'], ...categories.primary.filter(option => !option.parent_id && option.id !== item.id).map(option => [option.id, option.name])],
    }]],
    tags: common,
    links: [common[0], ['url', '站点地址', 'text', { required: true, placeholder: 'https://example.com' }], ['avatar', '站点图标地址'], common[2], sortField, enabledField],
    gallery: [['title', '照片标题', 'text', required], ['caption', '说明', 'textarea'], ['image', '图片地址', 'text', required], sortField, enabledField],
  };
  const visual = { links: 'avatar', gallery: 'image' }[section];
  const preview = visual ? panel('图片预览', imagePreview(visual)) : '';
  return `<div class="editor-grid">${panel(`${collections[section].singular}信息`, fields(group[section], item))}${preview}</div>`;
}

function collectForm(section, form) {
  const data = new FormData(form);
  const values = {};
  for (const [key, value] of data) {
    if (key !== 'tag_ids') values[key] = key === 'body' ? value : value.trim();
  }
  for (const checkbox of form.querySelectorAll('input[type="checkbox"]:not([name="tag_ids"])')) {
    values[checkbox.name] = checkbox.checked ? 1 : 0;
  }
  if (section === 'posts') {
    values.category_id = values.category_id ? Number(values.category_id) : null;
    values.tag_ids = data.getAll('tag_ids').map(Number);
    const publishedAt = form.elements.namedItem('published_at');
    if (values.published_at === publishedAt.defaultValue) delete values.published_at;
    else values.published_at = values.published_at ? new Date(values.published_at).toISOString() : '';
  }
  if (section === 'categories') values.parent_id = values.parent_id ? Number(values.parent_id) : null;
  if (section === 'moments') values.images = values.images.split(/\r?\n/).map(part => part.trim()).filter(Boolean);
  if (section === 'links' || section === 'gallery') values.sort_order = Number(values.sort_order);
  return values;
}

function publicHref(section, item) {
  if (item.status !== 'published') return '';
  if (section === 'posts') return `/posts/${encodeURIComponent(item.slug)}`;
  if (section === 'pages') {
    const slug = encodeURIComponent(item.slug);
    const builtins = ['about', 'links', 'moments', 'gallery', 'archives', 'guestbook'];
    return `${builtins.includes(slug) ? '' : '/pages'}/${slug}`;
  }
  return '';
}

function wireForm(section, form, path, method, saved) {
  form.addEventListener('input', () => { state.dirty = true; });
  form.addEventListener('change', () => { state.dirty = true; });
  form.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    const button = $('#save-form');
    if (!button.disabled) form.requestSubmit(button);
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.dataset.uploading) return;
    const renderId = state.renderId;
    const button = event.submitter || $('#save-form');
    const errorBox = $('.form-error', form);
    button.disabled = true;
    formError(errorBox);
    form.inert = true;
    try {
      const values = collectForm(section, form);
      const result = await api(path, { method, body: section === 'settings' ? { settings: values } : values });
      if (renderId === state.renderId) {
        state.dirty = false;
        saved(result);
      }
    } catch (error) {
      if (renderId === state.renderId) formError(errorBox, error.message);
    } finally {
      form.inert = false;
      button.disabled = false;
    }
  });
}

const formStart = '<form id="editor-form" class="editor-form"><p class="form-error" role="alert" hidden></p>';
const saveButton = label => `<button class="button primary" id="save-form" type="submit" form="editor-form">${label}</button>`;

async function editor(section, id) {
  const creating = id === 'new';
  const categoriesNeeded = section === 'posts' || section === 'categories';
  const [detail, categoryData, tagData] = await Promise.all([
    creating ? Promise.resolve({ item: {} }) : api(`${section}/${id}`),
    categoriesNeeded ? api('categories') : Promise.resolve({ items: [] }),
    section === 'posts' ? api('tags') : Promise.resolve({ items: [] }),
  ]);
  const item = detail.item;
  const { singular } = collections[section];
  const title = section === 'comments' ? '评论审核' : `${creating ? '新建' : '编辑'}${singular}`;
  const href = publicHref(section, item);
  const view = href ? `<a class="button" href="${escapeHtml(href)}" target="_blank" rel="noopener">查看 ↗</a>` : '';
  const remove = !creating ? '<button type="button" class="button danger" id="editor-delete">删除</button>' : '';
  const actions = `${linkButton(`#${section}`, '返回列表', 'ghost')}${view}${remove}${saveButton(section === 'comments' ? '保存审核' : '保存')}`;
  const editorFields = pageFields(section, item, { primary: categoryData.items, tags: tagData.items });
  return () => {
    content.innerHTML = `${pageHeading(title, actions)}${formStart}${editorFields}</form>`;
    const form = $('#editor-form');
    wireMarkdown(form);
    wireImages(form);
    wireForm(section, form, creating ? section : `${section}/${id}`, creating ? 'POST' : 'PUT', result => {
      notice(`${singular}已保存`);
      if (creating) location.hash = `${section}/${result.item.id}`;
      else renderRoute();
    });
    $('#editor-delete')?.addEventListener('click', async event => {
      const current = state.renderId;
      if (await deleteItem(section, item, event.currentTarget) && current === state.renderId) {
        state.dirty = false;
        location.hash = section;
      }
    });
  };
}

function renderAccount() {
  content.innerHTML = `${pageHeading('账号安全')}
    <form id="account-form" class="panel account-panel fields">
      <p>账号保存在 D1 中，重新部署后仍然有效。保存后所有设备都需要重新登录。</p>
      <label class="field"><span>用户名</span><input name="username" value="${escapeHtml(state.username)}" maxlength="64" autocomplete="username" required spellcheck="false"></label>
      <label class="field"><span>当前密码</span><input name="currentPassword" type="password" autocomplete="current-password" required></label>
      <label class="field"><span>新密码</span><input name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="4096" placeholder="至少 12 个字符，留空则保留当前密码"></label>
      <label class="field"><span>确认新密码</span><input name="confirm" type="password" autocomplete="new-password"></label>
      <p class="form-error" role="alert" hidden></p>
      <button class="button primary" type="submit">保存并重新登录</button>
    </form>`;
  const form = $('#account-form');
  form.addEventListener('input', () => { state.dirty = true; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const values = new FormData(form);
    const button = $('button', form);
    const errorBox = $('.form-error', form);
    const newPassword = values.get('newPassword');
    if (newPassword !== values.get('confirm')) return formError(errorBox, '两次输入的新密码不一致。');
    button.disabled = true;
    formError(errorBox);
    try {
      const username = values.get('username').trim();
      await api('account', { method: 'PUT', body: { username, currentPassword: values.get('currentPassword'), newPassword } });
      history.replaceState(null, '', location.pathname);
      showLogin();
      $('#login-form').elements.username.value = username;
      $('#login-form').elements.password.focus();
      notice('账号已保存，请重新登录。');
    } catch (error) {
      if (form.isConnected) formError(errorBox, error.message);
    } finally {
      button.disabled = false;
    }
  });
}

async function settings() {
  const { settings: values = {} } = await api('settings');
  const groups = settingGroups.map(([title, group], index) => panel(title, fields(group, values), index === 2 ? 'wide' : '')).join('');
  return () => {
    content.innerHTML = `${pageHeading('站点设置', saveButton('保存设置'))}${formStart}<div class="settings-grid">${groups}</div></form>`;
    wireForm('settings', $('#editor-form'), 'settings', 'PUT', () => notice('站点设置已保存'));
  };
}

const mediaUrl = value => /^\/api\/media\/[a-f0-9]{64}$/.test(value) ? value : '';

function useUploadedImage(control, target, item) {
  const url = mediaUrl(item.url);
  if (!url) throw new Error('图片地址无效。');
  if (target === 'body') {
    const start = control.selectionStart;
    const end = control.selectionEnd;
    const rawLabel = control.value.slice(start, end) || item.name.replace(/\.[^.]+$/, '');
    const label = rawLabel.replace(/[\r\n]+/g, ' ').replace(/[\\[\]]/g, '\\$&');
    control.setRangeText(`![${label}](${url})`, start, end, 'end');
  } else if (target === 'images') {
    control.value = [control.value.trim(), url].filter(Boolean).join('\n');
  } else {
    control.value = url;
  }
  control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(new Event('change', { bubbles: true }));
  control.focus();
}

content.addEventListener('click', event => {
  const button = event.target.closest('[data-upload]');
  if (!button) return;
  const form = button.closest('form');
  if (form?.dataset.uploading || $('#save-form')?.disabled) return;
  const target = button.dataset.upload;
  const control = form?.elements.namedItem(target);
  filePicker.value = '';
  filePicker.onchange = async () => {
    const file = filePicker.files[0];
    if (!file || !button.isConnected) return;
    if (file.size > uploadMax) {
      notice('图片大小不能超过 1 MiB。', true);
      return;
    }
    const renderId = state.renderId;
    const save = form && $('#save-form');
    const label = button.innerHTML;
    button.textContent = '上传中…';
    button.disabled = true;
    if (form) {
      form.dataset.uploading = 'true';
      save.disabled = true;
    }
    try {
      const { item } = await api('media', { method: 'POST', file });
      if (renderId !== state.renderId) return;
      if (control) useUploadedImage(control, target, item);
      else renderRoute();
      notice('图片已上传');
    } catch (error) {
      if (renderId === state.renderId) notice(error.message, true);
    } finally {
      button.innerHTML = label;
      button.disabled = false;
      if (form) {
        delete form.dataset.uploading;
        save.disabled = false;
      }
    }
  };
  filePicker.click();
});

async function mediaLibrary() {
  const { items = [] } = await api('media');
  const cards = items.map(item => {
    const url = mediaUrl(item.url);
    if (!url) return '';
    const name = escapeHtml(item.name);
    return `<article class="panel media-card" data-media-id="${escapeHtml(item.id)}">
      <a class="media-image" href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="${name}" loading="lazy"></a>
      <div class="media-details"><strong title="${name}">${name}</strong><small>${number(Math.ceil(item.size / 1024))} KiB · ${date(item.created_at)}</small></div>
      <input class="media-url" type="text" value="${url}" aria-label="${name}的图片地址" readonly>
      <div class="actions media-actions"><button type="button" class="button" data-copy>复制地址</button><button type="button" class="button ghost danger" data-remove>删除</button></div>
    </article>`;
  }).join('');
  return () => {
    content.innerHTML = `${pageHeading('媒体库', uploadButton())}<p class="media-help">每张图片最大 1 MiB，支持 JPEG、PNG、GIF、WebP 和 AVIF。</p>
      ${cards ? `<div class="media-library" id="media-library">${cards}</div>` : `<section class="panel">${empty('暂无图片')}</section>`}`;
    $('#media-library')?.addEventListener('click', async event => {
      const button = event.target.closest('[data-copy], [data-remove]');
      if (!button) return;
      const card = button.closest('[data-media-id]');
      if (button.hasAttribute('data-copy')) {
        const input = $('.media-url', card);
        try {
          await navigator.clipboard.writeText(input.value);
          notice('图片地址已复制');
        } catch {
          input.focus();
          input.select();
        }
        return;
      }
      const label = $('.media-details strong', card).textContent;
      if (!confirm(`确定删除图片「${label}」？`)) return;
      const renderId = state.renderId;
      button.disabled = true;
      try {
        await api(`media/${card.dataset.mediaId}`, { method: 'DELETE' });
        if (renderId === state.renderId) {
          renderRoute();
          notice('图片已删除');
        }
      } catch (error) {
        if (renderId === state.renderId) notice(error.message, true);
      } finally {
        button.disabled = false;
      }
    });
  };
}

async function start() {
  try {
    const session = await api('session');
    if (session.authenticated) showShell(session.username);
    else showLogin('', session.needsSetup);
  } catch (error) {
    showLogin(error.message);
  }
}

start();
