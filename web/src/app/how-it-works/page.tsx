import Link from '@/components/Link';
import { CtaBand, SitePageHead } from '@/components/Blocks';
import { JsonLd } from '@/components/JsonLd';
import { SlotPicture } from '@/components/Picture';
import { breadcrumbLd, type Trail, seoMeta } from '@/features/seo/meta';
import { fill, getTokens, listItems, slotPhoto } from '@/lib/site';
import { HOW, HOW_AFTER, HOW_CONSENTS, HOW_DETAIL as DETAIL, CRUMB } from '@/features/site-pages/copy';

export const revalidate = 3600;
const trail: Trail = [[CRUMB.home, '/'], [CRUMB['how-it-works']]];
type Step = { title: string; body: string; who: string };

export async function generateMetadata() {
  const t = await getTokens();
  return seoMeta({ title: fill('How booking works | {{brand}} car rental, {{city}}', t), path: '/how-it-works',
    description: fill('How renting from {{brand}} in {{city}} works: send a request, get a confirmed price, sign and pay online, then pick up the car or have it delivered.', t) });
}


export default async function How() {
  const [t, steps, photo] = await Promise.all([getTokens(), listItems<Step>('home.how_steps'), slotPhoto('how.handover')]);
  const F = (x: string) => fill(x, t);
  return (
    <div className="p-how">
      <JsonLd graph={[breadcrumbLd(trail, '/how-it-works'), { '@type': 'HowTo', name: F('How to rent a car from {{brand}}'), step: steps.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.title, text: F(s.body) })) }]} />
      <SitePageHead trail={trail} h1={HOW.h1} lead={HOW.lead} />
      <section className="section"><div className="wrap">
        <ol className="how-full">
          {steps.map((s, i) => (
            <li className="how-full__step" key={s.title}>
              <div className="how-full__n" aria-hidden="true">{i + 1}</div>
              <div className="how-full__main stack"><h2 className="d2">{s.title}</h2><p className="lead">{F(s.body)}</p><span className="seq__who">{s.who}</span></div>
              {DETAIL[i] && <div className="how-full__detail"><h3 className="small strong">{DETAIL[i][0]}</h3><ul className="ticks">{DETAIL[i][1].map((x) => <li key={x}>{F(x)}</li>)}</ul></div>}
            </li>
          ))}
        </ol>
      </div></section>
      <section className="band on-dark" aria-labelledby="hw-ret">
        <div className="band__media photo fx-drift"><SlotPicture p={photo} /></div>
        <div className="wrap band__inner"><div className="band__copy stack">
          <h2 className="d1" id="hw-ret">{HOW.returnH}</h2>
          <p className="lead">{HOW.returnLead}</p>
          <dl className="band__facts">{HOW.returnFacts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{F(v)}</dd></div>)}</dl>
          <p className="small muted">{HOW.extendNote}</p>
        </div></div>
      </section>
      <section className="section" aria-labelledby="hw-after">
        <div className="wrap grid">
          <div className="c-6 stack-lg">
            <h2 className="d2" id="hw-after">{HOW.afterH}</h2>
            <table className="spec"><tbody>
              {HOW_AFTER.map(([k, v]) => <tr key={k}><th scope="row">{F(k)}</th><td>{F(v)}</td></tr>)}
            </tbody></table>
          </div>
          <div className="c-5 s-8 stack-lg">
            <h2 className="d2">{HOW.consentsH}</h2>
            <p className="muted">{HOW.consentsLead}</p>
            <ol className="cover__opts">
              {HOW_CONSENTS.map(([k, v]) => <li key={k}><h3>{k}</h3><p className="muted small">{v}</p></li>)}
            </ol>
            <p className="small"><Link className="link" href="/privacy">How we handle your information</Link></p>
          </div>
        </div>
      </section>
      <CtaBand h="Find the car first." p="The request takes a few minutes and costs nothing." />
    </div>
  );
}
