'use client';
import { useEffect, useRef, useState } from 'react';
import Script from 'next/script';
import { publicEnv } from '@/lib/public-env';
import { turnstileRetry } from './turnstile-retry';

// Cloudflare Turnstile, invisible unless Cloudflare asks for a challenge. It writes its token to a
// hidden input named cf-turnstile-response inside the form. The script loads only on pages with a
// form (docs/blueprint/14-seo.md: no third-party origin at load). Locally the fake mode supplies
// the token Cloudflare's test keys produce, and the server's fake verifier accepts only that.
//
// Rendered explicitly when the box mounts: Cloudflare's automatic rendering only finds boxes already in the page when
// its script loads, so a box on a later step of a wizard (the owner application's last step, the request's last step)
// was never rendered and never gave a token ("security check did not load", Oct 21).
export const FAKE_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';

type RenderApi = { render: (el: Element, o: Record<string, unknown>) => string | undefined; remove?: (id: string) => void; reset?: (el?: Element | string) => void };


function renderBox(box: HTMLElement | null, action: string): string | undefined {
  const api = (window as unknown as { turnstile?: RenderApi }).turnstile;
  if (!api || !box || box.dataset.rendered === '1') return undefined;
  box.dataset.rendered = '1';
  let tries = 0;
  let id: string | undefined;
  const again = () => { try { api.reset?.(id ?? box); } catch { /* removed meanwhile */ } };
  try {
    id = api.render(box, { sitekey: publicEnv.turnstileSiteKey, action, size: 'flexible', appearance: 'interaction-only', retry: 'auto', 'refresh-expired': 'auto',
      // handled here (a truthy return), so Turnstile does not throw into the page; the form says so when it is sent
      'error-callback': (code: unknown) => {
        box.dataset.error = String(code ?? 'error');
        if (turnstileRetry(code, tries)) { tries += 1; setTimeout(again, 1500 * tries); }
        return true;
      },
      callback: () => { tries = 0; delete box.dataset.error; },
      'expired-callback': again, 'timeout-callback': again });
    return id;
  } catch { box.dataset.rendered = ''; return undefined; }
}

/** What the person is told when the security check gave no token. */
export const TURNSTILE_FAILED = 'The security check did not load. Check your connection, turn off any content blocker for this page, then press Send again.';

export function Turnstile({ action }: { action: string }) {
  const box = useRef<HTMLDivElement>(null);
  // REQ-939 (Dec 23): Cloudflare's script is asked for when the form is within a screen of the visitor or is touched, not with
  // the page: a form at the foot of /list-your-car took time from the first picture (2.5 to 2.6 s against Google's 2.5 s)
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (publicEnv.turnstileMode !== 'cloudflare' || near) return;
    const form = box.current?.closest('form') ?? box.current;
    const go = () => setNear(true);
    if (!form || !('IntersectionObserver' in window)) { const t = setTimeout(go, 0); return () => clearTimeout(t); }
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) go(); }, { rootMargin: '100% 0px' });
    io.observe(form);
    form.addEventListener('focusin', go);
    form.addEventListener('pointerdown', go);
    return () => { io.disconnect(); form.removeEventListener('focusin', go); form.removeEventListener('pointerdown', go); };
  }, [near]);
  useEffect(() => {
    if (publicEnv.turnstileMode !== 'cloudflare') return;
    let id: string | undefined;
    const el = box.current;
    const tryRender = () => { if (!id) id = renderBox(el, action); return !!id || el?.dataset.rendered === '1'; };
    if (tryRender()) return () => { const api = (window as unknown as { turnstile?: RenderApi }).turnstile; if (id) api?.remove?.(id); };
    // the script is still loading: render as soon as it is there
    const t = setInterval(() => { if (tryRender()) clearInterval(t); }, 200);
    return () => { clearInterval(t); const api = (window as unknown as { turnstile?: RenderApi }).turnstile; if (id) api?.remove?.(id); };
  }, [action]);
  if (publicEnv.turnstileMode !== 'cloudflare') return <input type="hidden" name="cf-turnstile-response" value={FAKE_TOKEN} />;
  return (
    <>
      {near && <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" />}
      <div ref={box} className="cf-turnstile" data-action={action} />
    </>
  );
}

type TurnstileApi = { reset: (el?: Element | string) => void; getResponse?: (el?: Element | string) => string | undefined };

/** A fresh token for this form, just before it is sent: a token is single use and lasts 5 minutes, so one taken at page
 *  load fails on a long form, or on a second try after an error. Resets the widget and waits for the new token (up to
 *  15 s). null: the check never answered (blocked by a content blocker or a privacy setting). */
export async function freshTurnstileToken(form: HTMLFormElement): Promise<string | null> {
  if (publicEnv.turnstileMode !== 'cloudflare') return FAKE_TOKEN;
  const input = () => form.querySelector<HTMLInputElement>('input[name="cf-turnstile-response"]');
  const box = form.querySelector('.cf-turnstile');
  const api = (window as unknown as { turnstile?: TurnstileApi }).turnstile;
  if (box instanceof HTMLElement && box.dataset.rendered !== '1') renderBox(box, box.dataset.action ?? 'form');
  else if (api && box) { try { api.reset(box); } catch { /* not rendered yet */ } }
  const until = Date.now() + 15_000;
  while (Date.now() < until) {
    const v = input()?.value;
    if (v) return v;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}
