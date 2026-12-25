import 'server-only';
import type { PortalFn } from './fns';
import { saveAddon, uploadAddonPhoto } from '@/server/actions/addons';
import { approveVehicleTerms, issueTrackerInvoices, issueUpfrontInvoices, recordTrackerInstalled, sendOwnerLink, setVehicleTerms } from '@/server/actions/admin';
import { uploadLogo } from '@/server/actions/admin-portal';
import { markAlertsRead, saveAlertPrefs, saveAlertRule, snoozeAlert } from '@/server/actions/alerts';
import { createApiKey, revokeApiKey, setKeyPayouts } from '@/server/actions/api-access';
import { requestAccountDeletion, withdrawAccountDeletion } from '@/server/actions/account-deletion';
import { saveMyNotifyPref, saveNotifyPrefFor, savePartnerNotifyPref } from '@/server/actions/notify-prefs';
import { changeAccountEmail, requestPhoneCode, saveAccountEmail, saveContactPhone, setSignInMethod, verifyPhoneCode } from '@/server/actions/phone-auth';
import { placesAct, seoAct } from '@/server/actions/seo';
import { leadAct } from '@/server/actions/sales-leads';
import { setShiftFeed } from '@/server/actions/shift-feed';
import { staffRead } from '@/server/actions/staff-tools';
import { FNS as ops } from './fns-ops';
import { mySorts, saveListSort } from '@/server/list-sorts';
import { photoUrl } from '@/lib/photo';

// REQ-842 slice 5: named portal buttons of this area (see ./fns.ts). One line each: the app's name, the website's action.
type Img = { b64: string; name: string; type: string };
/** The form a website upload action reads: its text fields and the one picked file (the app sends the file as base64). */
const form = (fields: Record<string, string>, f: Img) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  fd.set('file', new File([Buffer.from(f.b64, 'base64')], f.name, { type: f.type }));
  return fd;
};

export const FNS: Record<string, PortalFn> = {
  'settings.photoBase': async () => ({ ok: true, data: { base: photoUrl('').replace(/\/$/, '') } }),
  'settings.aiAnswerCheck': async (p) => (await import('@/server/actions/ai-answer-check')).recordAiAnswerCheck(String(p.engine ?? ''), String(p.day ?? ''), (p.cited ?? []) as number[]),
  'settings.saveAddon': (p) => saveAddon(p.p as Record<string, unknown>),
  'settings.uploadAddonPhoto': (p) => uploadAddonPhoto(form({ id: String(p.id) }, p.file as Img)),
  'settings.uploadLogo': (p) => uploadLogo(form({ which: String(p.which) }, p.file as Img)),
  'settings.setVehicleTerms': (p) => setVehicleTerms(p.ownerId as string, p.vehicleId as string, p.t as never),
  'settings.approveVehicleTerms': (p) => approveVehicleTerms(p.ownerId as string, p.vehicleId as string, p.yes as boolean),
  'settings.issueUpfrontInvoices': (p) => issueUpfrontInvoices(p.ownerId as string, null),
  'settings.sendOwnerLink': (p) => sendOwnerLink(p.kind as 'invite' | 'portal', p.email as string, p.name as string),
  'settings.issueTrackerInvoices': (p) => issueTrackerInvoices(p.ownerId as string | null, p.vehicleIds as string[] | null),
  'settings.recordTrackerInstalled': (p) => recordTrackerInstalled(p.ownerId as string, p.vehicleId as string),
  'settings.saveAlertRule': (p) => saveAlertRule(p.rule as string, p.c as never),
  'settings.saveAlertPrefs': (p) => saveAlertPrefs(p.change as never),
  'settings.markAlertsRead': (p) => markAlertsRead(p.ids as string[] | null),
  'settings.snoozeAlert': (p) => snoozeAlert(p.id as string, p.minutes as number),
  'settings.createApiKey': (p) => {
    const fd = new FormData();
    fd.set('user_id', String(p.user_id)); fd.set('name', String(p.name));
    for (const s of p.scopes as string[]) fd.set(`scope:${s}`, 'on');
    return createApiKey(fd);
  },
  'settings.revokeApiKey': (p) => revokeApiKey(p.id as string),
  'settings.setKeyPayouts': (p) => setKeyPayouts(p.id as string, p.on === true),
  'settings.requestAccountDeletion': (p) => requestAccountDeletion(p.reason as string),
  'settings.withdrawAccountDeletion': () => withdrawAccountDeletion(),
  'settings.staffRead': (p) => staffRead(p.what as never, p.p as Record<string, unknown>),
  'settings.saveNotifyPref': (p) => (p.user ? saveNotifyPrefFor(p.user as string, p.portal as never, p.change as never) : saveMyNotifyPref(p.portal as never, p.change as never)),
  // REQ-1336: the sort a person chose for a list
  'settings.listSorts': async () => ({ ok: true, data: await mySorts() }),
  'settings.saveListSort': async (p) => ((await saveListSort(p)) ? { ok: true, data: null } : { ok: false, code: 'refused', message: 'Not saved.' }),
  'settings.savePartnerNotifyPref': (p) => savePartnerNotifyPref(p.id as string, p.key as string, p.change as never),
  // the website's phone route, with its Admin-only and no view-as gate (staff lines, the voice self check)
  'settings.staffLine': (p) => ops['ops.phoneDo']!(p.body as Record<string, unknown>),
  'settings.voiceSelfCheck': () => ops['ops.phoneRead']!({ what: 'voice_selfcheck' }),
  'settings.placesAct': (p) => placesAct(p.a as never, p.p as Record<string, unknown>),
  'settings.seoAct': (p) => seoAct(p.action as never, p.p as Record<string, unknown>, p.paths as string[]),
  'settings.leadAct': (p) => leadAct(p.action as string, p.p as Record<string, unknown>),
  'settings.setShiftFeed': (p) => setShiftFeed(p.scope as never, p.action as never),
  'settings.requestPhoneCode': (p) => requestPhoneCode(p as never),
  'settings.verifyPhoneCode': (p) => verifyPhoneCode(p as never),
  'settings.saveContactPhone': (p) => saveContactPhone({ phone: p.phone as string }),
  'settings.setSignInMethod': (p) => setSignInMethod(p.method as 'phone' | 'email'),
  'settings.saveAccountEmail': (p) => saveAccountEmail(p.email as string),
  'settings.changeAccountEmail': (p) => changeAccountEmail(p.email as string)
};
