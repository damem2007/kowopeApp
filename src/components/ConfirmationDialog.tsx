import { useEffect, useState, type ReactNode } from 'react';

type ConfirmWord = 'ARCHIVE' | 'RESTORE' | 'DELETE' | 'DEACTIVATE' | 'REACTIVATE';

function Dialog({ open, onOpenChange, children }: { open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onOpenChange(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;
  return <div className="confirmation-dialog-backdrop" role="presentation"><div className="confirmation-dialog-shell">{children}</div></div>;
}

function DialogContent({ children }: { children: ReactNode }) {
  return <section className="confirmation-dialog-content" role="dialog" aria-modal="true" aria-labelledby="confirmation-dialog-title" aria-describedby="confirmation-dialog-description">{children}</section>;
}

function DialogHeader({ children }: { children: ReactNode }) { return <header className="confirmation-dialog-header">{children}</header>; }
function DialogTitle({ children }: { children: ReactNode }) { return <h2 id="confirmation-dialog-title">{children}</h2>; }
function DialogDescription({ children }: { children: ReactNode }) { return <p id="confirmation-dialog-description" className="muted">{children}</p>; }
function DialogFooter({ children }: { children: ReactNode }) { return <footer className="confirmation-dialog-footer">{children}</footer>; }

export function ConfirmationDialog({ open, onOpenChange, title, description, details = [], confirmWord, actionLabel, onConfirm, busy = false }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  details?: string[];
  confirmWord: ConfirmWord;
  actionLabel: string;
  onConfirm: () => void | Promise<void>;
  busy?: boolean;
}) {
  const [value, setValue] = useState('');
  useEffect(() => {
    if (!open) setValue('');
  }, [open]);
  function close(next: boolean) {
    if (!next) setValue('');
    onOpenChange(next);
  }
  return <Dialog open={open} onOpenChange={close}><DialogContent><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>{details.length ? <div className="archive-impact"><strong>What stays intact</strong><ul>{details.map(detail => <li key={detail}>{detail}</li>)}</ul></div> : null}<div className="confirmation-dialog-input"><p className="muted">Type <strong>{confirmWord}</strong> to confirm.</p><input className="field" value={value} onChange={event => setValue(event.target.value)} placeholder={`Type ${confirmWord}`} autoFocus /></div><DialogFooter><button type="button" className="toolbar-button" onClick={() => close(false)}>Cancel</button><button type="button" className="primary-button" disabled={value !== confirmWord || busy} onClick={() => void onConfirm()}>{busy ? 'Working...' : actionLabel}</button></DialogFooter></DialogContent></Dialog>;
}
