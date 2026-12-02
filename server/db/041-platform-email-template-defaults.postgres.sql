BEGIN;

INSERT INTO platform_email_templates (id, template_key, subject, body)
VALUES
  (gen_random_uuid()::text, 'invoice', 'Invoice {{invoice_number}} from {{business_name}} – Due {{due_date}}',
     E'Hello {{client}},\n\nPlease find attached invoice {{invoice_number}} from {{business_name}} for {{amount}}, which is due on {{due_date}}.\n\nPlease let us know if you have any questions or require any additional information to process this payment.\n\nBest regards,\n{{business_name}}'),
  (gen_random_uuid()::text, 'invoice_payment_reminder',
     'Payment Reminder: Invoice {{invoice_number}} from {{business_name}} – Due {{due_date}}',
     E'Hello {{client}},\n\nThis is a friendly reminder that invoice {{invoice_number}} from {{business_name}} for {{amount}} is due on {{due_date}}.\n\nFor your convenience, a copy of the invoice is attached. If payment has already been scheduled or submitted, please disregard this message. Otherwise, please let us know if you need any additional details to process it on time.\n\nBest regards,\n{{business_name}}'),
  (gen_random_uuid()::text, 'password_reset', 'Reset your Kowope password',
     E'Hello,\n\nWe received a request to reset the password for your Kowope account. Click the link below to choose a new password:\n\n{{reset_link}}\n\nIf you did not request a password reset, no action is needed and your password will remain unchanged.\n\nBest regards,\nThe Kowope Team'),
  (gen_random_uuid()::text, 'email_verification', 'Verify your Kowope email',
     E'Hello,\n\nWelcome to Kowope! Please verify your email address to activate your account by clicking the link below:\n\n{{verification_link}}\n\nIf you did not create a Kowope account, you can safely ignore this email.\n\nBest regards,\nThe Kowope Team')
ON CONFLICT (template_key) DO NOTHING;

UPDATE platform_email_templates
SET subject = 'Invoice {{invoice_number}} from {{business_name}} – Due {{due_date}}',
    body = E'Hello {{client}},\n\nPlease find attached invoice {{invoice_number}} from {{business_name}} for {{amount}}, which is due on {{due_date}}.\n\nPlease let us know if you have any questions or require any additional information to process this payment.\n\nBest regards,\n{{business_name}}'
WHERE template_key = 'invoice'
  AND subject = '{{invoice_number}} from {{business_name}}'
  AND body = 'Hi {{client}}, invoice {{invoice_number}} for {{amount}} is due {{due_date}}.';

UPDATE platform_email_templates
SET subject = 'Payment Reminder: Invoice {{invoice_number}} from {{business_name}} – Due {{due_date}}',
    body = E'Hello {{client}},\n\nThis is a friendly reminder that invoice {{invoice_number}} from {{business_name}} for {{amount}} is due on {{due_date}}.\n\nFor your convenience, a copy of the invoice is attached. If payment has already been scheduled or submitted, please disregard this message. Otherwise, please let us know if you need any additional details to process it on time.\n\nBest regards,\n{{business_name}}'
WHERE template_key = 'invoice_payment_reminder'
  AND subject = 'Reminder: {{invoice_number}} from {{business_name}} is due {{due_date}}'
  AND body = 'Hi {{client}}, this is a reminder that invoice {{invoice_number}} for {{amount}} is due {{due_date}}.';

UPDATE platform_email_templates
SET body = E'Hello,\n\nWe received a request to reset the password for your Kowope account. Click the link below to choose a new password:\n\n{{reset_link}}\n\nIf you did not request a password reset, no action is needed and your password will remain unchanged.\n\nBest regards,\nThe Kowope Team'
WHERE template_key = 'password_reset'
  AND subject = 'Reset your Kowope password'
  AND body = 'Use this link to reset your password: {{reset_link}}';

UPDATE platform_email_templates
SET body = E'Hello,\n\nWelcome to Kowope! Please verify your email address to activate your account by clicking the link below:\n\n{{verification_link}}\n\nIf you did not create a Kowope account, you can safely ignore this email.\n\nBest regards,\nThe Kowope Team'
WHERE template_key = 'email_verification'
  AND subject = 'Verify your Kowope email'
  AND body = 'Verify your email using this link: {{verification_link}}';

INSERT INTO email_templates (id, user_id, template_key, subject, body, updated_at)
SELECT gen_random_uuid()::text, account.id, platform.template_key,
       platform.subject, platform.body, NOW()
FROM users account
CROSS JOIN platform_email_templates platform
WHERE platform.template_key IN ('invoice', 'invoice_payment_reminder')
ON CONFLICT (user_id, template_key) DO NOTHING;

INSERT INTO postgres_schema_migrations (version, description)
VALUES (9, 'Complete platform email template defaults')
ON CONFLICT (version) DO NOTHING;

COMMIT;
