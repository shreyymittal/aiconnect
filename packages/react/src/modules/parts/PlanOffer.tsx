// The chat's offer to subscribe, in place of the error, when the TensorPass account the visitor signed in
// with has no plan yet, or used the free answers of its week: the plans with their levels and monthly price as
// TensorPass sends them, and a button for each that opens TensorPass's billing page in a new tab. When the page
// regains focus, the subscription is read once; once it is active, the visitor's question goes out on its own.

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ConnectionState, PlanAccess, PlanOffer as Offer, PlanSubscription, WalletFailureCode,
} from '@tensorpass/aiconnect';
import { useAiConnect } from '../../AiConnectProvider.tsx';
import { useFocusHandoff } from '../useFocusHandoff.ts';
import { modelLabel } from './accountModel.ts';
import { openBillingPage } from './billingPage.ts';
import { priceText } from './planPrice.ts';

// The refusals of a TensorPass account without a plan: none at all, and its week's free answers used.
const NO_PLAN = new Set<WalletFailureCode>(['plan_inactive', 'free_week_used']);

// Whether a failed turn should offer TensorPass plans in place of the generic error.
export function offersPlan(refusal: WalletFailureCode | null, state: ConnectionState): boolean {
  return refusal !== null && NO_PLAN.has(refusal) && state.status === 'connected' && state.account === 'tensorpass';
}

type Plans = { kind: 'loading' } | { kind: 'ready'; plans: Offer[] } | { kind: 'failed' };

// The reads of one offer: `generation` counts its subscription reads, and `mount` counts the times the offer left the
// page or changed its access.
interface ReadCount {
  generation: number;
  mount: number;
}

// What a subscription answer does to the offer. An active plan sends the question once while the offer is on the
// page, whichever read reports it, since the visitor just paid. A plan still inactive shows only when it answers the
// newest read. No answer counts once the offer left the page, so New chat after a focus check does not resend the
// cleared question through the retry the offer closed over (#446).
export function takeSubscription(
  subscription: PlanSubscription,
  read: ReadCount,
  current: ReadCount,
): { kind: 'ready'; plans: Offer[] } | { kind: 'active' } | null {
  if (read.mount !== current.mount) {
    return null;
  }
  if (subscription.status === 'active') {
    return { kind: 'active' };
  }
  return read.generation === current.generation ? { kind: 'ready', plans: subscription.plans } : null;
}

// The plans, read when the card shows, and the question sent again, once, when the plan is active. A failed read
// shows only when it is the newest read of the offer still on the page.
function usePlans(access: PlanAccess | null, onActive: () => void) {
  const [plans, setPlans] = useState<Plans>(access ? { kind: 'loading' } : { kind: 'failed' });
  const activated = useRef(false);
  const latestOnActive = useRef(onActive);
  const counts = useRef<ReadCount>({ generation: 0, mount: 0 });
  useEffect(() => {
    latestOnActive.current = onActive;
  });
  const read = useCallback(() => {
    if (!access) {
      return;
    }
    const mine: ReadCount = { generation: ++counts.current.generation, mount: counts.current.mount };
    access.subscription().then((subscription) => {
      const next = takeSubscription(subscription, mine, counts.current);
      if (next?.kind === 'ready') {
        setPlans({ kind: 'ready', plans: next.plans });
      } else if (next?.kind === 'active' && !activated.current) {
        activated.current = true;
        latestOnActive.current();
      }
    }, () => {
      if (mine.generation === counts.current.generation && mine.mount === counts.current.mount) {
        setPlans({ kind: 'failed' });
      }
    });
  }, [access]);
  useEffect(() => {
    // The counts object stays the same for the offer's life, so the cleanup advances the one the reads compare with.
    const shared = counts.current;
    read();
    window.addEventListener('focus', read);
    return () => {
      shared.mount += 1;
      window.removeEventListener('focus', read);
    };
  }, [read]);
  return { plans, read };
}

function PlanRow({ offer, onChoose }: { offer: Offer; onChoose: () => void }) {
  const { locale, webMessages } = useAiConnect();
  const copy = webMessages.plan;
  return (
    <li className="aic-plan">
      <div className="aic-plan-copy">
        <p className="aic-plan-name">{offer.name}</p>
        <p className="aic-plan-levels">{offer.levels.map((level) => modelLabel(level, 'tensorpass')).join(', ')}</p>
      </div>
      {offer.price ? (
        <p className="aic-plan-price">{copy.perMonth.replace('{price}', priceText(offer.price, locale))}</p>
      ) : null}
      <button type="button" className="aic-button aic-plan-choose" onClick={onChoose}>
        {copy.choose.replace('{plan}', offer.name)}
      </button>
    </li>
  );
}

// `weekUsed` gives the offer the words of an account whose week of free answers is used.
export function PlanOffer({ onActive, weekUsed = false }: { onActive: () => void; weekUsed?: boolean }) {
  const { client, webMessages, moduleMessages } = useAiConnect();
  const [access] = useState(() => client.planAccess());
  const { plans, read } = usePlans(access, onActive);
  const [choice, setChoice] = useState<'none' | 'waiting' | 'failed'>('none');
  // Try again takes the failure away while the plans load, and the field gets the focus.
  const handoff = useFocusHandoff<HTMLButtonElement>();
  const copy = webMessages.plan;
  const choose = (plan: string) => {
    if (access) {
      openBillingPage(access, plan).then(() => setChoice('waiting'), () => setChoice('failed'));
    }
  };
  return (
    <div className="aic-plan-offer" role="status">
      <p className="aic-plan-title">{weekUsed ? copy.weekTitle : copy.title}</p>
      <p className="aic-plan-text">{choice === 'waiting' ? copy.waiting : weekUsed ? copy.weekText : copy.text}</p>
      {plans.kind === 'ready' ? (
        <ul className="aic-plans">
          {plans.plans.map((offer) => <PlanRow key={offer.id} offer={offer} onChoose={() => choose(offer.id)} />)}
        </ul>
      ) : null}
      {plans.kind === 'failed' || choice === 'failed' ? (
        <p className="aic-plan-text" role="alert">
          {copy.failed}{' '}
          <button ref={handoff} type="button" className="aic-text-button" onClick={() => {
            setChoice('none');
            read();
          }}>{moduleMessages.retry}</button>
        </p>
      ) : null}
    </div>
  );
}
