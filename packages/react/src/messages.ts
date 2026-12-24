// The copy of the connect window and of the interface modules, with what reads it: the step after a
// connection that did not go through. The copy of each language lives in pickerMessages.ts,
// moduleMessages.ts and failures/, whose failureText words an answer that failed.

import { BROWSER_NAMES } from '@tensorpass/aiconnect';
import type { VisitorBrowser, WalletFailureCode, WalletHost, WalletRefusal } from '@tensorpass/aiconnect';
import { failureText, walletNameOf } from './failures/failureMessages.ts';
import type { FailureContext } from './failures/failureMessages.ts';
import type { PickerMessages, RefusalStep } from './pickerMessages.ts';

export { builtInFailureMessages, failureCopyOf, failureText } from './failures/failureMessages.ts';
export type { FailureContext, FailureMessages } from './failures/failureMessages.ts';
export { builtInModuleMessages } from './moduleMessages.ts';
export type { ModuleMessages } from './moduleMessages.ts';
export { builtInMessages } from './pickerMessages.ts';
export type { AndroidMessages, Locale, PhoneMessages, PickerMessages, RefusalStep } from './pickerMessages.ts';

// The visitor's browser by its name in Latin script, or `undefined` for a browser the wallet does not name.
function browserName(browser: VisitorBrowser): string | undefined {
  return browser === 'other' ? undefined : BROWSER_NAMES[browser];
}

// The words of the install button: "Add to" the visitor's browser, or the general words for a browser the
// wallet does not name.
export function installLabel(messages: PickerMessages, browser: VisitorBrowser): string {
  const name = browserName(browser);
  return name ? messages.addToBrowser(name) : messages.installButton;
}

// The text of the install step, which names the visitor's browser where the wallet knows it.
export function installText(messages: PickerMessages, browser: VisitorBrowser): string {
  return messages.installText(browserName(browser));
}

// The line under the install button for a visitor who may have the wallet already: in Safari, which runs
// an extension only on the sites the visitor allowed, the way to allow it on every website. Any other
// browser runs the wallet everywhere once it is added, and has no such line.
export function alreadyAddedLine(messages: PickerMessages, browser: VisitorBrowser): string | undefined {
  return browser === 'safari' ? messages.safariAlreadyAdded : undefined;
}

// The words of the steps around a wallet that answers: looking for it, connecting it and waiting for it.
export type WalletWords = Pick<
  PickerMessages, 'checking' | 'connectTitle' | 'connectText' | 'connectButton' | 'waitingTitle' | 'waitingText'
>;

// Those words with the name of the wallet the visitor uses, from where it runs (`walletNameOf`).
export function walletWords(messages: PickerMessages, host: WalletHost | null): WalletWords {
  const wallet = walletNameOf(host);
  const named = (line: string) => line.replaceAll('{wallet}', wallet);
  return {
    checking: named(messages.checking),
    connectTitle: named(messages.connectTitle),
    connectText: named(messages.connectText),
    connectButton: named(messages.connectButton),
    waitingTitle: named(messages.waitingTitle),
    waitingText: named(messages.waitingText),
  };
}

// The step a connection in error shows: the words for the reason the wallet gave, or the line of the failure's
// code under the general title, with the name of the wallet the visitor uses.
export function refusalStep(
  state: { message: string; reason?: WalletRefusal; code?: WalletFailureCode },
  messages: PickerMessages,
  failure: FailureContext,
): RefusalStep {
  const wallet = walletNameOf(failure.host);
  const named = (step: RefusalStep): RefusalStep => ({
    title: step.title.replaceAll('{wallet}', wallet),
    text: step.text.replaceAll('{wallet}', wallet),
    action: step.action.replaceAll('{wallet}', wallet),
  });
  return state.reason
    ? named(messages.refusals[state.reason])
    : { ...named(messages.refusals.failed), text: failureText(state, failure) };
}
