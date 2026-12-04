// r50: the card box of every card form, for the processor in use. Stripe: Stripe.js and its Payment Element (stripe-js.ts).
// Helcim: HelcimPay.js (secure.helcim.app), whose card form opens in Helcim's own modal when the person presses Pay; the
// card number never touches our pages either way. Both are given the same shape (elements, create, mount, confirmPayment,
// confirmSetup), so the forms change only the line that loads it. The Helcim modal's answer is checked on our server
// (/api/payments/helcim/confirm) before the form goes on; a declined card gets a new checkout session for the next try.
import { loadStripe } from '@/lib/stripe-js';
import { readDropInToken, type DropInToken } from '@/integrations/payments/airwallex-token';

type Confirmed = { error?: { message?: string }; paymentIntent?: { id: string; status: string }; setupIntent?: { id: string; status: string } };
interface HelcimElements { __helcim: true; token: string }
export interface CardJs {
  elements(o: { clientSecret: string; appearance?: unknown }): { create(type: 'payment', o?: unknown): { mount(el: HTMLElement): void; destroy(): void } };
  confirmPayment(o: { elements: unknown; redirect: 'if_required'; confirmParams: Record<string, unknown> }): Promise<Confirmed>;
  confirmSetup(o: { elements: unknown; redirect: 'if_required'; confirmParams: Record<string, unknown> }): Promise<Confirmed>;
  /** Stripe.js only: the brand before charging (Helcim: the server checks it after) */
  createPaymentMethod?(o: { elements: unknown; params?: Record<string, unknown> }): Promise<{ error?: { message?: string }; paymentMethod?: { card?: { brand?: string } } }>;
}

interface AwxElement { mount(id: string | HTMLElement): void; unmount?(): void; destroy?(): void; on(e: string, h: (ev: { detail?: Record<string, unknown> }) => void): void }
declare global {
  interface Window { AirwallexComponentsSDK?: { init(o: Record<string, unknown>): Promise<unknown>; createElement(type: 'dropIn', o: Record<string, unknown>): Promise<AwxElement> } }
}
declare global {
  interface Window { appendHelcimPayIframe?: (checkoutToken: string, allowExit?: boolean) => void; removeHelcimPayIframe?: () => void }
}

