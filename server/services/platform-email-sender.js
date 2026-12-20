const platformTemplateKeys = new Set(['email_verification', 'password_reset'])

// Account emails use the configured platform sender name, never the
// business-specific fromName template. If no usable name is configured,
// use the sender address rather than displaying an unresolved placeholder.
export function platformEmailSender(templateKey, config, senderEmail) {
  if (!platformTemplateKeys.has(templateKey)) throw new TypeError('Not a platform account email template.')
  const configuredName = typeof config?.senderName === 'string' ? config.senderName.trim() : ''
  const name = configuredName && !/\{\{[^{}]*\}\}/.test(configuredName) ? configuredName : senderEmail
  return { name, address: senderEmail }
}
