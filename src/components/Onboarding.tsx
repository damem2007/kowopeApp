import React from 'react';
import { createPortal } from 'react-dom';
import { state } from '../modules/store.ts';
import { onboardingTours, type TourId } from '../modules/onboardingTours.ts';
import { anyTourAvailable, finishTour, moveTour, refreshOnboarding, saveOnboardingPreferences, startTour, tourAvailable } from '../modules/onboarding.ts';
import { go, render, toast } from '../ui/render.tsx';
import { newInv } from '../actions/invoices.ts';
import { svNew } from '../actions/recurring.ts';

const titles: Record<string, string> = { business: 'Complete business profile', client: 'Add first client', invoice: 'Create first invoice', sent: 'Send first invoice', payment: 'Record first payment' };
const moveTo = (id: TourId, step: number) => {
  const destination = onboardingTours[id].steps[step]?.route;
  if ((state.currentRoute === 'new' || state.currentRoute === 'svc') && destination !== state.currentRoute) {
    toast('Finish or leave the current form before opening another screen.');
    return;
  }
  if (id === 'first-login') go('overview');
  if (id === 'first-invoice') { if (state.currentRoute !== 'new') newInv(); }
  if (id === 'first-payment') { go('payments'); state.activeModal = 'pay'; render(); }
  if (id === 'recurring') { if (step === 1 || step === 2) { if (state.currentRoute !== 'svc') svNew(undefined); } else go('invoices', 'Recurring'); }
  if (id === 'multi-currency') { if (step === 2) { if (state.currentRoute !== 'new') newInv(); } else { state.settingsSection = 'currencies'; go('settings'); } }
};

export function OnboardingPreference() {
  if (!state.onboarding) return null;
  return <section className="card onboarding-preference"><h3>Guided onboarding</h3><p className="mut">Control automatic tours and the getting-started checklist. You can still open available tours yourself.</p><label className="settings-switch-row"><span>Show proactive onboarding</span><input type="checkbox" role="switch" checked={Boolean(state.onboarding.proactiveEnabled)} onChange={event => { void saveOnboardingPreferences({ proactiveEnabled: event.currentTarget.checked }); }} /></label>{state.onboarding.eligible && state.onboarding.checklistDismissed && <button className="btn s sm" onClick={() => void saveOnboardingPreferences({ checklistDismissed: false })}>Reopen getting started</button>}</section>;
}

export function PlatformTourSettings() {
  const platform = state.onboarding?.platformTours;
  const [busy, setBusy] = React.useState(false);
  if (!platform) return <section className="card"><h2>Guided tours</h2><p>Tour settings could not be loaded.</p></section>;
  const save = async (update: object) => {
    setBusy(true);
    try {
      const response = await fetch('/api/platform/onboarding', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(update) });
      if (!response.ok) throw new Error('Could not save tour settings.');
      const saved = await response.json();
      if (state.onboarding) state.onboarding.platformTours = saved;
      render();
      await refreshOnboarding();
    } catch { toast('Could not save tour settings. Please try again.', undefined, { error: true }); }
    finally { setBusy(false); }
  };
  return <section className="card settings-card onboarding-platform-settings"><h2>Guided tours</h2><p className="settings-sub">Control which guided tours are available across the platform. Changes do not erase user progress.</p>
    <label className="settings-switch-row"><span>Enable guided tours</span><input type="checkbox" role="switch" checked={platform.enabled} disabled={busy} onChange={event => void save({ enabled: event.currentTarget.checked })} /></label>
    <p className="settings-sub">Turn the main switch off to disable every tour, then enable individual tours as needed. The main switch turns on when any tour is enabled. The getting-started checklist is controlled separately by each user.</p>
    {Object.values(onboardingTours).map(tour => <label key={tour.id} className="settings-switch-row"><span>{tour.label}</span><input type="checkbox" role="switch" checked={platform.tours[tour.id]} disabled={busy} onChange={event => void save({ tours: { [tour.id]: event.currentTarget.checked } })} /></label>)}
  </section>;
}

