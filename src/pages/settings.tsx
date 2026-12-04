import { InvoiceNumberingCard } from '../components/InvoiceNumberingCard.tsx';
import React from 'react';
import { ConfirmationDialog } from '../components/ConfirmationDialog.tsx';
import { EmailTemplates } from './emailTemplates.tsx';
import { state } from '../modules/store.ts';
import { currencySigns, currencyNames } from '../modules/catalog.tsx';
import { renderPill } from '../modules/format.tsx';
import { addCur, delCur, runManualBackup, saveInvoiceNumbering, saveSecuritySettings, setDefaultCurrency } from '../actions/settings.ts';
import { changePassword, savePlatformUserManagement } from '../actions/auth.ts';
import { saveEmailTemplate } from '../actions/emailTemplates.ts';
import { clearSettingsDirty, discardSettingsChanges, markSettingsDirty } from '../modules/settingsChanges.ts';
import { go, render, toast } from '../ui/render.tsx';
import { OnboardingPreference, PlatformTourSettings } from '../components/Onboarding.tsx';

const saveSettingsChanges = async () => {
  const kind = state.settingsDirtyKind;
  let saved = false;
  if (kind === 'numbering') saved = await saveInvoiceNumbering();
  if (kind === 'templates') saved = await saveEmailTemplate();
  if (kind === 'password') saved = await changePassword();
  if (kind === 'security' || kind === 'backup') saved = await saveSecuritySettings();
  if (kind === 'user-management') saved = await savePlatformUserManagement();
  if (saved) clearSettingsDirty();
};

const SettingsChangesBar = () => state.settingsDirtyKind ? <div className="settings-changes-bar" role="status">
  <strong>You have unsaved changes</strong>
  <div>
    <button className="btn s" type="button" onClick={discardSettingsChanges}>Discard</button>
    <button className="btn" type="button" onClick={() => void saveSettingsChanges()}>Save changes</button>
  </div>
