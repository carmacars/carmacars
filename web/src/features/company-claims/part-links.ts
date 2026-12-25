// REQ-212: where to look for a part of a car, and the message to send a supplier. Plain text and links, nothing is sent.
export interface PartCar { year: number; make: string; model: string; trim: string | null; vin: string | null }
export interface PartNeed { name: string; part_number: string | null }

/** Searches for one part: by its part number when it has one, else by the car and the part. The VIN is never in a link. */
export function partLinks(car: PartCar, part: PartNeed): Array<[string, string]> {
  const byCar = `${car.year} ${car.make} ${car.model} ${part.name}`;
  const q = encodeURIComponent(part.part_number || byCar);
  const used = encodeURIComponent(`${byCar} used auto parts Toronto`);
  return [
    ['Google', `https://www.google.com/search?q=${q}`],
    ['eBay', `https://www.ebay.ca/sch/i.html?_nkw=${q}`],
    ['RockAuto', part.part_number ? `https://www.rockauto.com/en/partsearch/?partnum=${q}`
      : `https://www.rockauto.com/en/catalog/${[car.make, car.year, car.model].map((x) => encodeURIComponent(String(x).toLowerCase())).join(',')}`],
    ['Amazon', `https://www.amazon.ca/s?k=${q}`],
    ['Used parts yards', 'https://www.car-part.com/'],
    ['Used near Toronto', `https://www.google.com/search?q=${used}`],
    ['Alibaba', `https://www.alibaba.com/trade/search?SearchText=${encodeURIComponent(byCar)}`]
  ];
}

/** One message that asks a supplier for every part still to find. */
export function supplierMessage(car: PartCar, parts: Array<PartNeed & { quantity: number }>): string {
  const name = [car.year, car.make, car.model, car.trim].filter(Boolean).join(' ');
  return [`Hello, I need parts for a ${name}${car.vin ? `, VIN ${car.vin}` : ''}:`, '',
    ...parts.map((p) => `- ${p.quantity} x ${p.name}${p.part_number ? ` (part number ${p.part_number})` : ''}`), '',
    'For each part, please send the price, whether it is new original, new aftermarket, used or rebuilt, the shipping cost to Toronto, and how many days it takes. Do you accept credit card?'].join('\n');
}
