-- The front page (Part 8) finds the pressing that sold most in the last week across all
-- pressings, so it reads trades by date alone (trades_release_recent_idx starts with the
-- pressing, which doesn't help there).
CREATE INDEX trades_created_at_idx ON trades (created_at);
