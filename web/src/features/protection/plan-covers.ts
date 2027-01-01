// REQ-1448: what the Protection Plan covers, in our own words, said once on the requirements page and linked from every place
// that offers the plan, on the website and in the app. The company that supplies it is never named in public (the owner,
// Dec 26 2026). No imports: the app reads this file as it is.
export const PLAN_COVERS = {
  path: '/requirements#plan',
  link: 'What the plan covers',
  title: 'What the Protection Plan covers',
  covered: 'Damage to the rental car from a collision, theft or vandalism, including tires and glass, reasonable towing, loss of use and administration fees, up to the plan’s limit.',
  not: 'Not covered: injury or damage to other people or their property, your belongings, wear or mechanical breakdown, a driver who is not on the rental agreement, and use that breaks the agreement, such as impaired driving, racing or driving off maintained roads.',
  supplier: 'A third-party provider supplies the plan, and its full terms are the ones that apply. Ask us for them before you buy.'
} as const;
