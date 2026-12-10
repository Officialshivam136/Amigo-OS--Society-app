-- Row-level security + restricted runtime role.
--
-- Runtime model: the API connects as `amigo_app` (no BYPASSRLS, not the table owner). Each request runs inside
-- a transaction that sets, transaction-locally:
--    app.society_id  -> the society the caller is acting in (derived server-side from membership, never from the client)
--    app.user_id     -> the authenticated user
--    app.system      -> 'on' only for trusted server code (login, background jobs); never reachable from request input
-- Policies below use those settings. A query with no context sees nothing.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'amigo_app') THEN
    CREATE ROLE amigo_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;

CREATE SCHEMA IF NOT EXISTS app;

CREATE FUNCTION app.society_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.society_id', true), '')::uuid $$;

CREATE FUNCTION app.user_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

CREATE FUNCTION app.is_system() RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT coalesce(current_setting('app.system', true), '') = 'on' $$;

GRANT USAGE ON SCHEMA public TO amigo_app;
GRANT USAGE ON SCHEMA app TO amigo_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO amigo_app;

-- Explicit grants only (no default privileges): a new table is invisible to the app until a migration grants it
-- AND enables RLS. The isolation test suite fails if a society-scoped table lacks RLS.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  users, societies, buildings, flats, memberships, invitations,
  complaint_categories, complaints, complaint_comments, attachments,
  notifications, device_tokens, otp_challenges, refresh_tokens, idempotency_keys
TO amigo_app;

-- Append-only evidence trails: the app can add rows but never alter or delete them.
GRANT SELECT, INSERT ON audit_logs, complaint_status_history TO amigo_app;

--  Tenant-scoped tables: society_id must match the request context
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'buildings', 'flats', 'invitations', 'complaint_categories', 'complaints',
    'complaint_comments', 'complaint_status_history', 'attachments', 'notifications'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (society_id = app.society_id() OR app.is_system())
         WITH CHECK (society_id = app.society_id() OR app.is_system())', t);
  END LOOP;
END
$$;

--  Memberships: a society sees its own; a user sees their own across societies
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY membership_access ON memberships
  USING (society_id = app.society_id() OR user_id = app.user_id() OR app.is_system())
  WITH CHECK (society_id = app.society_id() OR app.is_system());

--  Societies: visible if acting in it, or the user is a member of it
ALTER TABLE societies ENABLE ROW LEVEL SECURITY;
CREATE POLICY society_read ON societies FOR SELECT
  USING (
    id = app.society_id() OR app.is_system()
    OR EXISTS (SELECT 1 FROM memberships m WHERE m.society_id = societies.id AND m.user_id = app.user_id())
  );
CREATE POLICY society_write ON societies FOR UPDATE
  USING (id = app.society_id() OR app.is_system())
  WITH CHECK (id = app.society_id() OR app.is_system());
CREATE POLICY society_insert ON societies FOR INSERT WITH CHECK (app.is_system());
CREATE POLICY society_delete ON societies FOR DELETE USING (app.is_system());

--  Users: yourself, or people who belong to the society you are acting in
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_read ON users FOR SELECT
  USING (
    id = app.user_id() OR app.is_system()
    OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id AND m.society_id = app.society_id())
  );
CREATE POLICY user_write ON users FOR UPDATE
  USING (id = app.user_id() OR app.is_system())
  WITH CHECK (id = app.user_id() OR app.is_system());
CREATE POLICY user_insert ON users FOR INSERT WITH CHECK (app.is_system());
CREATE POLICY user_delete ON users FOR DELETE USING (app.is_system());

--  Audit log: society-scoped, append-only (no UPDATE/DELETE grant)
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_read ON audit_logs FOR SELECT
  USING (society_id = app.society_id() OR app.is_system());
CREATE POLICY audit_insert ON audit_logs FOR INSERT
  WITH CHECK (society_id IS NOT DISTINCT FROM app.society_id() OR app.is_system());

--  Per-user tables
ALTER TABLE device_tokens ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_device_tokens ON device_tokens
  USING (user_id = app.user_id() OR app.is_system())
  WITH CHECK (user_id = app.user_id() OR app.is_system());

ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_idempotency_keys ON idempotency_keys
  USING (user_id = app.user_id() OR app.is_system())
  WITH CHECK (user_id = app.user_id() OR app.is_system());

--  Auth tables: trusted server code only
ALTER TABLE otp_challenges ENABLE ROW LEVEL SECURITY;
CREATE POLICY system_only ON otp_challenges USING (app.is_system()) WITH CHECK (app.is_system());

ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
CREATE POLICY system_only ON refresh_tokens USING (app.is_system()) WITH CHECK (app.is_system());
