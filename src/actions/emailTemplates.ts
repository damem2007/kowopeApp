import { state } from '../modules/store.ts';
import { render, toast } from '../ui/render.tsx';

const endpoint = () => state.authUserRole === 'owner' ? '/api/platform/email-templates' : '/api/email-templates';

const normalizeTemplate = template => ({
  templateKey: template.templateKey || template.template_key,
  subject: template.subject || '',
  body: template.body || '',
  availableTokens: template.availableTokens || [],
  updatedAt: template.updatedAt || template.updated_at || null,
  customized: Boolean(template.customized),
});

export const loadEmailTemplates = async () => {
  if (state.emailTemplatesLoading) return;
  state.emailTemplatesLoading = true;
  render();
  try {
    const response = await fetch(endpoint());
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'Unable to load email templates.');
    state.emailTemplates = (Array.isArray(body) ? body : [body]).map(normalizeTemplate);
    state.selectedEmailTemplateKey = state.emailTemplates.some(template => template.templateKey === state.selectedEmailTemplateKey)
      ? state.selectedEmailTemplateKey
      : state.emailTemplates[0]?.templateKey || '';
    state.emailTemplatePreview = null;
  } catch (error) {
    toast(error.message || 'Unable to load email templates.', undefined, { error: true, persistent: true });
  } finally {
    state.emailTemplatesLoading = false;
    render();
  }
};

const selectedTemplate = () => state.emailTemplates.find(template => template.templateKey === state.selectedEmailTemplateKey);

export const saveEmailTemplate = async () => {
  const template = selectedTemplate();
  if (!template) return false;
  try {
    const response = await fetch(`${endpoint()}/${encodeURIComponent(template.templateKey)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: template.subject, body: template.body }),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'Unable to save email template.');
    const saved = normalizeTemplate(body.template || body);
    Object.assign(template, saved, { customized: state.authUserRole === 'owner' ? false : true });
    toast('Email template saved.');
    render();
    return true;
  } catch (error) {
    toast(error.message || 'Unable to save email template.', undefined, { error: true, persistent: true });
    return false;
  }
};

export const previewEmailTemplate = async () => {
  const template = selectedTemplate();
  if (!template) return;
  try {
    const response = await fetch(`${endpoint()}/${encodeURIComponent(template.templateKey)}/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: template.subject, body: template.body }),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || 'Unable to preview email template.');
    state.emailTemplatePreview = body;
    render();
  } catch (error) {
    toast(error.message || 'Unable to preview email template.', undefined, { error: true, persistent: true });
  }
};
