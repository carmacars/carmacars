'use client';
import { useState } from 'react';
import { outbox, sendPhotos, useOutbox } from '@/features/uploads/outbox';

// r35a (1305): photos with the review (up to 6). A review with at least one photo earns the photo reward points once per
// rental, on top of the review's own.
export function ReviewPhotos({ number, count, points }: { number: string; count: number; points: number | null }) {
  const box = useOutbox();
  const group = `review:${number}`;
  const jobs = box.group(group);
  const failed = jobs.find((j) => j.state === 'failed' && !j.retry);
  const [picked, setPicked] = useState(0);
  // the pick returns at once: the photos send behind the person and join the review when they have all arrived
  const pick = async (files: FileList | null) => {
    const list = Array.from(files ?? []).slice(0, 6 - count - picked);
    if (!list.length) return;
    setPicked((n) => n + list.length);
    sendPhotos(group, list, '/api/review-photo', { number });
    await outbox.finishWhenSent({ group, kind: 'review', label: 'Your review photos', href: window.location.pathname, args: { number, kept: [] } });
  };
  return (
    <div className="stack" data-testid="review-photos">
      <p className="small">{count > 0 ? `${count} photo${count === 1 ? '' : 's'} with your review.` : `Add a photo of your trip to your review${points ? ` and earn ${points} reward points` : ' and earn extra reward points'}.`}</p>
      <label className="btn btn--ghost btn--sm" htmlFor="rv-photo-file">Add photos</label>
      <input className="vh" id="rv-photo-file" type="file" accept="image/*" multiple disabled={count + picked >= 6} onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} data-testid="review-photo-input" />
      {picked > 0 && !failed && <p className="small" role="status">{jobs.length ? 'Sending: you can carry on.' : `Added to your review.${points ? ` You earn ${points} reward points.` : ''}`}</p>}
      {failed && <p className="alert alert--warn" role="alert"><span>{failed.error}</span></p>}
    </div>
  );
}
