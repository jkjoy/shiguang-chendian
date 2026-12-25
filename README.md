# 时光沉淀

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/jkjoy/shiguang-chendian)

一个中文个人博客。一个 Cloudflare Worker 同时提供前台页面、后台和 API，Static Assets 托管静态文件，D1 保存站点数据。

## 一键部署

1. 点击上方按钮，登录 Cloudflare 并连接 GitHub。确认新仓库和 Worker 的名称，为 `DB` 选择自己账号中的 D1 数据库或创建新库。
2. 为 `ADMIN_PASSWORD` 设置至少 12 个字符的独立密码。部署命令使用 `npm run deploy`。Wrangler 会自动构建静态文件，构建命令可留空。
3. 部署成功后访问 `/admin/`，用默认用户名 `admin` 和刚设置的密码登录。新库只初始化表结构，登录后可直接撰写第一篇文章。绑定自定义域名后，在后台「设置」填写站点地址，供 RSS 和站点地图使用。

## 首次登录后台

后台使用单个管理员账号，无需注册或在 D1 中创建用户。默认用户名为 `admin`，没有默认密码。部署时已经设置过密码可直接登录。

1. 在 Cloudflare 的 **Workers & Pages** 打开你的 Worker，进入 **设置 → 变量和机密（Variables and Secrets）**。
2. 添加 `ADMIN_PASSWORD`，类型选 **Secret**，输入至少 12 个字符的密码。要修改用户名，可额外设置 `ADMIN_USERNAME`。
3. 点击 **部署**，再打开站点的 `/admin/`。重置密码时，编辑同一个机密并重新部署即可。

请将密码设置在 Worker 运行时。只填写构建环境变量，后台会读取不到密码。请勿将密码提交到 GitHub。

## 直接连接现有 GitHub 仓库

在 Cloudflare Workers 中导入仓库，将生产分支设为 `main`，使用仓库根目录。Worker 名称默认为 `shiguang-chendian`。启用 Workers Builds 自动部署后，推送到所连接仓库的生产分支会触发更新。

**跨账号导入前请先修改副本的 `wrangler.jsonc`。** 本仓库的 `DB` 已绑定到原站的 `blog` 数据库。新站请删除 `database_id` 整行，将 `database_name` 改成一个独立的名称，例如 `shiguang-chendian-db`。已有站点请保留自己账号中正确的数据库名称和 ID。

| 部署命令 | D1 处理方式 |
| --- | --- |
| `npm run deploy`（推荐） | 按绑定 ID 或名称复用数据库，缺失时创建。发布前执行所有待应用的迁移，迁移失败时停止发布。 |
| `npx wrangler deploy`（默认） | Wrangler 自动绑定或创建 D1。首次动态请求会初始化空库并记录迁移。已有数据的站点请使用上面的命令升级。 |

使用自动建库或远程迁移时，构建令牌需要有 **D1 编辑** 和 **Workers Scripts 编辑** 权限。

如果旧版部署出现错误 `10181`，且日志中的数据库 ID 全为零，请在连接的仓库中同步最新代码，确认 `wrangler.jsonc` 的 `DB` 绑定已移除全零的 `database_id`，重新构建最新提交。已有有效的数据库 ID 可以保留，无需删除数据库。

也可以在本地执行以下命令发布到 Cloudflare。

```sh
npm ci
npx wrangler login
npm run deploy
npx wrangler secret put ADMIN_PASSWORD
```

## 本地运行

需要 Node.js 22.12 或更新版本。将 `.dev.vars.example` 复制为 `.dev.vars`，填写至少 12 个字符的 `ADMIN_PASSWORD`。用户名默认为 `admin`，可用 `ADMIN_USERNAME` 修改。

```sh
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

前台运行在 [http://127.0.0.1:8788/](http://127.0.0.1:8788/)，管理入口是 [http://127.0.0.1:8788/admin/](http://127.0.0.1:8788/admin/)。`db:seed` 可选，导入示例文章、评论、影集、动态和站点设置。图片为随附的本地 WebP，许可及作者见 [图片来源](seed/image-credits.md)。

登录后可在「设置」中配置站名、作者、首页头图、简介、文章列表布局和可选的背景音乐。「文章」支持 Markdown、预览、草稿、发布、置顶及评论开关。图片库支持上传单张大小不超过 1 MiB 的栅格图，图片保存在 D1。访客评论与留言先进入「评论」审核，批准后对外显示。空数据库也可直接从后台创建内容。

## 本地验证和升级

运行 `npm test` 可用内存中的 SQLite 执行迁移、导入示例数据，并验证公开 API 和页面渲染。测试不读取 `.dev.vars`，也不会改动本地 D1。运行 `npm run build` 可重新生成 `dist/`。

已有站点更新时，先运行 `npm run db:migrate` 应用尚未执行的本地迁移，无需再次导入示例数据。`0003_public_indexes.sql` 为文章排序、分类和评论回复增加索引，保留已有内容。运行 `npm run deploy:check` 可以在本地检查静态资源和 Worker 打包结果，不会修改远程 D1 或发布站点。

## 项目结构

- `pages/` 提供服务端渲染和同域 API 路由。`public/` 提供前台静态资源与管理界面。
- `worker/` 提供认证、内容管理、评论审核和公共查询。数据结构由 `worker/migrations/` 管理。
- `wrangler.local.jsonc` 在同一端口运行前台和 API。本地 D1 数据存放在 `.wrangler/state/`。

访客可使用分类、标签、全文搜索、归档、动态、影集、友链与留言板。订阅地址为 `/feed.xml`，站点地图为 `/sitemap.xml`。

按 `Ctrl + K` 或 `⌘ + K` 打开搜索，按 `Esc` 关闭。搜索结果会标出关键词，并在正文命中时显示附近的文字。最近 6 次搜索保存在当前浏览器，可在弹窗中清空。关闭 JavaScript 时，仍可通过 `/search` 页面搜索。手机端的文章目录可在正文前展开。

功能参考[喵喵小站](https://www.mmbkz.cn/)的公开页面和 [Sunny 开源版本](https://github.com/cuskoo/typecho_theme_sunny)，使用独立的视觉设计、品牌与示例文章。
