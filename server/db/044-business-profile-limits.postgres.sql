BEGIN;

ALTER TABLE security_settings
  ADD COLUMN IF NOT EXISTS max_business_profiles_per_user INTEGER NOT NULL DEFAULT 3;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS max_business_profiles_override INTEGER;

ALTER TABLE security_settings
  DROP CONSTRAINT IF EXISTS security_settings_max_business_profiles_per_user_check;
ALTER TABLE security_settings
  ADD CONSTRAINT security_settings_max_business_profiles_per_user_check
  CHECK (max_business_profiles_per_user >= 1);

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_max_business_profiles_override_check;
ALTER TABLE users
  ADD CONSTRAINT users_max_business_profiles_override_check
  CHECK (max_business_profiles_override IS NULL OR max_business_profiles_override >= 1);

UPDATE security_settings
SET max_business_profiles_per_user = 3
WHERE max_business_profiles_per_user IS NULL OR max_business_profiles_per_user < 1;

INSERT INTO postgres_schema_migrations (version, description)
VALUES (12, 'Add platform and per-user business profile limits')
ON CONFLICT (version) DO NOTHING;

COMMIT;
