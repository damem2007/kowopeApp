BEGIN;

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS reminder_enabled SMALLINT NOT NULL DEFAULT 0
    CHECK (reminder_enabled IN (0, 1)),
  ADD COLUMN IF NOT EXISTS reminder_days_before_due INTEGER NOT NULL DEFAULT 3
    CHECK (reminder_days_before_due BETWEEN 0 AND 90),
  ADD COLUMN IF NOT EXISTS reminder_repeat_every_days INTEGER NOT NULL DEFAULT 7
    CHECK (reminder_repeat_every_days BETWEEN 1 AND 365);

CREATE TABLE IF NOT EXISTS invoice_reminder_deliveries (
  id BIGSERIAL PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sent_on TEXT NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(invoice_id, sent_on)
);

CREATE INDEX IF NOT EXISTS idx_invoice_reminder_deliveries_invoice
  ON invoice_reminder_deliveries(invoice_id, sent_at DESC);

INSERT INTO platform_email_templates (id, template_key, subject, body)
VALUES (
  gen_random_uuid()::text,
  'invoice_payment_reminder',
  'Reminder: {{invoice_number}} from {{business_name}} is due {{due_date}}',
  'Hi {{client}}, this is a reminder that invoice {{invoice_number}} for {{amount}} is due {{due_date}}.'
)
ON CONFLICT (template_key) DO NOTHING;

INSERT INTO email_templates (id, user_id, template_key, subject, body, updated_at)
SELECT gen_random_uuid()::text, account.id, platform.template_key,
       platform.subject, platform.body, NOW()
FROM users account
CROSS JOIN platform_email_templates platform
WHERE platform.template_key IN ('invoice', 'invoice_payment_reminder')
ON CONFLICT (user_id, template_key) DO NOTHING;

INSERT INTO postgres_schema_migrations (version, description)
VALUES (8, 'Per-invoice payment reminder settings and templates')
ON CONFLICT (version) DO NOTHING;

COMMIT;