export function Checklist() {
  const info = state.onboarding;
  if (!info?.eligible || !info.proactiveEnabled || info.checklistDismissed || state.currentRoute !== 'overview') return null;
  const completed = Object.values(info.milestones || {}).filter(Boolean).length;
  const navigate = (key: string) => {
    if (key === 'business') { state.settingsSection = 'businesses'; go('settings'); }
    if (key === 'client') go('clients');
    if (key === 'invoice' || key === 'sent') go('invoices');
    if (key === 'payment') go('payments');
  };
  return <section className="card onboarding-checklist" aria-label="Getting started checklist"><div className="onboarding-checklist-head"><div><h2>Getting started</h2><span>{completed} of 5 complete</span></div><div><button className="btn s sm" onClick={() => void saveOnboardingPreferences({ checklistCollapsed: !info.checklistCollapsed })}>{info.checklistCollapsed ? 'Show' : 'Collapse'}</button><button className="btn s sm" onClick={() => void saveOnboardingPreferences({ checklistDismissed: true })}>Dismiss</button></div></div>{!info.checklistCollapsed && <><progress value={completed} max={5} aria-label={`${completed} of 5 milestones complete`} /><ul>{Object.entries(titles).map(([key, label]) => <li key={key}><span aria-hidden="true">{info.milestones?.[key] ? '✓' : '○'}</span><button onClick={() => navigate(key)}>{label}</button><span className="onboarding-sr">{info.milestones?.[key] ? 'Completed' : 'Not completed'}</span></li>)}</ul>{completed === 5 && <p>All set — your getting-started checklist is complete.</p>}</>}</section>;
}

function Help() {
  const open = state.onboardingHelpOpen;
  const panel = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); state.onboardingHelpOpen = false; render(); } };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); if (origin?.isConnected) origin.focus(); };
  }, [open]);
  if (!open || !anyTourAvailable(state.onboarding)) return null;
  const launch = async (id: TourId) => {
    if (state.activeTour || state.activeModal || state.settingsDirtyKind) return;
    if ((state.currentRoute === 'new' || state.currentRoute === 'svc') && onboardingTours[id].steps[0].route !== state.currentRoute) {
      toast('Finish or leave the current form before opening another tour.');
      return;
    }
    moveTo(id, 0);
    await startTour(id, true);
  };
  return <div ref={panel} className="onboarding-help" role="dialog" aria-label="Guided tours"><div className="onboarding-help-head"><h2>Guided tours</h2><button aria-label="Close guided tours" className="ghost" onClick={() => { state.onboardingHelpOpen = false; render(); }}>×</button></div><p>Choose a tour to start or replay.</p>{Object.values(onboardingTours).filter(tour => tourAvailable(state.onboarding, tour.id)).map(tour => <button className="onboarding-help-tour" key={tour.id} onClick={() => void launch(tour.id)}>{tour.label}<span>{tour.steps.length} steps</span></button>)}{state.onboarding?.eligible && state.onboarding.checklistDismissed && <button className="btn s sm" onClick={() => void saveOnboardingPreferences({ checklistDismissed: false })}>Reopen getting started</button>}</div>;
}

