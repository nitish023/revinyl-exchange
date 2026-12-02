-- Part 21: the trading API. A trader's programs sign each request with an Ed25519 private
-- key; reVINYL keeps only the public half, so even a copy of this database can't sign a
-- request (unlike shared-secret HMAC keys, which the server must be able to read).
CREATE TABLE api_keys (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- What requests name the key by ("rvk_" and 20 random letters and digits). Not a secret.
  key_id       text NOT NULL UNIQUE CHECK (key_id ~ '^rvk_[a-z0-9]{20}$'),
  name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  public_key   text NOT NULL,
  -- read: GET requests only. trade: also place, cancel, buy, sell, ship, bid...
  scopes       text[] NOT NULL CHECK (scopes <@ ARRAY['read', 'trade'] AND cardinality(scopes) > 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
CREATE INDEX api_keys_user_idx ON api_keys (user_id, created_at DESC);

-- Every signed request carries a one-time nonce. One seen within the last few minutes is a
-- replay (someone resending a captured request) and is refused. Older ones are dropped:
-- the timestamp check already refuses requests that old.
CREATE TABLE api_nonces (
  api_key_id bigint NOT NULL REFERENCES api_keys (id) ON DELETE CASCADE,
  nonce      text NOT NULL,
  seen_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (api_key_id, nonce)
);
CREATE INDEX api_nonces_seen_idx ON api_nonces (seen_at);

-- The security log (Part 9) records keys being made and revoked.
ALTER TABLE security_events DROP CONSTRAINT security_events_kind_check;
ALTER TABLE security_events ADD CONSTRAINT security_events_kind_check CHECK (kind IN (
  'signed_in', 'wrong_password', 'password_changed', 'signed_out_elsewhere',
  'api_key_created', 'api_key_revoked'));