const HELCIM_JS = 'https://secure.helcim.app/helcim-pay/services/start.js';
let helcimLoading: Promise<void> | null = null;
function loadHelcimScript(): Promise<void> {
  if (window.appendHelcimPayIframe) return Promise.resolve();
  helcimLoading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = HELCIM_JS;
    s.onload = () => (window.appendHelcimPayIframe ? resolve() : reject(new Error('Helcim did not load')));
    s.onerror = () => { helcimLoading = null; reject(new Error('Helcim did not load')); };
    document.head.appendChild(s);
  });
  return helcimLoading;
}

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; id?: string; status?: string; checkoutToken?: string | null; error?: string }> {
  const r = await fetch('/api/payments/helcim/confirm', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
  return (await r.json().catch(() => ({ ok: false }))) as { ok: boolean; id?: string; status?: string; checkoutToken?: string | null; error?: string };
}

/** Opens the Helcim modal for this checkout session and waits for its answer. */
function openModal(token: string): Promise<{ status: 'SUCCESS' | 'ABORTED' | 'HIDE'; message: unknown }> {
  return new Promise((resolve) => {
    const name = `helcim-pay-js-${token}`;
    const on = (e: MessageEvent) => {
      if (e.origin !== 'https://secure.helcim.app') return;
      const d = e.data as { eventName?: string; eventStatus?: string; eventMessage?: unknown } | null;
      if (!d || d.eventName !== name) return;
      if (d.eventStatus === 'SUCCESS' || d.eventStatus === 'ABORTED' || d.eventStatus === 'HIDE') {
        window.removeEventListener('message', on);
        resolve({ status: d.eventStatus, message: d.eventMessage });
      }
    };
    window.addEventListener('message', on);
    window.appendHelcimPayIframe!(token, true);
  });
}

function helcimJs(): CardJs {
  const confirm = async (o: { elements: unknown }, setup: boolean): Promise<Confirmed> => {
    const el = o.elements as HelcimElements;
    await loadHelcimScript();
    const answer = await openModal(el.token);
    window.removeHelcimPayIframe?.();
    if (answer.status === 'SUCCESS') {
      const r = await post({ checkoutToken: el.token, message: answer.message });
      if (!r.ok || !r.id) return { error: { message: r.error ?? 'We could not confirm the card yet. Wait a moment and reload the page: you are never charged twice.' } };
      return setup ? { setupIntent: { id: r.id, status: r.status ?? 'succeeded' } } : { paymentIntent: { id: r.id, status: r.status ?? 'succeeded' } };
    }
    if (answer.status === 'ABORTED') {
      // Helcim's session is used up by a declined card: the next try gets a new one
      const r = await post({ checkoutToken: el.token, renew: true }).catch(() => null);
      if (r?.checkoutToken) el.token = r.checkoutToken;
      return { error: { message: typeof answer.message === 'string' && answer.message.length < 160 ? `Your card was declined: ${answer.message}` : 'Your card was declined. Try again, or use another card.' } };
    }
    return { error: { message: 'The card window was closed. Nothing was charged.' } };
  };
  return {
    elements: ({ clientSecret }) => {
      const el: HelcimElements = { __helcim: true, token: clientSecret };
      return Object.assign(el, {
        create: () => ({
          mount(node: HTMLElement) {
            node.replaceChildren();
            const p = document.createElement('p');
            p.className = 'small muted';
            p.dataset.testid = 'helcim-card';
            p.textContent = 'Your card details open in Helcim\'s secure window when you press the button. CarmaCars never sees your card number.';
            node.appendChild(p);
            void loadHelcimScript().catch(() => undefined);
          },
          destroy() { /* nothing mounted in a frame */ }
        })
      });
    },
    confirmPayment: (o) => confirm(o, false),
    confirmSetup: (o) => confirm(o, true)
  };
}

// REQ-741: Airwallex's Drop-in element (Airwallex.js, static.airwallex.com): card, Apple Pay and Google Pay in Airwallex's
// own frames, in a dialog that opens when the person presses Pay (as Helcim's modal did), so every card form keeps its own
// button and finish step. The form gets the Drop-in's answer; the server reads the payment again from Airwallex.
const AIRWALLEX_JS = 'https://static.airwallex.com/components/sdk/v1/index.js';
let awxLoading: Promise<void> | null = null;
let awxEnv: string | null = null;
function loadAirwallex(env: DropInToken['env']): Promise<void> {
  awxLoading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = AIRWALLEX_JS;
    s.onload = () => (window.AirwallexComponentsSDK ? resolve() : reject(new Error('Airwallex did not load')));
    s.onerror = () => { awxLoading = null; reject(new Error('Airwallex did not load')); };
    document.head.appendChild(s);
  });
  return awxLoading.then(async () => {
    if (awxEnv === env) return;
    await window.AirwallexComponentsSDK!.init({ env, enabledElements: ['payments'], locale: 'en' });
    awxEnv = env;
  });
}

