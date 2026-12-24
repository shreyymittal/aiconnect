// What the modules playground shows, kept in the page's address so a link opens the same view:
// `?module=` picks the form, `lang=` the language, `theme=` light or dark, `approval=` the mode of tool approval for
// the shop's order tool (Ask unless it says otherwise), `attachments` turns on the files and the voice of a
// question, `factor=` adds the shop's refund behind a passkey or an authenticator code and its deletion behind the
// store manager, and `cosign=` sets how many seconds a request waits for the manager, 24 hours when left out.

import type { ApprovalMode, Locale } from '@tensorpass/aiconnect-react';

export const FORMS = [
  { id: 'panel', label: 'Side panel' },
  { id: 'popup', label: 'Popup' },
  { id: 'inline', label: 'Inline' },
  { id: 'page', label: 'Full page' },
  { id: 'search', label: 'Search bar' },
] as const;

export const LANGUAGES: { id: Locale; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'fr', label: 'Français' },
  { id: 'he', label: 'עברית' },
  { id: 'ar', label: 'العربية' },
  { id: 'zh', label: '中文' },
];

export const THEMES = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
] as const;

export const APPROVAL_MODES: { id: ApprovalMode; label: string }[] = [
  { id: 'ask', label: 'Ask' },
  { id: 'auto', label: 'Auto' },
  { id: 'trust', label: 'Trust' },
];

export const SECOND_FACTORS = [
  { id: 'none', label: 'None' },
  { id: 'passkey', label: 'Passkey' },
  { id: 'code', label: 'Code' },
] as const;

export type Form = (typeof FORMS)[number]['id'];
export type SecondFactor = (typeof SECOND_FACTORS)[number]['id'];
export type Theme = (typeof THEMES)[number]['id'];

export interface PlaygroundSettings {
  form: Form;
  lang: Locale;
  theme: Theme;
  approval: ApprovalMode;
  attachments: boolean;
  factor: SecondFactor;
  // How long a request waits for the store manager, in seconds.
  cosignSeconds?: number;
}

function pick<T extends string>(value: string | null, choices: readonly { id: T }[]): T {
  return choices.find((choice) => choice.id === value)?.id ?? choices[0].id;
}

export function isPlayground(search: string): boolean {
  return new URLSearchParams(search).has('module');
}

export function readSettings(search: string): PlaygroundSettings {
  const params = new URLSearchParams(search);
  return {
    form: pick(params.get('module'), FORMS),
    lang: pick(params.get('lang'), LANGUAGES),
    theme: pick(params.get('theme'), THEMES),
    approval: pick(params.get('approval'), APPROVAL_MODES),
    attachments: params.has('attachments'),
    factor: pick(params.get('factor'), SECOND_FACTORS),
    ...(Number(params.get('cosign')) > 0 ? { cosignSeconds: Number(params.get('cosign')) } : {}),
  };
}

// The seven parameters the playground writes. A change of setting rewrites these alone and keeps the address's
// others, such as the siteKey, devId and freeAnswers that main.tsx reads when the page loads, so a reload builds the
// same client (#867).
const SETTING_NAMES = ['module', 'lang', 'theme', 'approval', 'attachments', 'factor', 'cosign'];

export function settingsSearch(settings: PlaygroundSettings, search: string): string {
  const { form, lang, theme, approval, attachments, factor, cosignSeconds } = settings;
  const params = new URLSearchParams({
    module: form, lang, theme, approval, ...(attachments ? { attachments: '1' } : {}),
    ...(factor === 'none' ? {} : { factor }), ...(cosignSeconds ? { cosign: String(cosignSeconds) } : {}),
  });
  for (const [name, value] of new URLSearchParams(search)) {
    if (!SETTING_NAMES.includes(name)) {
      params.append(name, value);
    }
  }
  return `?${params}`;
}
