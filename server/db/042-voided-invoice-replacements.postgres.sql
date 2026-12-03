BEGIN;

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS voided_by_user_id TEXT REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS void_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS replaces_invoice_id TEXT REFERENCES invoices(id);

CREATE INDEX IF NOT EXISTS idx_invoices_replaces_invoice_id ON invoices(replaces_invoice_id);

INSERT INTO platform_email_templates (id, template_key, subject, body)
VALUES (
  gen_random_uuid()::text,
  'invoice_voided',
  'Corrected Invoice {{invoice_number}} from {{business_name}} (Replaces {{voided_invoice_number}})',
  E'Hello {{client}},\n\nPlease disregard invoice {{voided_invoice_number}}, which has been voided. {{void_reason}}\n\nPlease find attached the corrected invoice {{invoice_number}} from {{business_name}} for {{amount}}, due on {{due_date}}. Please let us know if you need any additional details to update your records.\n\nBest regards,\n{{business_name}}'
)
ON CONFLICT (template_key) DO NOTHING;

INSERT INTO email_templates (id, user_id, template_key, subject, body, updated_at)
SELECT gen_random_uuid()::text, account.id, platform.template_key,
       platform.subject, platform.body, NOW()
FROM users account
CROSS JOIN platform_email_templates platform
WHERE platform.template_key = 'invoice_voided'
ON CONFLICT (user_id, template_key) DO NOTHING;

INSERT INTO postgres_schema_migrations (version, description)
VALUES (10, 'Voided invoices and corrected replacements')
ON CONFLICT (version) DO NOTHING;

COMMIT;
