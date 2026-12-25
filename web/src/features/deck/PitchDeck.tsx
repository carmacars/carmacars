import type { ReactNode } from 'react';
import { DeckFrame } from './DeckFrame';
import { ABOUT, BUSINESS_LINES, COMPETITORS, COVER, DEMAND, DIFFERENCE, FOOTNOTES, MODEL, PER_CAR, PLATFORM, PLATFORM_TODAY, RAISE, SLIDES, dollars, monthlyInterest, perCarRevenue, type PitchSlide } from './pitch';
import { DECK_PAGE } from '@/features/app-words/investor';

// The investor pitch deck, 2026 (release 35): the owner's ten slides as responsive HTML (no images of slides), in the
// deck frame (counter, previous and next, keyboard and swipe, Download PDF). Every word and number is in pitch.ts.

const NOTICE = `${FOOTNOTES.internal} ${FOOTNOTES.offer}.`;

function Logo() {
  return (<>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="dk-logo dk-logo--light" src="/brand/carma-logo-black.svg" width={857} height={152} alt="" aria-hidden="true" />
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="dk-logo dk-logo--dark" src="/brand/carma-logo-white.svg" width={857} height={152} alt="" aria-hidden="true" />
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img className="dk-logo dk-logo--red" src="/brand/carma-logo-mono-white.svg" width={857} height={152} alt="" aria-hidden="true" />
  </>);
}

function PitchDeckSlide({ s, n, children }: { s: PitchSlide; n: number; children: ReactNode }) {
  return (
    <section className={`dk-slide${s.tone ? ` dk-slide--${s.tone}` : ''}`} id={s.id} aria-label={`Slide ${n}: ${s.title}`} tabIndex={-1} data-testid="deck-slide">
      <div className="dk-slide__in">
        {children}
        <footer className="dk-foot">
          <span className="dk-foot__brand" role="img" aria-label="CarmaCars"><Logo /></span>
          <span className="dk-foot__note">{NOTICE}</span>
          <span className="dk-foot__n" aria-hidden="true" />
        </footer>
      </div>
    </section>
  );
}

function PitchDeckHead({ s, lead }: { s: PitchSlide; lead?: ReactNode }) {
  return <header style={{ display: 'grid', gap: '0.5em' }}>
    <p className="dk-kicker">{s.kicker}</p>
    <h2 className="dk-title">{s.title}</h2>
    {lead && <p className="dk-lead">{lead}</p>}
  </header>;
}

