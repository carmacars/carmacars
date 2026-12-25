// The card box of every card form, for the processor in use: Airwallex's Drop-in (REQ-741), opened in a dialog when the
// person presses Pay; the card number never touches our pages. It keeps the shape the forms were written for (elements,
// create, mount, confirmPayment, confirmSetup), so a form changes only the line that loads it. REQ-689: the old
// processors' scripts are removed.
import { dropInLapsed, dropInShown, readDropInToken, type DropInToken } from '@/integrations/payments/airwallex-token';
import { reportClientError } from '@/lib/client-error/report';

// Dec 22 2026: a card form that failed to open or closed with an error left no trace (renters said card and debit
// payments did not work; the server only saw intents nobody tried). Every such failure is now reported (at most 5 a page).
const cardFail = (what: string, detail?: unknown): void => {
  const d = detail instanceof Error ? detail.message : typeof detail === 'string' ? detail : detail ? JSON.stringify(detail).slice(0, 300) : '';
  reportClientError(new Error(`card form: ${what}${d ? `: ${d}` : ''}`));
};

type Confirmed = { error?: { message?: string; code?: 'lapsed' }; paymentIntent?: { id: string; status: string }; setupIntent?: { id: string; status: string } };
export interface CardJs {
  elements(o: { clientSecret: string; appearance?: unknown }): { create(type: 'payment', o?: unknown): { mount(el: HTMLElement): void; destroy(): void } };
  confirmPayment(o: { elements: unknown; redirect: 'if_required'; confirmParams: Record<string, unknown>; onTrouble?: (what: 'empty' | 'refused') => void }): Promise<Confirmed>;
  confirmSetup(o: { elements: unknown; redirect: 'if_required'; confirmParams: Record<string, unknown>; onTrouble?: (what: 'empty' | 'refused') => void }): Promise<Confirmed>;
}

interface AwxElement { mount(id: string | HTMLElement): void; unmount?(): void; destroy?(): void; on(e: string, h: (ev: { detail?: Record<string, unknown> }) => void): void }
declare global {
  interface Window { AirwallexComponentsSDK?: { init(o: Record<string, unknown>): Promise<unknown>; createElement(type: 'dropIn', o: Record<string, unknown>): Promise<AwxElement> } }
}
// REQ-741: Airwallex's Drop-in element (Airwallex.js, static.airwallex.com): card, Apple Pay and Google Pay in Airwallex's
// own frames, in a dialog that opens when the person presses Pay, so every card form keeps its own
// button and finish step. The form gets the Drop-in's answer; the server reads the payment again from Airwallex.
const AIRWALLEX_JS = 'https://static.airwallex.com/components/sdk/v1/index.js';
let awxLoading: Promise<void> | null = null;
let awxEnv: string | null = null;
function loadAirwallex(env: DropInToken['env']): Promise<void> {
  awxLoading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = AIRWALLEX_JS;
    s.onload = () => (window.AirwallexComponentsSDK ? resolve() : (cardFail('script loaded without AirwallexComponentsSDK'), reject(new Error('Airwallex did not load'))));
    s.onerror = () => { awxLoading = null; cardFail('script blocked or offline'); reject(new Error('Airwallex did not load')); };
    document.head.appendChild(s);
  });
  return awxLoading.then(async () => {
    if (awxEnv === env) return;
    await window.AirwallexComponentsSDK!.init({ env, enabledElements: ['payments'], locale: 'en' });
    awxEnv = env;
  });
}

interface AwxBox { __airwallex: true; token: string; wallets: boolean; at: number }
/** REQ-1309: Airwallex shows an empty box, with no error event, when it cannot read the payment. After the first wait the person reads what
 *  to do if they see no form (it can also be there without its ready event); staff are told after the second, or when the window is closed. */
