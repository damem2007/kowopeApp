import React, { useEffect } from 'react';
import { state } from '../modules/store.ts';
import { hdr } from '../ui/layout.tsx';
import { go, render } from '../ui/render.tsx';
import { loadEmailTemplates, previewEmailTemplate, saveEmailTemplate } from '../actions/emailTemplates.ts';

export function emailTemplates() {
  useEffect(() => { void loadEmailTemplates(); }, []);
  const templates = state.emailTemplates || [];
  const selectedTemplate = templates.find(template => template.templateKey === state.selectedEmailTemplateKey) || templates[0];
  const owner = state.authUserRole === 'owner';

  return <>
  <div className="email-templates-page">{hdr('Email templates', owner ? 'Manage the platform defaults used in account emails.' : 'Personalize the wording sent with your invoices.', 
  <button className="btn s" onClick={() => go('settings')}>← Settings</button>)
  }
    <section className="card email-template-intro">
      <h2>{owner ? 'Platform email templates' : 'Invoice email templates'}</h2>
      <p className="mut">{owner ? 'These defaults are used across Kowope unless a user saves their own invoice wording.' : 'Your account has separate invoice and payment-reminder wording. Saving changes only your account.'}</p>
      </section>
    {state.emailTemplatesLoading && <div className="card mut">Loading email templates…</div>}
    {!state.emailTemplatesLoading && selectedTemplate && <section className="card email-template-editor">
      {templates.length > 1 && <div className="email-template-tabs" role="tablist">{templates.map(template => 
        <button key={template.templateKey} role="tab" className={template.templateKey === selectedTemplate.templateKey ? 'on' : ''} onClick={() => { state.selectedEmailTemplateKey = template.templateKey; state.emailTemplatePreview = null; render(); }}>{template.templateKey.replaceAll('_', ' ')}</button>)}
      </div>}
      <div className="email-template-fields">
        <label>Template key
          <input value={selectedTemplate.templateKey} readOnly aria-readonly="true" />
        </label>
        <label>
          Subject
          <input value={selectedTemplate.subject} onChange={event => { selectedTemplate.subject = event.currentTarget.value; render(); }} />
        </label>
        <label>Body<textarea value={selectedTemplate.body} onChange={event => { selectedTemplate.body = event.currentTarget.value; render(); }} rows={9} /></label>
      </div>
      {selectedTemplate.templateKey === 'invoice_payment_reminder' && <p className="mut">The wording is shared here. Set the reminder timing separately on each invoice so it can match that client’s terms.</p>}
      <div className="email-template-tokens">
        <span>Available placeholders</span>
        <div>{selectedTemplate.availableTokens.map(token => <code key={token}>{token}</code>)}
      </div></div>
      <div className="email-template-actions"><button className="btn s" onClick={() => void previewEmailTemplate()}>Preview with sample data</button>
        <button className="btn" onClick={() => void saveEmailTemplate()}>Save template</button>
      </div>
      {!owner && <p className="mut email-template-status">{selectedTemplate.customized ? 'Saved for your account.' : 'Using the platform default until you save changes.'}</p>}
      {state.emailTemplatePreview && 
      <section className="email-template-preview">
        <span>Sample email</span>
        <b>{state.emailTemplatePreview.subject}</b>
        <p>{state.emailTemplatePreview.body}</p>
      </section>}
    </section>}
  </div>;
  </>;
}