export function PitchDeck({ multiplier = PER_CAR.multiplier }: { multiplier?: number }) {
  const [cover, model, lines, competitors, difference, platform, today, demand, perCar, ask, about] = SLIDES as [PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide, PitchSlide];
  const mult = `${+multiplier.toFixed(2)}x`;
  return (
    <DeckFrame titles={SLIDES.map((s) => s.title)}>
      <PitchDeckSlide s={cover} n={1}>
        <div className="dk-body" style={{ alignContent: 'center', gap: '1.5em' }}>
          <p className="dk-kicker">{COVER.kicker}</p>
          <p className="dk-wordmark" role="img" aria-label="CarmaCars"><Logo /></p>
          <h2 className="dk-title dk-title--hero" style={{ maxWidth: '22em' }}>{COVER.title}</h2>
          <p className="dk-lead" data-testid="deck-tagline">{COVER.line}</p>
        </div>
      </PitchDeckSlide>

      <PitchDeckSlide s={model} n={2}>
        <PitchDeckHead s={model} />
        <div className="dk-body">
          <div className="dk-cols" style={{ ['--dk-cols' as string]: 3 }}>{MODEL.supply.map((x) => <div key={x} className="dk-card dk-card--accent"><h3>{x}</h3></div>)}</div>
          <p className="dk-lead">{MODEL.lead}</p>
          <ul className="dk-grid dk-chips" data-testid="deck-extras">{MODEL.extras.map((x) => <li key={x} className="dk-card"><h3>{x}</h3></li>)}</ul>
        </div>
      </PitchDeckSlide>

      <PitchDeckSlide s={lines} n={3}>
        <PitchDeckHead s={lines} />
        <div className="dk-body"><ol className="dk-grid" data-testid="deck-lines">
          {BUSINESS_LINES.map((x) => <li key={x.title} className="dk-card dk-card--accent"><h3>{x.title}</h3><p>{x.text}</p></li>)}
        </ol></div>
      </PitchDeckSlide>

      <PitchDeckSlide s={competitors} n={4}>
        <PitchDeckHead s={competitors} />
        <div className="dk-body"><div className="dk-cols" style={{ ['--dk-cols' as string]: 3 }}>
          {COMPETITORS.others.map((x) => <div key={x.title} className="dk-card"><h3>{x.title}</h3><p>{x.text}</p></div>)}
          <div className="dk-card dk-card--accent" data-testid="deck-us"><h3>{DECK_PAGE.us}</h3><ul className="dk-list">{COMPETITORS.carmacars.map((x) => <li key={x}>{x}</li>)}</ul></div>
        </div></div>
      </PitchDeckSlide>

      <PitchDeckSlide s={difference} n={5}>
        <PitchDeckHead s={difference} />
        <div className="dk-body"><div className="dk-grid">{DIFFERENCE.map((x) => <div key={x} className="dk-card dk-card--accent"><h3>{x}</h3></div>)}</div></div>
      </PitchDeckSlide>

      <PitchDeckSlide s={platform} n={6}>
        <PitchDeckHead s={platform} />
        <div className="dk-body">
          <div className="dk-cols" style={{ ['--dk-cols' as string]: 2 }} data-testid="deck-seo">
            {PLATFORM.search.map((x) => <div key={x.text} className="dk-card"><p className="dk-stat__big">{x.big}</p><p>{x.text}</p></div>)}
          </div>
          <p className="dk-lead" data-testid="deck-programmatic">{PLATFORM.programmatic}</p>
          <ul className="dk-grid" data-testid="deck-ai">{PLATFORM.ai.map((x) => <li key={x} className="dk-card dk-card--accent"><p>{x}</p></li>)}</ul>
          <p className="dk-note">{DECK_PAGE.searchFollows}</p>
        </div>
      </PitchDeckSlide>

      <PitchDeckSlide s={today} n={7}>
        <PitchDeckHead s={today} />
        <div className="dk-body"><div className="dk-cols" style={{ ['--dk-cols' as string]: 2 }}>
          <div className="dk-card dk-card--accent" data-testid="deck-live"><h3>{DECK_PAGE.live}</h3><ul className="dk-list">{PLATFORM_TODAY.live.map((x) => <li key={x}>{x}</li>)}</ul></div>
          <div className="dk-card" data-testid="deck-building"><h3>{DECK_PAGE.building}</h3><ul className="dk-list">{PLATFORM_TODAY.next.map((x) => <li key={x}>{x}</li>)}</ul></div>
        </div><p className="dk-note">{DECK_PAGE.buildingNote}</p></div>
      </PitchDeckSlide>

      <PitchDeckSlide s={demand} n={8}>
        <PitchDeckHead s={demand} />
        <div className="dk-body"><div className="dk-grid" data-testid="deck-demand">
          {DEMAND.map((x) => <div key={x.text} className="dk-card"><p className="dk-stat__big">{x.big}</p><p>{x.text}</p></div>)}
        </div></div>
      </PitchDeckSlide>

      <PitchDeckSlide s={perCar} n={9}>
        <PitchDeckHead s={perCar} />
        <div className="dk-body">
          <div className="dk-cols" style={{ ['--dk-cols' as string]: 3 }}>
            <div className="dk-card dk-card--accent"><p className="dk-stat__big" data-testid="deck-per-day">{dollars(PER_CAR.perRentedDay)}</p><p>{DECK_PAGE.perDay}</p></div>
            <div className="dk-card"><p className="dk-stat__big" data-testid="deck-per-car">{dollars(perCarRevenue())}</p><p>{DECK_PAGE.perCar(PER_CAR.exampleDays)}</p></div>
            <div className="dk-card"><p className="dk-stat__big" data-testid="deck-multiplier">{mult}</p><p>{DECK_PAGE.multiplier(mult)}</p></div>
          </div>
          <p className="dk-note">{FOOTNOTES.illustration} {FOOTNOTES.internal}</p>
        </div>
      </PitchDeckSlide>

      <PitchDeckSlide s={ask} n={10}>
        <PitchDeckHead s={ask} />
        <div className="dk-body"><div className="dk-cols" style={{ ['--dk-cols' as string]: 3 }}>
          <div className="dk-card" data-testid="deck-funds"><h3>{DECK_PAGE.funds}</h3><ul className="dk-list">{RAISE.funds.map((f) => <li key={f.label}><b>{dollars(f.amount)}</b> {f.label.toLowerCase()}</li>)}</ul></div>
          <div className="dk-card" data-testid="deck-option-1"><h3>{DECK_PAGE.option1(RAISE.option1.lowPct, RAISE.option1.highPct)}</h3>
            <p>{DECK_PAGE.option1Text(dollars(monthlyInterest(RAISE.amount, RAISE.option1.lowPct)), dollars(monthlyInterest(RAISE.amount, RAISE.option1.highPct)), dollars(RAISE.amount))}</p></div>
          <div className="dk-card" data-testid="deck-option-2"><h3>{DECK_PAGE.option2(RAISE.option2.lowPct, RAISE.option2.highPct)}</h3>
            <p>{DECK_PAGE.option2Text}</p></div>
        </div><p className="dk-note">{FOOTNOTES.offer}.</p></div>
      </PitchDeckSlide>

      <PitchDeckSlide s={about} n={11}>
        <PitchDeckHead s={about} lead={ABOUT.text} />
        <div className="dk-body"><div className="dk-cols" style={{ ['--dk-cols' as string]: 2 }}>
          {ABOUT.people.map((p, i) => <div key={i} className="dk-card"><h3>{p.name}</h3><p>{p.role}</p></div>)}
        </div></div>
      </PitchDeckSlide>
    </DeckFrame>
  );
}