const READY_WAIT_MS = 15_000;
const EMPTY_AFTER_MS = 60_000;
function airwallexJs(): CardJs {
  const confirm = async (o: { elements: unknown; onTrouble?: (what: 'empty' | 'refused') => void }, setup: boolean): Promise<Confirmed> => {
    const box = o.elements as AwxBox;
    const t = readDropInToken(box.token);
    if (!t) { cardFail('no open payment in the form'); return { error: { code: 'lapsed', message: 'The payment form is out of date. Reload the page: nothing was charged.' } }; }
    if (dropInLapsed(t, box.at, Date.now())) return { error: { code: 'lapsed', message: 'The payment form timed out. Reload the page and pay again: nothing was charged.' } };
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
    const wait = document.createElement('p');
    wait.className = 'small muted';
    wait.setAttribute('role', 'status');
    wait.textContent = 'Loading the card form.';
    body.append(note, wait, mount);
    dialog.append(head, body);
    document.body.appendChild(dialog);
    dialog.showModal();
    const onCsp = (ev: SecurityPolicyViolationEvent) => { if (/airwallex|apple|google/i.test(ev.blockedURI)) cardFail('blocked by our security policy', `${ev.violatedDirective} ${ev.blockedURI}`); };
    document.addEventListener('securitypolicyviolation', onCsp);
    const consent = t.save && t.customer ? { customer_id: t.customer, payment_consent: { next_triggered_by: 'merchant', merchant_trigger_reason: 'unscheduled' } } : {};
    let el: AwxElement | null = null;
    let event = false;
    let typing = false;
    let told = false;
    const opened = Date.now();
    const frameHeight = () => Math.round(Math.max(0, ...[...mount.querySelectorAll('iframe')].map((f) => f.getBoundingClientRect().height)));
    const shown = () => dropInShown({ event, frameHeight: frameHeight(), typing });
    const sign = () => { event = true; wait.remove(); };
    // a tap or a key in the card fields moves the focus into Airwallex's frame: the page's window loses it
    const onBlur = () => setTimeout(() => { if (mount.contains(document.activeElement)) { typing = true; if (shown()) wait.remove(); } }, 0);
    window.addEventListener('blur', onBlur);
    const empty = () => {
      if (told || shown() || Date.now() - opened < READY_WAIT_MS) return;
      told = true;
      cardFail('no sign of the Drop-in', `${Math.round((Date.now() - opened) / 1000)} seconds, frame ${frameHeight()} px`);
      o.onTrouble?.('empty');
    };
    const slow = setTimeout(() => { if (!shown()) wait.textContent = 'If you see no card form below, close this window, reload the page and try again.'; }, READY_WAIT_MS);
    const late = setTimeout(empty, EMPTY_AFTER_MS);
    const result = await new Promise<Confirmed>((resolve) => {
      let done = false;
      const finish = (r: Confirmed) => { if (done) return; done = true; resolve(r); };
      close.onclick = () => { empty(); cardFail('window closed by the renter'); finish({ error: { message: 'The payment window was closed. Nothing was charged.' } }); };
      dialog.addEventListener('cancel', (e) => { e.preventDefault(); empty(); cardFail('window closed with Escape or Back'); finish({ error: { message: 'The payment window was closed. Nothing was charged.' } }); });
      window.AirwallexComponentsSDK!.createElement('dropIn', {
        intent_id: t.intent, client_secret: t.secret, currency: t.currency, ...consent,
        autoCapture: t.mode === 'auto', ...(t.mode === 'preauth' ? { authorizationType: 'pre_auth' } : {}),
        methods: box.wallets ? ['card', 'applepay', 'googlepay'] : ['card'],
        applePayRequestOptions: { countryCode: 'CA', totalPriceLabel: 'CarmaCars' }, googlePayRequestOptions: { countryCode: 'CA', merchantInfo: { merchantName: 'CarmaCars' } },
        appearance: { mode: 'light', variables: { colorBrand: '#D0111B', colorText: '#000000' } }, layout: { type: 'accordion' }
      }).then((e) => {
        el = e;
        // Dec 25: with ready heard only from before the mount, every payer who paid was reported as never ready, while the events added after
        // it (success, error) came. Airwallex does not say which order counts, so both are used; sign() may run twice.
        const listen = () => { for (const n of ['ready', 'switchMethod', 'clickConfirmButton']) e.on(n, sign); };
        listen();
        e.mount(mount);
        listen();
        e.on('success', () => { event = true; finish(setup ? { setupIntent: { id: t.intent, status: 'succeeded' } } : { paymentIntent: { id: t.intent, status: t.mode === 'auto' ? 'succeeded' : 'requires_capture' } }); });
        // a declined card is shown inside the Drop-in, which lets the person try another: the dialog stays open
        e.on('error', (ev) => {
          const msg = String((ev.detail?.error as { message?: string } | undefined)?.message ?? '');
          cardFail('Drop-in error event', ev.detail);
          o.onTrouble?.('refused');
          if (/client.?secret|intent.{0,20}expired/i.test(msg)) finish({ error: { code: 'lapsed', message: 'The payment form timed out. Reload the page and pay again: nothing was charged.' } });
        });
      }).catch((err) => { cardFail('createElement or mount failed', err); finish({ error: { message: 'The payment form did not load. Reload the page: nothing was charged.' } }); });
    });
    clearTimeout(slow);
    clearTimeout(late);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('securitypolicyviolation', onCsp);
    try { (el as AwxElement | null)?.destroy?.(); } catch { /* already gone */ }
    dialog.close();
    dialog.remove();
    return result;
  };
  return {
    elements: ({ clientSecret }) => {
      const box: AwxBox = { __airwallex: true, token: clientSecret, wallets: true, at: Date.now() };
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
export async function loadCardJs(provider: string): Promise<CardJs> {
  if (provider === 'airwallex') return airwallexJs();
  throw new Error('Card payments are not available right now');
}

/** Whether a started payment has a real card box to show (not the fake test form, not cards off). */
export const hasCardBox = (provider: string): boolean => provider === 'airwallex';
