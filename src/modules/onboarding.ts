import { state } from './store.ts';
import { render } from '../ui/render.tsx';
import { onboardingTours, type TourId } from './onboardingTours.ts';

export const tourAvailable = (info: any, id: TourId) => Boolean(info?.platformTours?.enabled && info.platformTours.tours?.[id]);
export const anyTourAvailable = (info: any) => Boolean(info?.platformTours?.enabled && Object.values(info.platformTours.tours || {}).some(Boolean));

export async function refreshOnboarding() {
  try {
    const response = await fetch('/api/onboarding');
    if (response.ok && state.authenticated) {
      const next = await response.json();
      state.onboarding = next;
      if (state.activeTour && !tourAvailable(next, state.activeTour.id)) { state.activeTour = null; state.onboardingSuppressAuto = true; }
      if (!anyTourAvailable(next)) state.onboardingHelpOpen = false;
      render();
    }
  } catch { /* Onboarding must never prevent ordinary work. */ }
}

export async function saveOnboardingPreferences(values: Record<string, boolean>) {
  const response = await fetch('/api/onboarding/preferences', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) });
  if (!response.ok) return false;
  if (values.proactiveEnabled === false && state.activeTour && !state.activeTour.manual) await finishTour('dismissed');
  await refreshOnboarding();
  return true;
}

async function persistTour(id: TourId, status: string, currentStep: number) {
  const response = await fetch(`/api/onboarding/tours/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: onboardingTours[id].version, status, currentStep }) });
  return response.ok;
}

export async function startTour(id: TourId, manual = false) {
  const onboarding = state.onboarding;
  if (!onboarding || !tourAvailable(onboarding, id) || state.activeTour || state.onboardingStarting || (!manual && (!onboarding.eligible || !onboarding.proactiveEnabled || onboardingTours[id].activation === 'on-demand'))) return false;
  const previous = onboarding.tours.find((tour: any) => tour.tour_id === id);
  if (!manual && previous && previous.status !== 'in_progress') return false;
  const step = !manual && previous?.status === 'in_progress' ? Math.min(previous.current_step, onboardingTours[id].steps.length - 1) : 0;
  const route = state.currentRoute, modal = state.activeModal;
  state.onboardingStarting = true;
  try {
    if (!await persistTour(id, 'in_progress', step)) { await refreshOnboarding(); return false; }
    if (state.currentRoute !== route || state.activeModal !== modal || state.activeTour) return false;
    state.activeTour = { id, step, manual };
    state.onboardingHelpOpen = false;
    render();
    return true;
  } catch { return false; } finally { state.onboardingStarting = false; }
}

export async function moveTour(step: number) {
  const active = state.activeTour;
  if (!active) return;
  const bounded = Math.max(0, Math.min(step, onboardingTours[active.id as TourId].steps.length - 1));
  try { if (await persistTour(active.id, 'in_progress', bounded) && state.activeTour === active) { active.step = bounded; render(); } else await refreshOnboarding(); } catch { /* Retain the current step on failure. */ }
}

export async function finishTour(status: 'completed' | 'dismissed') {
  const active = state.activeTour;
  if (!active) return false;
  try {
    if (!await persistTour(active.id, status, active.step)) return false;
    state.activeTour = null;
    state.onboardingInvoiceIntent = false;
    state.onboardingSuppressAuto = true;
    await refreshOnboarding();
    render();
    return true;
  } catch { return false; /* Keep the control available for retry. */ }
}
