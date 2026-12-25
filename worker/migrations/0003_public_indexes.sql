-- Match the feed and sidebar ordering, including ties in publication times.
CREATE INDEX posts_pinned ON posts (status, pinned DESC, published_at DESC, id DESC);
CREATE INDEX posts_popular ON posts (status, views DESC, published_at DESC, id DESC);
CREATE INDEX categories_parent ON categories (parent_id);

-- The leading column also covers lookups by parent alone.
CREATE INDEX comments_parent_status ON comments (parent_id, status);
DROP INDEX IF EXISTS comments_parent;
