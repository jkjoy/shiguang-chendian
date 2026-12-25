-- Only rename the original defaults. Keep customized settings and page titles.
UPDATE settings SET value = '时光沉淀'
WHERE key = 'title' AND value = '晴屿手记';

UPDATE settings SET value = '时光沉淀 · 写于林间'
WHERE key = 'footer' AND value = '晴屿手记 · 写于林间';

UPDATE pages SET title = '关于时光沉淀', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE slug = 'about' AND title = '关于晴屿手记';