</div> : null;
function CurrenciesCard() {
  const [currencyToRemove, setCurrencyToRemove] = React.useState<string | null>(null);
  const [removingCurrency, setRemovingCurrency] = React.useState(false);
  const removeCurrency = async () => {
    if (!currencyToRemove) return;
    setRemovingCurrency(true);
    const removed = await delCur(currencyToRemove);
    setRemovingCurrency(false);
    if (removed) setCurrencyToRemove(null);
  };
  return <>
  <section data-tour="currency-list" className="card settings-content-card currency-settings-card">
    <div className="settings-content-heading">
      <div>
        <h2>Currencies</h2>
        <p>Choose from these on any invoice. The default is pre-selected on new invoices.</p>
      </div>
      <button data-tour="currency-add" className="btn s" onClick={() => { state.activeModal = 'cur'; render(); }}>
        + Add currency
      </button>
    </div>
    <div className="settings-currency-list">
      {Object.keys(currencySigns).map(currencyCode => (
        <div className="settings-currency-row" key={currencyCode}>
          <strong>{currencyCode}</strong>
          <span>{currencyNames[currencyCode] || '—'}</span>
          <span>{currencySigns[currencyCode]}</span>
          <span className="mut">{currencySigns[currencyCode]}1,250.00</span>
          <div className="settings-currency-actions">
            {currencyCode === state.defaultCurrency ? renderPill('Default', 'Active') : (
              <>
                <button className="btn s sm" onClick={() => setDefaultCurrency(String(currencyCode))}>
                  Make default
                </button>
                <button className="btn s sm settings-remove-button" onClick={() => setCurrencyToRemove(String(currencyCode))}>
                  Remove
                </button>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  </section>
  <ConfirmationDialog
    open={Boolean(currencyToRemove)}
    onOpenChange={open => {
      if (!open) setCurrencyToRemove(null);
    }}
    title={`Remove ${currencyToRemove || 'currency'}?`}
    description="This removes the currency from future invoice choices."
    details={[
      'Existing invoices retain their stored currency code and amounts.',
      'Your other currencies and their defaults are unchanged.'
    ]}
    confirmWord="DELETE"
    actionLabel="Remove currency"
    busy={removingCurrency}
    onConfirm={removeCurrency}
  />
</>;
}
export const curCard = () => <CurrenciesCard />;
export const invoiceNumberingCard = () => <InvoiceNumberingCard />;
type SettingsSection = 'businesses' | 'numbering' | 'currencies' | 'templates' | 'security' | 'backups' | 'guided-tours';
function SettingsPrototype({ businessCards, accountCard, policyCard, userCard, backupCard, backupNowCard }: Record<string, React.ReactNode>) {
  const owner = state.authUserRole === 'owner';
  const sections: { group: string; items: { id: SettingsSection; label: string; ownerOnly?: boolean; badge?: string }[] }[] = [
    { group: 'Business and invoicing', items: [{ id: 'businesses', label: 'Businesses' }, { id: 'numbering', label: 'Invoice numbering' }, { id: 'currencies', label: 'Currencies' }] },
    { group: 'Communication', items: [{ id: 'templates', label: 'Email templates', badge: owner ? 'Platform' : undefined }] },
    { group: 'Platform', items: [{ id: 'guided-tours', label: 'Guided tours', ownerOnly: true, badge: 'Owner' }] },
    { group: 'Security and data', items: [{ id: 'security', label: 'Password and security' }, { id: 'backups', label: 'Backups', ownerOnly: true, badge: 'Owner' }] },
  ];
  const visibleItems = sections.flatMap(section => section.items).filter(item => !item.ownerOnly || owner);
  const activeSection: SettingsSection = visibleItems.some(item => item.id === state.settingsSection) ? state.settingsSection : 'businesses';
  const switchSection = (section: SettingsSection) => {
    if (state.settingsDirtyKind && activeSection !== section) {
      toast('Save or discard your changes before switching settings sections.');
      return;
    }
    state.settingsSection = section;
    render();
  };
  const addBusiness = () => { state.businessLogoDraft = undefined; state.activeModal = 'biz'; state.be = -1; render(); };
  const content: Record<SettingsSection, React.ReactNode> = {
    businesses: <section className="settings-business-section">
      <div className="settings-content-heading">
        <div>
        <h2>Businesses</h2><p>Pick any saved business when you create an invoice.</p>
        </div>
        <button className="btn" onClick={addBusiness}>+ Add business</button>
      </div>
      <div className="settings-business-list">{businessCards}</div>
    </section>,
    numbering: <React.Fragment key={state.settingsDiscardVersion}>{invoiceNumberingCard()}</React.Fragment>,
    currencies: curCard(),
    templates: <section key={state.settingsDiscardVersion} className="settings-single-column"><EmailTemplates embedded /></section>,
    security: <div key={state.settingsDiscardVersion} className="settings-security-layout"><div className="settings-security-top">{accountCard}{policyCard}</div>{userCard}<OnboardingPreference /></div>,
    backups: <section key={state.settingsDiscardVersion} className="card settings-backups-card">{backupNowCard}{backupCard}</section>,
    'guided-tours': <PlatformTourSettings />,
  };
  return <div className="settings-page settings-prototype-page">
    <header className="settings-prototype-header">
      <h1>Settings</h1>
      <p>Your businesses, invoice defaults, email templates and account controls.</p>
    </header>
    <nav className="settings-prototype-nav" aria-label="Settings sections">{sections.filter(section => section.items.some(item => !item.ownerOnly || owner)).map(section =>
      <section key={section.group} className="settings-nav-group">
        <h2>{section.group}</h2>
        {section.items.filter(item => !item.ownerOnly || owner).map(item =>
          <button key={item.id} type="button" className={activeSection === item.id ? 'active' : ''} onClick={() => switchSection(item.id)}>
            <span>{item.label}</span>
            {item.badge && <span className="settings-nav-badge">{item.badge}</span>}
          </button>)}
      </section>)}
    </nav>
    <main className="settings-prototype-content">{content[activeSection]}</main>
    <SettingsChangesBar />
  </div>;
}
export function settings() {
  const security = state.authUserRole === 'owner' && state.securitySettings ? state.securitySettings : null;
  const passwordPolicy = security?.password || null;
  const backupSettings = security?.backup || {
    enabled: false,
    recipient_email: '',
    interval_days: 14,
  };
  const leaveSettings = route => {
    if (state.settingsDirtyKind) {
      toast('Save or discard your changes before leaving settings.');
      return;
    }
    go(route);
  };
  const accountCard =
  <section className="card settings-card c4">
    <h3>Change password</h3>
  <p className="settings-sub">Update the password for your own login.</p>
  <label className="fl">Current password</label>
  <input id="current-password" type="password" autoComplete="current-password" onChange={() => markSettingsDirty('password')} />
  <label className="fl">New password</label>
  <input id="new-password" type="password" autoComplete="new-password" placeholder="At least 12 characters" onChange={() => markSettingsDirty('password')} />
  <div className="settings-footer">
    <button className="btn" onClick={event => {
      void changePassword().then(saved => { if (saved) clearSettingsDirty(); });
    }}>
      Update password
    </button>
  </div>
</section>;
  const policyCard = passwordPolicy ? <section className="card settings-card c4">
    <h3>Password & reset policy</h3>
    <p className="settings-sub">Applies to every user on the platform.</p>
  <div className="settings-fields two">
    <label className="fl">Reset link expires (min)<input id="reset-expiry" type="number" min="5" max="1440" defaultValue={passwordPolicy.reset_token_minutes} onChange={() => markSettingsDirty('security')} /></label>
    <label className="fl">Minimum length<input id="password-min-length" type="number" min="8" max="128" defaultValue={passwordPolicy.password_min_length} onChange={() => markSettingsDirty('security')} /></label>
  </div>
  <div className="settings-checks">{[['uppercase', 'an uppercase letter'], ['lowercase', 'a lowercase letter'], ['number', 'a number'], ['symbol', 'a symbol']].map(([key, label]) => <label key={key} className="settings-switch-row">
      <span>Require {label}</span><input role="switch" id={`password-${key}`} type="checkbox" defaultChecked={Boolean(passwordPolicy[`require_${key}`])} onChange={() => markSettingsDirty('security')} /></label>)}</div>
      <div className="settings-footer">
        <button className="btn" onClick={event => {
        void saveSecuritySettings().then(saved => { if (saved) clearSettingsDirty(); });
      }}>Save platform policy</button></div></section> : '';
  const userCard = state.authUserRole === 'owner' ? <section className="card settings-card c4">
    <h3>User management</h3>
    <p className="settings-sub">Control account creation and the default number of business profiles ordinary users can create.</p>
    <label className="settings-switch-row settings-enabled-toggle">
      <span>Enable user account creation</span><input role="switch" id="allow-signup" type="checkbox" defaultChecked={Boolean(state.allowSignup)} onChange={() => markSettingsDirty('user-management')} />
    </label>
    <label className="fl">Default business profiles per user<input id="max-business-profiles-per-user" type="number" min="1" max="200" defaultValue={state.platformUserManagement?.maxBusinessProfilesPerUser || 3} onChange={() => markSettingsDirty('user-management')} /></label>
    <div className="settings-management-actions">
    <button className="btn s sm" onClick={event => {
        void savePlatformUserManagement().then(saved => { if (saved) clearSettingsDirty(); });
      }}>Save account settings</button><button className="btn s" onClick={event => {
      leaveSettings('users');
    }}>Manage platform users</button><button className="btn s" onClick={event => {
      leaveSettings('organization');
    }}>Manage organization</button></div></section> : '';
  const backupCard = security ? <section className="settings-backup-schedule"><div className="settings-head">
    <div>
      <h3>Scheduled invoice backup</h3>
      <p className="settings-sub">Encrypted ZIP backups are emailed automatically on a schedule.</p>
    </div>
    <label className="settings-switch-row settings-enabled-toggle">
      <span className="settings-visually-hidden">Scheduled backup</span><input role="switch" id="backup-enabled" type="checkbox" defaultChecked={Boolean(backupSettings.enabled)} onChange={() => markSettingsDirty('backup')} />
      </label></div><div className="settings-fields" style={{
      "gridTemplateColumns": "2fr 1fr auto",
      "alignItems": "end"
  }}><label className="fl">Backup email<input id="backup-email" type="email" defaultValue={backupSettings.recipient_email} onChange={() => markSettingsDirty('backup')} /></label><label className="fl">Repeat every (days)<input id="backup-interval" type="number" min="1" max="365" defaultValue={backupSettings.interval_days} onChange={() => markSettingsDirty('backup')} /></label><button className="btn" onClick={event => {
        void saveSecuritySettings().then(saved => { if (saved) clearSettingsDirty(); });
      }}>Save schedule</button></div></section> : '';
  const backupNowCard = <section className="settings-backup-now"><div className="settings-head"><div><h3>Data backup</h3><p className="settings-sub">Send an encrypted ZIP backup of this business to its business email now.</p></div><button className="btn s sm" onClick={event => {
        runManualBackup();
      }}>Back up now</button></div></section>;
  const businessCards = state.businessProfiles.map((businessProfile, businessIndex) => {
    const nameParts = (businessProfile.n || 'Business').trim().split(/\s+/);
    const initials = nameParts.length > 1 ? `${nameParts[0][0]}${nameParts[nameParts.length - 1][0]}` : nameParts[0].slice(0, 2);
    const addressLines = (businessProfile.a || '').split('\n').map((line, lineIndex) => <span key={lineIndex}>{line}<br /></span>); 
    return <section key={businessProfile.id || businessIndex} className="card settings-card c4 settings-business-profile">
      <div className="settings-head">
        <div className="row">
          <div className="settings-avatar">{initials.toUpperCase()}</div>
          <div>
            <h3>{businessProfile.n}</h3>{businessIndex === 0 ? renderPill('Default', 'Active') : ''}
          </div>
        </div><button className="btn s sm" onClick={event => {
          state.businessLogoDraft = undefined;
          state.activeModal = 'biz';
          state.be = businessIndex;
          render();
        }}>Edit</button></div>
        <div className="settings-address">{addressLines}{businessProfile.e || ''}<br />{businessProfile.p || ''}</div>
        {businessIndex !== 0 && <button className="btn s sm settings-make-default" type="button" onClick={() => {
          state.businessProfiles.splice(businessIndex, 1);
          state.businessProfiles.unshift(businessProfile);
          state.numberingBusinessProfileId = businessProfile.id ?? null;
          state.numberingBusinessIndex = 0;
          toast('Default business changed for this session.');
          render();
        }}>Make default</button>}</section>;
  });
  return <SettingsPrototype businessCards={businessCards} accountCard={accountCard} policyCard={policyCard} userCard={userCard} backupCard={backupCard} backupNowCard={backupNowCard} />;
}
