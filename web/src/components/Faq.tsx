import type { FaqItem } from '@/lib/types';
import { Html } from './Html';

/** compact (REQ-815): the questions at the foot of a search page, smaller and in two columns on a wide screen */
export function Faq({ items, compact }: { items: FaqItem[]; compact?: boolean }) {
  return (
    <div className={compact ? 'faq faq--compact' : 'faq'}>
      {items.map((q) => (
        <details key={q.question}>
          <summary>{q.question}</summary>
          <div className="faq__a"><Html as="p" html={q.answer} /></div>
        </details>
      ))}
    </div>
  );
}
