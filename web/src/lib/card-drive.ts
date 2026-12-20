import type { Photo } from '@/lib/types';

// REQ-1157, REQ-823: what a car card's click does with its cover. Any cover that is a photo drives off: a real car with its
// matte (the car leaves its studio floor), a real or sample cover with no matte (the whole photo pulls away, toward the
// side the car faces). Only the neutral "Photos coming soon" placeholder stays still.
export type CardDrive = { kind: 'none' } | { kind: 'matte'; cutout: NonNullable<Photo['cutout']> } | { kind: 'photo'; toward: 'left' | 'right' };

export function cardDrive(cover: Photo | null | undefined): CardDrive {
  if (!cover || cover.placeholder) return { kind: 'none' };
  const cut = cover.cutout;
  if (cut?.kind === 'matte' && cut.plate && cut.box) return { kind: 'matte', cutout: cut };
  return { kind: 'photo', toward: /right/.test(cover.shot ?? '') ? 'right' : 'left' };
}
