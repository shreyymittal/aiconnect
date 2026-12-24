// The words a site shows the visitor for a failure, in the page's language, from the failure's code
// (failures.ts of the core). Each line says what happened and what to do, with `{account}` for the account that
// answers and `{wallet}` for the wallet the visitor uses: AI Wallet in a browser with the extension, TensorPass
// in the app's browser and in a browser the app answers on the same phone. The app on the phone and an account
// signed in on the page, with no wallet, have lines of their own where the next step differs. A failure
// without a code gets the general line, since its own message is written for the site's developer.

import { failureCodeOf } from '@tensorpass/aiconnect';
import type { WalletFailureCode, WalletHost } from '@tensorpass/aiconnect';
import type { Locale } from '../pickerMessages.ts';
import { arFailures } from './ar.ts';
import { enFailures } from './en.ts';
import { frFailures } from './fr.ts';
import { heFailures } from './he.ts';
import { zhFailures } from './zh.ts';

export interface FailureMessages {
  codes: Record<WalletFailureCode, string>;
  // Where the TensorPass app answers a page in another browser of the same phone.
  local: Partial<Record<WalletFailureCode, string>>;
  // Where an account signed in on the page answers, with no wallet. OpenRouter is the one such account that sells
  // credit, so the line of `account_no_credit` gives the address of its credits page.
  web: Partial<Record<WalletFailureCode, string>>;
  // A failure without a code.
  generic: string;
}

export const builtInFailureMessages: Record<Locale, FailureMessages> = {
  en: enFailures,
  fr: frFailures,
  he: heFailures,
  ar: arFailures,
  zh: zhFailures,
};

// A site's own failure words laid over the built in words of the page's language, so a code its `codes` leave out
// gets the built in line, where failureText would otherwise read an undefined line and throw. A site that wrote its
// words for an earlier version lacks the codes added since, such as the free answers' of 0.1.25. The site's own
// `local`, `web` and `generic` stay as it set them.
export function failureCopyOf(locale: Locale, own: FailureMessages): FailureMessages {
  const builtIn = builtInFailureMessages[locale];
  return { ...builtIn, ...own, codes: { ...builtIn.codes, ...own.codes } };
}

// Who answered the request that failed: the wallet's host, or none for an account signed in on the page.
export interface FailureContext {
  account: string;
  host: WalletHost | null;
  messages: FailureMessages;
}

/** The name of the wallet the visitor uses, as the site names it to them. */
export function walletNameOf(host: WalletHost | null): string {
  return host === 'app' || host === 'local' ? 'TensorPass' : 'AI Wallet';
}

function lineOf(code: WalletFailureCode, { host, messages }: FailureContext): string {
  const own = host === null ? messages.web[code] : host === 'local' ? messages.local[code] : undefined;
  return own ?? messages.codes[code];
}

/** The visitor's words for a failure. */
export function failureText(error: unknown, context: FailureContext): string {
  const code = failureCodeOf(error);
  const line = code ? lineOf(code, context) : context.messages.generic;
  return line.replaceAll('{account}', context.account).replaceAll('{wallet}', walletNameOf(context.host));
}
