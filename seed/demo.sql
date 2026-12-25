INSERT OR IGNORE INTO settings (key, value) VALUES
  ('title', '时光沉淀'),
  ('subtitle', '在山海之间，慢慢记录。'),
  ('description', '林间的独立博客，记录生活、代码、旅途和影像。'),
  ('author', '林间'),
  ('avatar', '/images/author.webp'),
  ('announcement', '站点刚搬到新家，欢迎翻看旧手记，也欢迎到留言板打个招呼。'),
  ('footer', '时光沉淀 · 写于林间'),
  ('hero_title', '把日子，写成手记。'),
  ('hero_subtitle', '记下走过的路、折腾过的代码，以及那些值得留住的日常。'),
  ('hero_image', '/images/field-hero.webp'),
  ('hero_secondary_image', '/images/lakeside.webp'),
  ('hero_primary_label', '浏览文章'),
  ('hero_primary_url', '/#posts'),
  ('hero_secondary_label', '关于我'),
  ('hero_secondary_url', '/about'),
  ('page_size', '6');

INSERT OR IGNORE INTO categories (name, slug, description) VALUES
  ('生活随笔', 'life', '在寻常日子里挑几页，留给以后的自己。'),
  ('技术折腾', 'tech', '从建站、代码到手边的小工具。'),
  ('四处走走', 'travel', '近郊散步、远行计划和半日的绕路。'),
  ('影像日记', 'photos', '用照片记住天气、颜色和时间。');

INSERT OR IGNORE INTO tags (name, slug) VALUES
  ('散步', 'walking'), ('山野', 'mountains'), ('Cloudflare', 'cloudflare'),
  ('独立博客', 'indie-blog'), ('咖啡', 'coffee'), ('读书', 'reading'),
  ('摄影', 'photography'), ('海边', 'seaside'), ('日常', 'daily'), ('工具', 'tools');

