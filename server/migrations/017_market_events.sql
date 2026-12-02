-- Part 22: the market's event log, for replaying any pressing's book at any moment.
--
-- Every change to a book is one of three events:
--   opened  an ad went up (its side, price, and grade: the copy's for FOR SALE ads, the
--           minimum for WANTED ads)
--   closed  an ad came down: filled, cancelled or expired
--   traded  a sale, at a price and grade
-- Triggers on orders and trades write them, so nothing that writes the market (the order
-- service, auction settlement, the demo seed, a script) can leave the log behind. Like the
-- ledger it's append-only: replaying it from the start must give the book as it is now, and
-- an exchange rule checks that it does (server/src/orders/exchangeRules.js, eventLog).
CREATE TABLE market_events (
  seq         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  release_id  bigint NOT NULL REFERENCES releases (id),
  at          timestamptz NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('opened', 'closed', 'traded')),
  order_id    bigint REFERENCES orders (id),
  trade_id    bigint REFERENCES trades (id),
  side        text CHECK (side IN ('bid', 'ask')),
  price_cents integer,
  grade       smallint CHECK (grade BETWEEN 1 AND 8),
  reason      text CHECK (reason IN ('filled', 'cancelled', 'expired')),
  CONSTRAINT market_events_shape CHECK (
    (kind = 'opened' AND order_id IS NOT NULL AND side IS NOT NULL AND price_cents IS NOT NULL
       AND grade IS NOT NULL AND reason IS NULL AND trade_id IS NULL) OR
    (kind = 'closed' AND order_id IS NOT NULL AND reason IS NOT NULL AND trade_id IS NULL) OR
    (kind = 'traded' AND trade_id IS NOT NULL AND price_cents IS NOT NULL AND grade IS NOT NULL
       AND order_id IS NULL))
);
CREATE INDEX market_events_release_idx ON market_events (release_id, at, seq);
CREATE INDEX market_events_order_idx ON market_events (order_id) WHERE order_id IS NOT NULL;

CREATE FUNCTION market_events_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'the market event log is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER market_events_append_only BEFORE UPDATE OR DELETE ON market_events
  FOR EACH ROW EXECUTE FUNCTION market_events_append_only();

-- An ad going up. Some ads are written already closed (an auction's settled orders, the
-- demo seed's history), so those get their closing event at once too.
CREATE FUNCTION market_events_order_opened() RETURNS trigger AS $$
BEGIN
  INSERT INTO market_events (release_id, at, kind, order_id, side, price_cents, grade)
  VALUES (NEW.release_id, NEW.created_at, 'opened', NEW.id, NEW.side, NEW.price_cents,
          CASE WHEN NEW.side = 'ask'
               THEN (SELECT grade FROM copies WHERE id = NEW.copy_id)
               ELSE NEW.min_grade END);
  IF NEW.status <> 'open' THEN
    INSERT INTO market_events (release_id, at, kind, order_id, reason)
    VALUES (NEW.release_id, NEW.closed_at, 'closed', NEW.id, NEW.status);
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER market_events_order_opened AFTER INSERT ON orders
  FOR EACH ROW EXECUTE FUNCTION market_events_order_opened();

CREATE FUNCTION market_events_order_closed() RETURNS trigger AS $$
BEGIN
  INSERT INTO market_events (release_id, at, kind, order_id, reason)
  VALUES (NEW.release_id, NEW.closed_at, 'closed', NEW.id, NEW.status);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER market_events_order_closed AFTER UPDATE OF status ON orders
  FOR EACH ROW WHEN (OLD.status = 'open' AND NEW.status <> 'open')
  EXECUTE FUNCTION market_events_order_closed();

CREATE FUNCTION market_events_traded() RETURNS trigger AS $$
BEGIN
  INSERT INTO market_events (release_id, at, kind, trade_id, price_cents, grade)
  VALUES (NEW.release_id, NEW.created_at, 'traded', NEW.id, NEW.price_cents, NEW.grade);
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER market_events_traded AFTER INSERT ON trades
  FOR EACH ROW EXECUTE FUNCTION market_events_traded();

-- The history so far, from the orders and trades already there, oldest first.
INSERT INTO market_events (release_id, at, kind, order_id, trade_id, side, price_cents, grade, reason)
SELECT release_id, at, kind, order_id, trade_id, side, price_cents, grade, reason
  FROM (
    SELECT o.release_id, o.created_at AS at, 'opened' AS kind, o.id AS order_id,
           NULL::bigint AS trade_id, o.side, o.price_cents,
           CASE WHEN o.side = 'ask' THEN c.grade ELSE o.min_grade END AS grade,
           NULL AS reason, 0 AS rank
      FROM orders o LEFT JOIN copies c ON c.id = o.copy_id
    UNION ALL
    SELECT t.release_id, t.created_at, 'traded', NULL, t.id, NULL, t.price_cents, t.grade, NULL, 1
      FROM trades t
    UNION ALL
    SELECT o.release_id, o.closed_at, 'closed', o.id, NULL, NULL, NULL, NULL, o.status, 2
      FROM orders o WHERE o.status <> 'open'
  ) history
 ORDER BY at, rank, coalesce(order_id, trade_id);