function TourPopover() {
  const active = state.activeTour;
  const popover = React.useRef<HTMLDivElement>(null);
  const origin = React.useRef<HTMLElement | null>(null);
  const [rect, setRect] = React.useState<DOMRect | null>(null);
  const [position, setPosition] = React.useState({ left: 16, top: 16 });
  const id: TourId | undefined = active?.id;
  const stepIndex = active?.step ?? 0;
  const step = id ? onboardingTours[id].steps[stepIndex] : null;
  React.useEffect(() => {
    if (!id || !step) return;
    const target = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    target?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' });
    const update = () => {
      const element = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
      const box = element?.getBoundingClientRect() || null;
      setRect(box && box.width && box.height ? box : null);
      const width = Math.min(360, window.innerWidth - 24), height = popover.current?.offsetHeight || 200;
      let left = Math.max(12, Math.min(window.innerWidth - width - 12, box ? box.left : 12));
      const below = box ? box.bottom + 12 : 12;
      let top = box && below + height > window.innerHeight - 12 ? Math.max(12, box.top - height - 12) : Math.max(12, Math.min(below, window.innerHeight - height - 12));
      if (box && box.right + width + 24 <= window.innerWidth) {
        left = box.right + 12;
        top = Math.max(12, Math.min(box.top, window.innerHeight - height - 12));
      } else if (box && box.left - width - 24 >= 0) {
        left = box.left - width - 12;
        top = Math.max(12, Math.min(box.top, window.innerHeight - height - 12));
      } else if (element?.closest('.ov .md')) {
        const dialog = element.closest('.ov .md')!.getBoundingClientRect();
        if (dialog.bottom + height + 24 <= window.innerHeight) top = dialog.bottom + 12;
        else if (dialog.top >= height + 24) top = dialog.top - height - 12;
      }
      setPosition({ left, top });
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.getElementById('root')!, { childList: true, subtree: true });
    const sizeObserver = new ResizeObserver(update);
    if (popover.current) sizeObserver.observe(popover.current);
    window.addEventListener('scroll', update, true); window.addEventListener('resize', update);
    return () => { observer.disconnect(); sizeObserver.disconnect(); window.removeEventListener('scroll', update, true); window.removeEventListener('resize', update); };
  }, [id, stepIndex, step?.target, state.currentRoute, state.activeModal]);
  React.useEffect(() => {
    if (!id) return;
    origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    popover.current?.querySelector<HTMLButtonElement>('[data-tour-close]')?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); void finishTour('dismissed'); } };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); if (origin.current?.isConnected) origin.current.focus(); };
  }, [id]);
  React.useEffect(() => {
    if (!id || !step || !((id === 'first-invoice' && stepIndex === 0) || (id === 'first-payment' && stepIndex < 2) || (id === 'recurring' && stepIndex === 1))) return;
    const onChange = (event: Event) => {
      const target = document.querySelector(`[data-tour="${step.target}"]`);
      if (target && event.target instanceof Element && target.contains(event.target)) void moveTour(stepIndex + 1);
    };
    document.addEventListener('change', onChange);
    return () => document.removeEventListener('change', onChange);
  }, [id, stepIndex, step?.target]);
  if (!id || !step) return null;
  const definition = onboardingTours[id];
  const incompatibleModal = state.activeModal && !(id === 'first-payment' && state.activeModal === 'pay');
  if (incompatibleModal || state.integrationWizard) return null;
  return createPortal(<>{rect && <div aria-hidden="true" className="onboarding-highlight" style={{ left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8 }} />}
    <div ref={popover} className="onboarding-popover" role="region" aria-label={`${definition.label}, step ${stepIndex + 1} of ${definition.steps.length}`} style={{ left: position.left, top: position.top }}>
      <div className="onboarding-popover-head"><strong>Step {stepIndex + 1} of {definition.steps.length}</strong><button data-tour-close type="button" aria-label="Dismiss tour" onClick={() => void finishTour('dismissed')}>×</button></div>
      <h2>{step.title}</h2><p>{step.description}</p>
      {!rect && <p className="onboarding-hint">This control is not currently visible. Open the relevant screen to continue, or move to the next step.</p>}
      {!rect && <button className="btn s sm" type="button" onClick={() => moveTo(id, stepIndex)}>Open relevant screen</button>}
      <div className="onboarding-popover-actions"><button className="btn s sm" type="button" onClick={() => void finishTour('dismissed')}>Skip tour</button><div>{stepIndex > 0 && <button className="btn s sm" type="button" onClick={() => void moveTour(stepIndex - 1)}>Back</button>}<button className="btn sm" type="button" onClick={() => void (stepIndex === definition.steps.length - 1 ? finishTour('completed') : moveTour(stepIndex + 1))}>{stepIndex === definition.steps.length - 1 ? 'Done' : 'Next'}</button></div></div>
      {id === 'first-login' && stepIndex === 2 && <button className="onboarding-link" type="button" onClick={async () => { if (await finishTour('completed')) { newInv(); state.onboardingInvoiceIntent = false; render(); } }}>Create an invoice</button>}
    </div></>, document.body);
}

export function Onboarding() {
  const info = state.onboarding;
  const route = state.currentRoute, modal = state.activeModal;
  React.useEffect(() => {
    if (state.onboardingSuppressAuto) { state.onboardingSuppressAuto = false; return; }
    if (!info?.eligible || !info.proactiveEnabled || state.activeTour || state.integrationWizard) return;
    if (route === 'overview' && !modal) void startTour('first-login');
    else if (route === 'new' && state.onboardingInvoiceIntent && !modal) void startTour('first-invoice');
    else if (route === 'payments' && modal === 'pay') void startTour('first-payment');
  }, [info, route, modal, state.activeTour?.id]);
  React.useEffect(() => {
    if (state.activeTour?.id === 'first-payment' && modal !== 'pay') void finishTour('dismissed');
  }, [info, route, modal, state.activeTour?.id]);
  React.useEffect(() => {
    const update = () => { if (state.authenticated) void refreshOnboarding(); };
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') update(); }, 30000);
    window.addEventListener('kowope-activity', update); window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); window.removeEventListener('kowope-activity', update); window.removeEventListener('focus', update); };
  }, []);
  return <><Help /><TourPopover /></>;
}