WITH sample (title, slug, excerpt, body, cover, category, pinned, published_at) AS (VALUES
  ('沿着溪水走到山里', 'walk-up-the-creek', '溪水涨上来以后，沿岸几块平石只剩下尖角。走到林子深处，风把水声和叶声叠在一起。', '那天出门前没有查路线，只在包里塞了雨衣、水和一块面包。顺着村尾的石桥往上走，路渐渐窄起来。雨后的石头很滑，得一边听水声，一边找稳当的落脚点。

## 沿溪往上

过了第二道浅滩，山壁遮住阳光，溪岸上有掌心大的蕨叶。抬头看时树梢晃得很轻，灰白的天刚好露出一小片。我在这里坐了十分钟，把面包吃完，才继续向前。

![溪水从树林之间流过](/images/green-creek.webp)

回程绕到林道口，发现岔路其实接回了村边。到家时鞋袜都湿透，水声却一直留在耳朵里。', '/images/green-creek.webp', 'travel', 1, '2026-11-27T03:00:00.000Z'),
  ('把独立博客搬到 Cloudflare', 'blog-on-cloudflare', '以前要照看的服务器，现在变成一个 Worker 和一份 D1 数据库。搬家时最费心的，还是那些好几年没动过的链接。', '这次整理站点，把页面渲染和内容管理放进同一个 Worker。图片和样式交给静态资源服务，文章和评论存进 D1。

## 先整理旧链接

给每篇文章保留稳定的 slug。我先把旧地址按类别记下来，再用几篇最早的文章验证分类、标签和 RSS 的入口。这样的顺序能尽早发现链接变动。

## 本地先跑一遍

```sh
npm run db:migrate
npm run dev
```

最后试写了一条评论，从前台提交，到后台审核通过，再刷新文章。搬家至此总算可以收尾。', '/images/code-desk.webp', 'tech', 1, '2026-11-24T09:30:00.000Z'),
  ('窗边的咖啡与半个下午', 'coffee-by-the-window', '雨来得很突然，我把电脑合上，点了一杯热咖啡，在靠窗的那张桌子多坐了一会儿。', '路过巷口那家开了好几年的咖啡馆，本想进去避雨，结果一直坐到灯亮起来。玻璃上有细细的水线，外面的树被分成几块摇晃的绿色。

随身带了本读到一半的书，边读边在两三处折了页角。有了一扇临街的窗和一杯慢慢凉下来的咖啡，下午剩下的事也都可以等一等。', '/images/cafe-window.webp', 'life', 1, '2026-11-21T07:15:00.000Z'),
  ('远一点的海岸线', 'farther-along-the-coast', '在砂石滩尽头拐弯，海面由浅青转成深蓝。那段路没有路灯，我们在天黑前折返。', '下了公交以后还要走二十分钟。最初一段是沿着堤岸走，视线只够越过防浪墙，转过弯才看到整片海。

![伸向蓝色海面的礁石](/images/coastline.webp)

下次想带一壶热茶，从另一头走回来。', '/images/coastline.webp', 'travel', 0, '2026-11-18T03:00:00.000Z'),
  ('早起读十页', 'ten-pages-in-the-morning', '把书提前放在桌角。醒来后的十几分钟，先看纸页和窗户。', '今年一直想给早晨留一点不会被通知打断的时间。试过晨跑和记流水账，最后留下每天十页书。

十页也可以是五页，碰上喜欢的段落就多读几遍。有一天忙得忘了，第二天还可以从那一页开始。', '/images/morning-pages.webp', 'life', 0, '2026-11-14T00:15:00.000Z'),
  ('通往林间的小路', 'the-path-into-the-woods', '一条比想象中直得多的小路，两边的草刚被秋露浸过。', '周六的清晨，公园里几乎没有人。太阳上来以后，路面一点一点变亮。我在同一处按了三次快门，最后留下影子刚好掠过对面小树的一张。

![浅色小路穿过两侧树林](/images/forest-path.webp)', '/images/forest-path.webp', 'photos', 0, '2026-11-08T02:30:00.000Z'),
  ('雨停在叶尖上', 'raindrop-on-a-leaf', '迎着窗的半盆绿植，藏住了这一场急雨结束的时刻。', '雨停以后走到树下，几乎每片叶尖都还挂着一点水。把相机举到很近，周围的叶子就都化成了一团软绿。

![叶尖上的清亮雨滴](/images/leaf-after-rain.webp)

为了等到对焦稳下来的那一秒，手臂举得有点酸。', '/images/leaf-after-rain.webp', 'photos', 0, '2026-10-30T08:00:00.000Z'),
  ('我的桌面只剩几样东西', 'small-desk-setup', '换掉吵闹的键轴，挪走第二块屏幕，顺带把工作台从头收了一遍。', '桌上原先堆着各种测试线和借来又忘还的转接头。真正每天摸到的东西，只有键盘、记事本和一根充电线。

我在抽屉边放了两个夹子，用完的线随手扎起来。再想添新配件的时候，先腾出一个位置。', '/images/worktable.webp', 'tech', 0, '2026-10-22T11:45:00.000Z'),
  ('坐到下一站再下车', 'one-stop-more', '周五傍晚，车窗上起了雾，我看着路灯往身后走。', '从前在这一站下车，会直接穿过广场回家。今天临时多坐了一站，从河沿慢慢往回走。小店开始关门，屋檐下还挂着几盏没收的灯。

绕路花了二十分钟，刚好买到一包还热着的糖炒栗子。', '/images/rainy-window.webp', 'life', 0, '2026-10-16T10:15:00.000Z'),
  ('把春天夹进相册里', 'spring-in-the-album', '翻到春初的几张旧照片，枝头发亮，天还是凉的。', '整理相册时我把三月的照片单独放成一本。最喜欢的那张拍在日落前，是逆光里的细枝，一点粉色点在浅白的天空上。

那天在树下等朋友，等得久了，正好看见春天。', '/images/spring-branches.webp', 'photos', 0, '2026-10-08T04:00:00.000Z'),
  ('在湖边等风落下来', 'when-the-lake-calms', '空出一个清晨，沿湖散步，看远山从薄雾里慢慢露出来。', '住处开门就能走到湖边。早起时岸旁还没有渔船，芦苇只轻轻动了几下，远山和水面几乎分不开。

我给家里寄了一张明信片，背面写的是这天的天气。', '/images/lakeside.webp', 'travel', 0, '2026-09-29T01:00:00.000Z')
)
INSERT OR IGNORE INTO posts
  (title, slug, excerpt, body, cover, category_id, status, pinned, published_at, created_at, updated_at)
SELECT sample.title, sample.slug, sample.excerpt, sample.body, sample.cover, categories.id,
  'published', sample.pinned, sample.published_at, sample.published_at, sample.published_at
FROM sample JOIN categories ON categories.slug = sample.category;

WITH sample (post_slug, tag_slug) AS (VALUES
  ('walk-up-the-creek', 'walking'), ('walk-up-the-creek', 'mountains'), ('walk-up-the-creek', 'photography'),
  ('blog-on-cloudflare', 'cloudflare'), ('blog-on-cloudflare', 'indie-blog'), ('blog-on-cloudflare', 'tools'),
  ('coffee-by-the-window', 'coffee'), ('coffee-by-the-window', 'daily'),
  ('farther-along-the-coast', 'walking'), ('farther-along-the-coast', 'seaside'),
  ('ten-pages-in-the-morning', 'reading'), ('ten-pages-in-the-morning', 'daily'),
  ('the-path-into-the-woods', 'photography'), ('the-path-into-the-woods', 'walking'),
  ('raindrop-on-a-leaf', 'photography'), ('small-desk-setup', 'tools'),
  ('one-stop-more', 'daily'), ('spring-in-the-album', 'photography'),
  ('when-the-lake-calms', 'mountains'), ('when-the-lake-calms', 'walking')
)
INSERT OR IGNORE INTO post_tags (post_id, tag_id)
SELECT posts.id, tags.id FROM sample
JOIN posts ON posts.slug = sample.post_slug
JOIN tags ON tags.slug = sample.tag_slug;

INSERT OR IGNORE INTO pages (title, slug, body, layout, status) VALUES
  ('关于时光沉淀', 'about', '你好，我是林间。喜欢四处走走，常在一张乱桌子前折腾代码。这里收着自己的生活笔记，也给那些来不及立刻写下来的事留个位置。

## 关于这个站点

四个栏目分别写日常、技术、旅行和摄影。随时会忘带相机，所以文章里有时只有文字。

如果你也写独立博客，欢迎去留言板留下地址。或许哪天我会顺着你的链接，读到一篇有趣的东西。', 'article', 'published'),
  ('留言板', 'guestbook', '路过的话，可以在这里留句话。也欢迎附上你的博客地址，我会顺着链接去看看。', 'guestbook', 'published');

WITH sample (name, url, description, sort_order) AS (VALUES
  ('BlogFinder', 'https://bf.zzxworld.com/', '收录中文独立博客，读一读邻居们的更新。', 10),
  ('中文博客列表', 'https://github.com/timqian/chinese-independent-blogs', '由社区维护的中文独立博客索引。', 20),
  ('The Type', 'https://www.thetype.com/', '关注文字设计、字体与排印。', 30),
  ('Internet Archive', 'https://archive.org/', '收藏公开网页、书籍和声音的数字档案馆。', 40)
)
INSERT INTO links (name, url, description, sort_order)
SELECT name, url, description, sort_order FROM sample
WHERE NOT EXISTS (SELECT 1 FROM links WHERE links.url = sample.url);

WITH sample (title, caption, image, sort_order) AS (VALUES
  ('山雨过后', '溪谷里的新绿', '/images/green-creek.webp', 10),
  ('风从湖面来', '靠岸的芦苇与远山', '/images/lakeside.webp', 20),
  ('露水', '叶尖停住的一滴雨', '/images/leaf-after-rain.webp', 30),
  ('浅蓝海岸', '礁石边的潮线', '/images/coastline.webp', 40),
  ('初春', '枝头刚透出一点粉色', '/images/spring-branches.webp', 50),
  ('林道的晨光', '散步时经过的林间路', '/images/forest-path.webp', 60),
  ('冬日的浪', '晴天里偏冷的海水', '/images/sea-in-winter.webp', 70)
)
INSERT INTO gallery (title, caption, image, sort_order)
SELECT title, caption, image, sort_order FROM sample
WHERE NOT EXISTS (SELECT 1 FROM gallery WHERE gallery.image = sample.image);

WITH sample (body, images, created_at) AS (VALUES
  ('把相机带去楼下走了一小圈。树还很绿，天已经像冬天。', '["/images/forest-path.webp"]', '2026-11-26T10:05:00.000Z'),
  ('今天记住了一个很简单的做法：电脑关掉前把明天要看的那页留在桌上。', '[]', '2026-11-22T12:30:00.000Z'),
  ('十点半的咖啡店刚开门。窗边没人，安安静静地写了两段。', '["/images/cafe-window.webp"]', '2026-11-19T02:45:00.000Z'),
  ('窗外下了第一场冷雨。豆子快喝完了，该去常去的那家店补一点。', '[]', '2026-11-12T08:40:00.000Z')
)
INSERT INTO moments (body, images, status, created_at, updated_at)
SELECT body, images, 'published', created_at, created_at FROM sample
WHERE NOT EXISTS (SELECT 1 FROM moments WHERE moments.created_at = sample.created_at);

WITH sample (post_slug, name, body, created_at) AS (VALUES
  ('walk-up-the-creek', '小满', '看完也想找个地方沿着水走一走。照片上的绿很舒服。', '2026-11-27T05:15:00.000Z'),
  ('blog-on-cloudflare', '北岸', '也在整理自己的博客。保留旧链接这件事，每次都比预想中费时。', '2026-11-25T08:55:00.000Z'),
  ('coffee-by-the-window', '阿晗', '雨天坐在窗边看书，光是读这几句就觉得安静了。', '2026-11-22T03:20:00.000Z'),
  (NULL, '远山', '从独立博客列表逛过来的，打个招呼。喜欢你收在影集里的那张海岸。', '2026-11-21T09:20:00.000Z')
)
INSERT INTO comments (post_id, name, body, status, created_at)
SELECT posts.id, sample.name, sample.body, 'approved', sample.created_at
FROM sample LEFT JOIN posts ON posts.slug = sample.post_slug
WHERE (sample.post_slug IS NULL OR posts.id IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM comments WHERE comments.post_id IS posts.id AND comments.created_at = sample.created_at
  );
