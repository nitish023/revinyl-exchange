-- Part 20: price alerts and the notices they send.
--
-- A price alert watches one pressing for one thing, once:
--   for_sale  a copy of grade >= min_grade is listed at or under price_cents (a buyer's alert)
--   wanted    someone wants a copy of grade <= min_grade (the grade of the copy I'd sell) for
--             price_cents or more (a seller's alert)
-- The first ad that matches triggers it: it records that ad and sends one notice.
CREATE TABLE price_alerts (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id            bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  release_id         bigint NOT NULL REFERENCES releases (id),
  kind               text NOT NULL CHECK (kind IN ('for_sale', 'wanted')),
  price_cents        integer NOT NULL CHECK (price_cents BETWEEN 100 AND 1000000),
  min_grade          smallint NOT NULL CHECK (min_grade BETWEEN 1 AND 8),
  status             text NOT NULL DEFAULT 'active'
                       CHECK (status IN ('active', 'triggered', 'cancelled')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  closed_at          timestamptz,
  triggered_order_id bigint REFERENCES orders (id),
  CONSTRAINT price_alerts_closed CHECK ((status = 'active') = (closed_at IS NULL)),
  CONSTRAINT price_alerts_triggered CHECK ((status = 'triggered') = (triggered_order_id IS NOT NULL))
);
-- Every market change checks the pressing's active alerts.
CREATE INDEX price_alerts_active_idx ON price_alerts (release_id) WHERE status = 'active';
CREATE INDEX price_alerts_user_idx ON price_alerts (user_id, created_at DESC);

-- What reVINYL has told a trader, newest first, until they've read it.
CREATE TABLE notices (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('price_alert')),
  alert_id    bigint NOT NULL REFERENCES price_alerts (id) ON DELETE CASCADE,
  release_id  bigint NOT NULL REFERENCES releases (id),
  order_id    bigint NOT NULL REFERENCES orders (id),
  price_cents integer NOT NULL,
  grade       smallint NOT NULL CHECK (grade BETWEEN 1 AND 8),
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz
);
CREATE INDEX notices_user_idx ON notices (user_id, id DESC);
CREATE UNIQUE INDEX notices_one_per_alert ON notices (alert_id);
