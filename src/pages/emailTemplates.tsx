import React, { useEffect } from 'react';
import { state } from '../modules/store.ts';
import { hdr } from '../ui/layout.tsx';
import { go, render, toast } from '../ui/render.tsx';
import { loadEmailTemplates, previewEmailTemplate, saveEmailTemplate } from '../actions/emailTemplates.ts';
import { clearSettingsDirty, markSettingsDirty } from '../modules/settingsChanges.ts';

type EmailTemplatesProps = {
  embedded?: boolean;
};

const templateLabel = (templateKey: string) => ({
  email_verification: 'Email verification',
  invoice: 'Invoice',
  invoice_payment_reminder: 'Invoice payment reminder',
  invoice_replacement: 'Invoice replacement',
  invoice_voided: 'Invoice voided',
  password_reset: 'Password reset',
  payment_received: 'Payment received',
}[templateKey] || templateKey.replaceAll('_', ' ').replace(/\b\w/g, character => character.toUpperCase()));

export function EmailTemplates({ embedded = false }: EmailTemplatesProps) {
  useEffect(() => { void loadEmailTemplates(); }, []);
  const templates = state.emailTemplates || [];
  const selectedTemplate = templates.find(template => template.templateKey === state.selectedEmailTemplateKey) || templates[0];
  const owner = state.authUserRole === 'owner';
  const sampleValues: Record<string, string> = {
    client: 'Example client', business_name: 'Your business', invoice_number: 'INV-2026-0002',
    amount: 'USD 250.00', due_date: 'Dec 15, 2026', voided_invoice_number: 'INV-2026-0001',
    void_reason: 'The original description was incorrect.', reset_link: 'https://kowope.example/reset?token=example',
    verification_link: 'https://kowope.example/verify?token=example',
  };
  const sample = (text: string) => text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key) => sampleValues[key] ?? match);

  const heading = <div className={embedded ? 'settings-content-heading' : 'email-template-intro'}>
    <div>
      <h2>{owner ? (embedded ? 'Email templates' : 'Platform email templates') : 'Invoice email templates'}</h2>
      <p className="mut">{owner ? 'These defaults are used across Kowope unless a user saves their own invoice wording.' : 'Your account has separate invoice, void-notice, replacement, and payment-reminder wording. Saving changes only your account.'}</p>
    </div>
  </div>;
  const editor = <>
    {state.emailTemplatesLoading && <div className="card mut">Loading email templates…</div>}
    {!state.emailTemplatesLoading && selectedTemplate && <section className={embedded ? 'email-template-editor email-template-editor-embedded' : 'card email-template-editor'}>
      <div className="email-template-layout">
        {templates.length > 1 && <div className="email-template-tabs" role="tablist">{templates.map(template =>
          <button key={template.templateKey} role="tab" className={template.templateKey === selectedTemplate.templateKey ? 'on' : ''} onClick={() => {
            if (state.settingsDirtyKind === 'templates' && template.templateKey !== selectedTemplate.templateKey) {
              toast('Save or discard your changes before selecting another template.');
              return;
            }
            state.selectedEmailTemplateKey = template.templateKey;
            state.emailTemplatePreview = null;
            render();
          }}>{templateLabel(template.templateKey)}</button>)}
        </div>}
        <div className="email-template-workspace">
        <div className="email-template-form">
          <input type="hidden" value={selectedTemplate.templateKey} readOnly aria-readonly="true" />
          <div className="email-template-fields">
            <label>
              Subject
              <input value={selectedTemplate.subject} onChange={event => {
                markSettingsDirty('templates');
                selectedTemplate.subject = event.currentTarget.value;
                render();
              }} />
            </label>
            <label>Body<textarea value={selectedTemplate.body} onChange={event => {
              markSettingsDirty('templates');
              selectedTemplate.body = event.currentTarget.value;
              render();
            }} rows={9} /></label>
          </div>
          {selectedTemplate.templateKey === 'invoice_payment_reminder' && <p className="mut">The wording is shared here. Set the reminder timing separately on each invoice so it can match that client’s terms.</p>}
          {selectedTemplate.templateKey === 'invoice_voided' && <p className="mut">This email confirms that a sent invoice was voided without a replacement.</p>}
          {selectedTemplate.templateKey === 'invoice_replacement' && <p className="mut">This email is sent with the corrected replacement invoice after the original sent invoice is voided.</p>}
          <div className="email-template-tokens">
            <span>Add a variable to the end of the body</span>
            <div>{selectedTemplate.availableTokens.map(token => embedded ? <button type="button" className="email-template-token" key={token} onClick={() => {
              markSettingsDirty('templates');
              selectedTemplate.body += token;
              render();
            }}>{token}</button> : <code key={token}>{token}</code>)}</div>
          </div>
          <div className="email-template-actions">{!embedded && <button className="btn s" onClick={() => void previewEmailTemplate()}>Preview with sample data</button>}
            <button className="btn" onClick={async () => {
              if (await saveEmailTemplate()) clearSettingsDirty();
            }}>Save template</button>
          </div>
          {!owner && <p className="mut email-template-status">{selectedTemplate.customized ? 'Saved for your account.' : 'Using the platform default until you save changes.'}</p>}
        </div>
          {(embedded || state.emailTemplatePreview) && <section className="email-template-preview" aria-live="polite">
            <span>{embedded ? 'Preview with sample data' : 'Sample email'}</span>
            <b>{embedded ? sample(selectedTemplate.subject) : state.emailTemplatePreview.subject}</b>
            <p>{embedded ? sample(selectedTemplate.body) : state.emailTemplatePreview.body}</p>
          </section>}
        </div>
      </div>
    </section>}
  </>;

  if (embedded) {
    return <section className="card settings-content-card email-templates-embedded">{heading}{editor}</section>;
  }

  return <div className="email-templates-page">{hdr('Email templates', owner ? 'Manage the platform defaults used in account emails.' : 'Personalize the wording sent with your invoices.',
    <button className="btn s" onClick={() => go('settings')}>← Settings</button>)}
    <section className="card">{heading}</section>
    {editor}
  </div>;
}

export function emailTemplates() {
  return <EmailTemplates />;
}
