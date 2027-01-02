/** REQ-1192: the computer's own notification for something this tab sounds for. Nothing without the permission. With push
 *  alerts on in this browser the site's push (public/push-sw.js) shows what is an alert (`pushed`), with its buttons, by the
 *  person's own topics; what has no alert behind it (a visitor, a lead or a chat with no row) is never pushed, so it is shown
 *  here, else it was a sound with nothing on the computer. No imports: voice.ts loads it in Node tests. */
export async function desktopNotice(title: string, tag: string, pushed = true): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = pushed ? await navigator.serviceWorker?.getRegistration('/').catch(() => undefined) : undefined;
  if (await reg?.pushManager?.getSubscription().catch(() => null)) return;
  try {
    // the tag: several open tabs show one notification
    const n = new Notification(title, { tag, icon: '/icons/icon-192.png' });
    n.onclick = () => { window.focus(); n.close(); };
  } catch { /* Android and iPhone show only push notifications */ }
}
