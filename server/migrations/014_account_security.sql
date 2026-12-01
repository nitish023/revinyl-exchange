-- Part 9: account security.
--
-- Sessions get a public id (the token hash stays private), the device they signed in from
-- and when they were last used, so the Listening Room can list them and sign one out.
ALTER TABLE sessions
  ADD COLUMN id bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  ADD COLUMN user_agent text NOT NULL DEFAULT '' CHECK (length(user_agent) <= 300),
  ADD COLUMN last_seen_at timestamptz NOT NULL DEFAULT now();

-- Wrong passwords per email address, whether or not it has an account (so throttling
-- doesn't reveal which emails are signed up). After a few failures each new try must wait,
-- longer each time: this slows guessing spread over many addresses, which the per-address
-- rate limit can't see. A correct password clears the row.
CREATE TABLE login_failures (
  email           text PRIMARY KEY CHECK (email = lower(email) AND length(email) <= 254),
  failures        integer NOT NULL CHECK (failures > 0),
  last_failure_at timestamptz NOT NULL,
  locked_until    timestamptz
);

-- What happened to an account, for its owner to check: sign-ins, wrong passwords, a new
-- password, sessions signed out. Kept for 90 days.
CREATE TABLE security_events (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN (
               'signed_in', 'wrong_password', 'password_changed', 'signed_out_elsewhere')),
  user_agent text NOT NULL DEFAULT '' CHECK (length(user_agent) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX security_events_user_idx ON security_events (user_id, created_at DESC);
