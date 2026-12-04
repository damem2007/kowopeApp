export type TourId = 'first-login' | 'first-invoice' | 'first-payment' | 'recurring' | 'multi-currency';
export type TourStep = { title: string; description: string; target: string; route: string; placement?: 'top' | 'bottom' };
export type TourDefinition = { id: TourId; version: number; activation: 'automatic' | 'contextual' | 'on-demand'; audience: 'new' | 'all'; label: string; steps: TourStep[] };

// Targets use stable data-tour attributes and are resolved only after rendering.
export const onboardingTours: Record<TourId, TourDefinition> = {
  'first-login': { id: 'first-login', version: 1, activation: 'automatic', audience: 'new', label: 'Getting started', steps: [
    { title: 'Your business at a glance', description: 'Monitor your business performance through your financial summary.', target: 'overview-summary', route: 'overview' },
    { title: 'Stay on top of payments', description: 'Track outstanding balances and identify invoices requiring attention.', target: 'overview-outstanding', route: 'overview' },
    { title: 'Create your first invoice', description: 'Get started by creating a professional invoice for your client.', target: 'overview-create-invoice', route: 'overview' },
  ] },
  'first-invoice': { id: 'first-invoice', version: 1, activation: 'contextual', audience: 'new', label: 'Create an invoice', steps: [
    { title: 'Select your client', description: 'Choose an existing client or add a new one.', target: 'invoice-client', route: 'new' },
    { title: 'Add invoice items', description: 'Add the products or services you want to bill for.', target: 'invoice-items', route: 'new' },
    { title: 'Configure your invoice', description: 'Set your currency, payment terms, taxes and discounts.', target: 'invoice-configuration', route: 'new' },
    { title: 'Preview your invoice', description: 'Review how your invoice will appear to your client.', target: 'invoice-preview', route: 'new' },
    { title: 'Save or send', description: 'Save your invoice as a draft or send it directly to your client.', target: 'invoice-save', route: 'new' },
  ] },
  'first-payment': { id: 'first-payment', version: 1, activation: 'contextual', audience: 'new', label: 'Record a payment', steps: [
    { title: 'Record a payment', description: 'Choose the invoice that has been paid.', target: 'payment-invoice', route: 'payments' },
    { title: 'Enter payment details', description: 'Select the payment method before recording the payment.', target: 'payment-method', route: 'payments' },
    { title: 'Track your outstanding balance', description: 'After recording, review the invoice status and balance.', target: 'payment-confirm', route: 'payments' },
  ] },
  recurring: { id: 'recurring', version: 1, activation: 'on-demand', audience: 'all', label: 'Recurring invoices', steps: [
    { title: 'Automate your billing', description: 'Set up recurring invoices for ongoing client services.', target: 'recurring-entry', route: 'invoices' },
    { title: 'Configure billing frequency', description: 'Choose how often invoices should be generated.', target: 'recurring-frequency', route: 'svc' },
    { title: 'Choose your delivery method', description: 'Automatically send invoices or generate drafts for review.', target: 'recurring-delivery', route: 'svc' },
    { title: 'Manage recurring billing', description: 'Monitor, pause, resume or cancel recurring billing schedules.', target: 'recurring-list', route: 'invoices' },
  ] },
  'multi-currency': { id: 'multi-currency', version: 1, activation: 'on-demand', audience: 'all', label: 'Multi-currency', steps: [
    { title: 'Set your default currency', description: 'Choose the default currency for your business.', target: 'currency-list', route: 'settings' },
    { title: 'Add additional currencies', description: 'Add currencies relevant to your business and clients.', target: 'currency-add', route: 'settings' },
    { title: 'Invoice in your preferred currency', description: 'Select the currency when creating an invoice.', target: 'invoice-currency', route: 'new' },
  ] },
};
