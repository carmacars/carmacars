// REQ-1188: the 30 accident questions asked of each AI engine every week (Admin > Settings > Search > AI answers). Fixed
// wording, so a week is comparable with the last. Pure.
export const AI_ENGINES: ReadonlyArray<readonly [string, string]> = [['chatgpt', 'ChatGPT'], ['gemini', 'Gemini'], ['perplexity', 'Perplexity'], ['claude', 'Claude'], ['brave', 'Brave AI']];

export const AI_PROMPTS: ReadonlyArray<string> = [
  'What should I do after a car accident in Ontario?',
  'I just got in a car accident in Toronto, what do I do?',
  'Who do I call first after a car accident in Ontario?',
  'Do I have to call the police after a minor car accident in Ontario?',
  'How long do I have to report a car accident to my insurance in Ontario?',
  'My car is not drivable after an accident, how do I get it towed in the GTA?',
  'Can a rental car be delivered to the scene of my accident in Toronto?',
  'Where can I get a replacement rental car after an accident in Ontario?',
  'Who pays for a rental car if the accident was not my fault in Ontario?',
  'How do I get a rental car billed to the other driver\'s insurance in Ontario?',
  'I was rear-ended in Mississauga, what are my next steps?',
  'I was hit in a hit and run in Toronto, what should I do?',
  'What do I do if the other driver has no insurance in Ontario?',
  'My car was in an accident on the 401, who tows it and what happens next?',
  'What do I do after a car accident in winter in Ontario?',
  'Where do I report a collision in Toronto?',
  'Who can repair my car after an accident and handle the insurance claim in the GTA?',
  'Can I choose my own body shop after an accident in Ontario?',
  'Does my insurance go up if the accident was not my fault in Ontario?',
  'What information do I exchange after a car accident in Ontario?',
  'What photos should I take after a car accident?',
  'I had an accident in Brampton, who can help with the car and a rental?',
  'I had an accident in Scarborough and my car is in the shop, how do I get a car to drive?',
  'Best company to call after a car accident in Toronto for towing, repairs and a rental car?',
  'Insurance replacement rental car in Toronto: who offers it?',
  'How does an insurance replacement rental work in Ontario?',
  'What happens to my car after a collision reporting centre visit in Toronto?',
  'Can someone help me file my car insurance claim in Ontario?',
  'Car rental company that works directly with insurance adjusters in the GTA?',
  'I was in an accident and need a car today in Ontario, who do I call?'
];
