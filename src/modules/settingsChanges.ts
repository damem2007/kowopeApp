import { state } from './store.ts';
import { render } from '../ui/render.tsx';

export type SettingsDirtyKind = 'numbering' | 'templates' | 'password' | 'security' | 'backup' | 'user-management';

export const markSettingsDirty = (kind: SettingsDirtyKind) => {
  if (state.settingsDirtyKind !== kind) {
    if (kind === 'templates' && !state.settingsTemplateSnapshot) {
      state.settingsTemplateSnapshot = (state.emailTemplates || []).map(template => ({ ...template }));
    }
    state.settingsDirtyKind = kind;
  }
  render();
};

export const clearSettingsDirty = () => {
  state.settingsDirtyKind = null;
  state.settingsTemplateSnapshot = null;
  render();
};

export const discardSettingsChanges = () => {
  if (state.settingsDirtyKind === 'templates' && state.settingsTemplateSnapshot) {
    state.emailTemplates = state.settingsTemplateSnapshot.map(template => ({ ...template }));
    state.emailTemplatePreview = null;
  }
  state.settingsDirtyKind = null;
  state.settingsTemplateSnapshot = null;
  state.settingsDiscardVersion = (state.settingsDiscardVersion || 0) + 1;
  render();
};
