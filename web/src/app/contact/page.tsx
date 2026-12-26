import Link from '@/components/Link';
import { CONTACT_FORM, HEADS, CRUMB } from '@/features/site-pages/copy';
import { Suspense } from 'react';
import { SitePageHead } from '@/components/Blocks';
import { JsonLd } from '@/components/JsonLd';
import { SlotPicture } from '@/components/Picture';
import { waLink } from '@/components/Footer';
import { ContactForm } from '@/features/forms/ContactForm';
import { businessLd, napAddress } from '@/features/seo/business';
import { getBusinessFacts } from '@/features/seo/business-data';
import { breadcrumbLd, type Trail, seoMeta } from '@/features/seo/meta';
import { fill, getFacts, getSettings, getTokens, siteUrl, slotPhoto } from '@/lib/site';

export const revalidate = 3600;
const trail: Trail = [[CRUMB.home, '/'], [CRUMB['contact']]];

export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({ title: fill('Contact {{brand}} | Car rental in {{city}}', t), path: '/contact',
    description: fill('Contact {{brand}} about renting a car in {{city}}, a booking you have made, or listing your own car. {{hours}}. Call, WhatsApp or send a message and a person replies.', t) });
}

const Mail = ({ a }: { a?: string | null }) => (a ? <a className="link" href={`mailto:${a}`}>{a}</a> : null);

export default async function Contact() {
  const [s, f, t, photo, bf] = await Promise.all([getSettings(), getFacts(), getTokens(), slotPhoto('contact.city'), getBusinessFacts()]);
  const nap = napAddress(s);
  const E = f.email_aliases;
  const tel = (e164: string | null, d: string | null) => (e164 ? <a className="link" href={`tel:${e164}`}>{d}</a> : null);
  return (
    <div className="p-contact">
      <JsonLd graph={[breadcrumbLd(trail, '/contact'), businessLd(s, siteUrl(), { areas: bf.areas, price: bf.price })]} />
      <SitePageHead trail={trail} h1={HEADS.contact.h1} lead={`Questions about a car, a booking or listing your own. ${t.reply}.`} />
      <section className="section">
        <div className="wrap grid">
          <div className="c-5 stack-lg">
            <table className="spec" role="table"><tbody role="rowgroup">
              {s.phone && <tr role="row"><th scope="row" role="rowheader">Phone</th><td role="cell">{tel(s.phone, s.phone_display)}</td></tr>}
              <tr role="row"><th scope="row" role="rowheader">Contact card</th><td role="cell"><a className="link" href="/carmacars.vcf" download>Save CarmaCars.ca to your contacts</a> (our logo shows on every text and call)</td></tr>
              {s.whatsapp && <tr role="row"><th scope="row" role="rowheader">WhatsApp</th><td role="cell"><a className="link" href={waLink(s.whatsapp)} rel="noopener">WhatsApp {s.whatsapp_display}</a></td></tr>}
              <tr role="row"><th scope="row" role="rowheader">Email</th><td role="cell"><Mail a={E.contact ?? s.public_email} /></td></tr>
              {s.roadside_phone && <tr role="row"><th scope="row" role="rowheader">On a rental right now</th><td role="cell">Call the 24-hour incident and roadside line, {tel(s.roadside_phone, s.roadside_phone_display)}</td></tr>}
              <tr role="row"><th scope="row" role="rowheader">Hours</th><td role="cell">{s.opening_hours_text}. {t.reply}.</td></tr>
              {nap.street && <tr role="row"><th scope="row" role="rowheader">Location</th><td role="cell" data-testid="nap-address">{nap.line}</td></tr>}
              <tr role="row"><th scope="row" role="rowheader">Where we rent</th><td role="cell">{fill('{{serviceArea}}. Delivery anywhere, including {{airports}}', t)}</td></tr>
            </tbody></table>
            <table className="spec" role="table"><caption className="small strong">Write to the right desk</caption><tbody role="rowgroup">
              {E.bookings && <tr role="row"><th scope="row" role="rowheader">A booking or a request</th><td role="cell"><Mail a={E.bookings} /></td></tr>}
              {E.owners && <tr role="row"><th scope="row" role="rowheader">Listing your car</th><td role="cell"><Mail a={E.owners} /></td></tr>}
              {E.billing && <tr role="row"><th scope="row" role="rowheader">A charge or a statement</th><td role="cell"><Mail a={E.billing} /></td></tr>}
              {E.privacy && <tr role="row"><th scope="row" role="rowheader">Your personal information</th><td role="cell"><Mail a={E.privacy} /></td></tr>}
            </tbody></table>
            <div className="alert alert--error"><span className="alert__title">{HEADS.contact.accidentH}</span><span>{HEADS.contact.accident[0]}{s.roadside_phone ? <>, {tel(s.roadside_phone, s.roadside_phone_display)},</> : ''}{fill(HEADS.contact.accident[1], t)}</span></div>
            <p className="small">{CONTACT_FORM.faq[0]}<Link className="link" href="/faq">{CONTACT_FORM.faq[1]}</Link>{CONTACT_FORM.faq[2]}</p>
          </div>
          <div className="c-6 s-7">
            <Suspense fallback={null}><ContactForm reply={t.reply!} /></Suspense>
          </div>
        </div>
      </section>
      <section className="band band--short on-dark" aria-hidden="true"><div className="band__media photo fx-drift"><SlotPicture p={photo} alt="" /></div></section>
    </div>
  );
}
