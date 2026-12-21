import React, { useState } from 'react';
import { voidAndReplace, voidInvoice } from '../actions/invoices.ts';
import { cancelRecurring } from '../actions/recurring.ts';
import { state } from '../modules/store.ts';
import { render, toast } from '../ui/render.tsx';

const closeModal = () => {
  state.activeModal = null;
  state.voidInvoiceId = null;
  state.voidInvoiceMode = null;
  state.recurringCancelIndex = null;
  render();
};

export function voidInvoiceModal() {
  const invoice = state.invoices.find(candidate => String(candidate.id) === String(state.voidInvoiceId));
  const replacement = state.voidInvoiceMode === 'replace';
  const [reason, setReason] = useState('');
  const [reasonPlaceholder, setReasonPlaceholder] = useState(replacement ? 'Incorrect invoice description.' : 'Sent in error.');
  const [busy, setBusy] = useState(false);

  if (!invoice) return null;

  const confirm = async () => {
    const value = reason.trim();
    if (!value) return toast('Enter a reason for voiding this invoice.', undefined, {warning: true, persistent: true});
    setBusy(true);
    const completed = replacement
      ? await voidAndReplace(String(invoice.id), value)
      : await voidInvoice(String(invoice.id), value);
    setBusy(false);
    if (completed) closeModal();
  };

  return <div className="ov c" role="presentation"><section className="md invoice-lifecycle-modal" role="dialog" aria-modal="true" aria-labelledby="void-invoice-title">
    <h2 id="void-invoice-title">{replacement ? `Void and replace ${invoice.number}` : `Void ${invoice.number}`}</h2>
    <p className="mut">{replacement
      ? 'The sent invoice will be voided. A corrected draft with a new invoice number will open for you to review and send.'
      : 'This sent invoice will be voided permanently without a replacement. The client will receive a void notice and the invoice will be reported separately.'}</p>
    <label className="fl" htmlFor="void-invoice-reason">Reason for voiding</label>
    <textarea id="void-invoice-reason" value={reason} placeholder={reasonPlaceholder} maxLength={1000} autoFocus onChange={event => setReason(event.currentTarget.value)} />
    <p className="mut invoice-lifecycle-hint">This reason is included in the client notice.</p>
    <div className="row b invoice-lifecycle-actions">
      <button className="btn s" type="button" disabled={busy} onClick={closeModal}>Keep invoice</button>
      <button className="btn d" type="button" disabled={busy} onClick={() => void confirm()}>{busy ? 'Voiding…' : replacement ? 'Void and create replacement' : 'Void invoice'}</button>
    </div>
  </section></div>;
}

export function cancelRecurringModal() {
  const index = Number(state.recurringCancelIndex);
  const service = Number.isInteger(index) ? state.recurringServices[index] : null;
  const [busy, setBusy] = useState(false);

  if (!service) return null;

  const confirm = async () => {
    setBusy(true);
    const completed = await cancelRecurring(index);
    setBusy(false);
    if (completed) closeModal();
  };

  return <div className="ov c" role="presentation"><section className="md invoice-lifecycle-modal" role="dialog" aria-modal="true" aria-labelledby="cancel-recurring-title">
    <h2 id="cancel-recurring-title">Cancel recurring service?</h2>
    <p className="mut">Future invoices for {state.clientNames[service.c] || 'this client'} will stop. Issued invoices and payment history remain unchanged.</p>
    <div className="row b invoice-lifecycle-actions">
      <button className="btn s" type="button" disabled={busy} onClick={closeModal}>Keep service</button>
      <button className="btn d" type="button" disabled={busy} onClick={() => void confirm()}>{busy ? 'Cancelling…' : 'Cancel service'}</button>
    </div>
  </section></div>;
}