interface AwxBox { __airwallex: true; token: string; wallets: boolean }
function airwallexJs(): CardJs {
  const confirm = async (o: { elements: unknown }, setup: boolean): Promise<Confirmed> => {
    const box = o.elements as AwxBox;
    const t = readDropInToken(box.token);
    if (!t) return { error: { message: 'The payment form is out of date. Reload the page: nothing was charged.' } };
    await loadAirwallex(t.env);
    const dialog = document.createElement('dialog');
    dialog.className = 'modal modal--sheet';
    dialog.setAttribute('aria-labelledby', 'awx-pay-h');
    dialog.dataset.testid = 'airwallex-dialog';
    const head = document.createElement('div');
    head.className = 'modal__head';
    const h = document.createElement('h2');
    h.className = 'd4';
    h.id = 'awx-pay-h';
    h.textContent = 'Pay securely';
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'modal__close';
    close.setAttribute('aria-label', 'Close');
    close.textContent = '×';
    head.append(h, close);
    const body = document.createElement('div');
    body.className = 'modal__body';
    const note = document.createElement('p');
    note.className = 'small muted';
    note.textContent = 'Card, Apple Pay or Google Pay, in Airwallex\'s secure form. CarmaCars never sees your card number.';
    const mount = document.createElement('div');
    mount.id = `awx-dropin-${t.intent}`;
    body.append(note, mount);
    dialog.append(head, body);
    document.body.appendChild(dialog);
    dialog.showModal();
    const consent = t.save && t.customer ? { customer_id: t.customer, payment_consent: { next_triggered_by: 'merchant', merchant_trigger_reason: 'unscheduled' } } : {};
    let el: AwxElement | null = null;
    const result = await new Promise<Confirmed>((resolve) => {
      let done = false;
      const finish = (r: Confirmed) => { if (done) return; done = true; resolve(r); };
      close.onclick = () => finish({ error: { message: 'The payment window was closed. Nothing was charged.' } });
      dialog.addEventListener('cancel', (e) => { e.preventDefault(); finish({ error: { message: 'The payment window was closed. Nothing was charged.' } }); });
      window.AirwallexComponentsSDK!.createElement('dropIn', {
        intent_id: t.intent, client_secret: t.secret, currency: t.currency, ...consent,
        autoCapture: t.mode === 'auto', ...(t.mode === 'preauth' ? { authorizationType: 'pre_auth' } : {}),
        methods: box.wallets ? ['card', 'applepay', 'googlepay'] : ['card'],
        applePayRequestOptions: { countryCode: 'CA', totalPriceLabel: 'CarmaCars' }, googlePayRequestOptions: { countryCode: 'CA', merchantInfo: { merchantName: 'CarmaCars' } },
        appearance: { mode: 'light', variables: { colorBrand: '#D0111B', colorText: '#000000' } }, layout: { type: 'accordion' }
      }).then((e) => {
        el = e;
        e.mount(mount);
        e.on('success', () => finish(setup ? { setupIntent: { id: t.intent, status: 'succeeded' } } : { paymentIntent: { id: t.intent, status: t.mode === 'auto' ? 'succeeded' : 'requires_capture' } }));
        // a declined card is shown inside the Drop-in, which lets the person try another: the dialog stays open
        e.on('error', (ev) => {
          const msg = String((ev.detail?.error as { message?: string } | undefined)?.message ?? '');
          if (/client.?secret|expired/i.test(msg)) finish({ error: { message: 'The payment form timed out. Reload the page and pay again: nothing was charged.' } });
        });
      }).catch(() => finish({ error: { message: 'The payment form did not load. Reload the page: nothing was charged.' } }));
    });
    try { (el as AwxElement | null)?.destroy?.(); } catch { /* already gone */ }
    dialog.close();
    dialog.remove();
    return result;
  };
  return {
    elements: ({ clientSecret }) => {
      const box: AwxBox = { __airwallex: true, token: clientSecret, wallets: true };
      return Object.assign(box, {
        create: (_t: 'payment', o?: unknown) => {
          // credit card coverage pays with the physical card only (PayForm turns the wallets off)
          const w = (o as { wallets?: { applePay?: string; googlePay?: string } } | undefined)?.wallets;
          if (w && (w.applePay === 'never' || w.googlePay === 'never')) box.wallets = false;
          return {
            mount(node: HTMLElement) {
              node.replaceChildren();
              const p = document.createElement('p');
              p.className = 'small muted';
              p.dataset.testid = 'airwallex-card';
              p.textContent = box.wallets ? 'Pay by card, Apple Pay or Google Pay in Airwallex\'s secure window when you press the button. CarmaCars never sees your card number.'
                : 'Your card details open in Airwallex\'s secure window when you press the button. CarmaCars never sees your card number.';
              node.appendChild(p);
              const t = readDropInToken(clientSecret);
              if (t) void loadAirwallex(t.env).catch(() => undefined);
            },
            destroy() { /* nothing mounted in a frame until Pay */ }
          };
        }
      });
    },
    confirmPayment: (o) => confirm(o, false),
    confirmSetup: (o) => confirm(o, true)
  };
}

/** The card box for the processor the server says is in use (StartedPayment.provider). */
export async function loadCardJs(provider: string, stripeKey: string | null | undefined): Promise<CardJs> {
  if (provider === 'airwallex') return airwallexJs();
  if (provider === 'helcim') return helcimJs();
  if (provider === 'stripe' && stripeKey) return (await loadStripe(stripeKey)) as unknown as CardJs;
  throw new Error('Card payments are not available right now');
}

/** Whether a started payment has a real card box to show (not the fake test form, not cards off). */
export const hasCardBox = (provider: string, stripeKey: string | null | undefined): boolean => provider === 'airwallex' || provider === 'helcim' || (provider === 'stripe' && !!stripeKey);
