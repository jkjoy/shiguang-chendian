# 时光沉淀

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/jkjoy/shiguang-chendian)

一个中文个人博客。一个 Cloudflare Worker 同时提供前台页面、后台和 API，Static Assets 托管静态文件，D1 保存站点数据。

## 一键部署

1. 点击上方按钮，登录 Cloudflare 并连接 GitHub。确认新仓库、Worker 和 D1 数据库的名称。
2. 为 `ADMIN_PASSWORD` 设置至少 12 个字符的独立密码。确认构建命令为 `npm run build`，部署命令为 `npm run deploy`，点击部署。
3. 部署成功后，在站点地址后加上 `/admin/`，用默认用户名 `admin` 和刚设置的密码登录。新库只初始化表结构，登录后可直接撰写第一篇文章。绑定自定义域名后，在后台「设置」填写站点地址，供 RSS 和站点地图使用。

如果部署时没有设置密码，在 Worker 的「设置 → 变量和机密」中添加类型为 Secret 的 `ADMIN_PASSWORD` 并发布。可用 `ADMIN_USERNAME` 自定义用户名。请勿将密码写入仓库。

## 直接连接现有 GitHub 仓库

在 Cloudflare Workers 中导入仓库，将生产分支设为 `main`，使用仓库根目录和上述构建、部署命令。Worker 名称与 `wrangler.jsonc` 保持一致，默认为 `shiguang-chendian`。按上文配置 Worker 运行时密钥。启用 Workers Builds 自动部署后，推送到所连接仓库的生产分支会触发更新。

部署脚本优先使用绑定 `DB` 中的实际数据库 ID。使用仓库中的占位 ID 时，脚本查找并复用同名 D1 数据库，找不到时再创建。默认库名为 `shiguang-chendian-db`，同一账号部署多个独立站点时请分别设置库名。构建使用的令牌需要有管理 D1 和发布 Worker 的权限。每次发布前自动执行待应用的迁移，迁移失败时停止发布。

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
