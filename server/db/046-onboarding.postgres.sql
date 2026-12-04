BEGIN;
CREATE TABLE IF NOT EXISTS onboarding_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  eligible SMALLINT NOT NULL DEFAULT 0,
  proactive_enabled SMALLINT NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS onboarding_context (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  context_key TEXT NOT NULL,
  checklist_dismissed SMALLINT NOT NULL DEFAULT 0,
  checklist_collapsed SMALLINT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, context_key)
);
CREATE TABLE IF NOT EXISTS onboarding_progress (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  context_key TEXT NOT NULL,
  tour_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL,
  current_step INTEGER NOT NULL DEFAULT 0,
  finished_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, context_key, tour_id)
);
INSERT INTO postgres_schema_migrations (version, description)
VALUES (14, 'Account-scoped onboarding preferences and progress')
ON CONFLICT (version) DO NOTHING;
COMMIT;
