BEGIN;
CREATE TABLE IF NOT EXISTS onboarding_platform_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1), enabled SMALLINT NOT NULL DEFAULT 1,
  first_login SMALLINT NOT NULL DEFAULT 1, first_invoice SMALLINT NOT NULL DEFAULT 1,
  first_payment SMALLINT NOT NULL DEFAULT 1, recurring SMALLINT NOT NULL DEFAULT 1,
  multi_currency SMALLINT NOT NULL DEFAULT 1
);
INSERT INTO onboarding_platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
INSERT INTO postgres_schema_migrations (version, description)
VALUES (15, 'Platform guided tour controls') ON CONFLICT (version) DO NOTHING;
COMMIT;
