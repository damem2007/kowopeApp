BEGIN;

INSERT INTO platform_email_templates (id, template_key, subject, body)
VALUES (
  gen_random_uuid()::text,
  'invoice_replacement',
  'Corrected Invoice {{invoice_number}} from {{business_name}} (Replaces {{voided_invoice_number}})',
  E'Hello {{client}},\n\nPlease disregard invoice {{voided_invoice_number}} from {{business_name}}, which has been voided.\n\nReason: {{void_reason}}\n\nPlease find attached the corrected invoice {{invoice_number}} from {{business_name}} for {{amount}}, due on {{due_date}}. Please let us know if you need any additional details to update your records.\n\nBest regards,\n{{business_name}}'
)
ON CONFLICT (template_key) DO NOTHING;

UPDATE platform_email_templates
SET subject = 'Invoice {{invoice_number}} from {{business_name}} has been voided',
    body = E'Hello {{client}},\n\nPlease disregard invoice {{invoice_number}} from {{business_name}}. It has been voided and is no longer payable.\n\nReason: {{void_reason}}\n\nPlease let us know if you have any questions or need any additional details for your records.\n\nBest regards,\n{{business_name}}',
    updated_at = NOW()
WHERE template_key = 'invoice_voided'
  AND (
    (subject = 'Corrected Invoice {{invoice_number}} from {{business_name}} (Replaces {{voided_invoice_number}})'
      AND body = E'Hello {{client}},\n\nPlease disregard invoice {{voided_invoice_number}}, which has been voided. {{void_reason}}\n\nPlease find attached the corrected invoice {{invoice_number}} from {{business_name}} for {{amount}}, due on {{due_date}}. Please let us know if you need any additional details to update your records.\n\nBest regards,\n{{business_name}}')
    OR (subject = 'Correction: Invoice {{invoice_number}} replaces {{voided_invoice_number}}'
      AND body = E'Hello {{client}},\n\nPlease disregard invoice {{voided_invoice_number}}, which has been voided. {{void_reason}}\n\nAttached is corrected invoice {{invoice_number}} for {{amount}}, due on {{due_date}}.\n\nBest regards,\n{{business_name}}')
  );

INSERT INTO email_templates (id, user_id, template_key, subject, body, updated_at)
SELECT gen_random_uuid()::text, account.id, platform.template_key,
       platform.subject, platform.body, NOW()
FROM users account
CROSS JOIN platform_email_templates platform
WHERE platform.template_key = 'invoice_replacement'
ON CONFLICT (user_id, template_key) DO NOTHING;

UPDATE email_templates
SET subject = 'Invoice {{invoice_number}} from {{business_name}} has been voided',
    body = E'Hello {{client}},\n\nPlease disregard invoice {{invoice_number}} from {{business_name}}. It has been voided and is no longer payable.\n\nReason: {{void_reason}}\n\nBest regards,\n{{business_name}}',
    updated_at = NOW()
WHERE template_key = 'invoice_voided'
  AND (
    (subject = 'Corrected Invoice {{invoice_number}} from {{business_name}} (Replaces {{voided_invoice_number}})'
      AND body = E'Hello {{client}},\n\nPlease disregard invoice {{voided_invoice_number}}, which has been voided. {{void_reason}}\n\nPlease find attached the corrected invoice {{invoice_number}} from {{business_name}} for {{amount}}, due on {{due_date}}. Please let us know if you need any additional details to update your records.\n\nBest regards,\n{{business_name}}')
    OR (subject = 'Correction: Invoice {{invoice_number}} replaces {{voided_invoice_number}}'
      AND body = E'Hello {{client}},\n\nPlease disregard invoice {{voided_invoice_number}}, which has been voided. {{void_reason}}\n\nAttached is corrected invoice {{invoice_number}} for {{amount}}, due on {{due_date}}.\n\nBest regards,\n{{business_name}}')
  );

INSERT INTO postgres_schema_migrations (version, description)
VALUES (11, 'Separate permanent void email notices from invoice replacements')
ON CONFLICT (version) DO NOTHING;

COMMIT;
