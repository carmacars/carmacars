// Social rethink (5630, REQ-615): pictures designed for social media. A real approved photo of the car, cropped to the
// feed (4:5, 1080x1350) or the story (9:16, 1080x1920) frame, with the brand at the top and the car, the price and the
// call to action at the bottom. Drawn on a canvas in the browser; never a website card or a sample. The maths is pure.

export type ImageFormat = 'feed' | 'story';
export const IMAGE_SIZES: Record<ImageFormat, { w: number; h: number }> = { feed: { w: 1080, h: 1350 }, story: { w: 1080, h: 1920 } };
export const IMAGE_MAX_BYTES = 8 * 1024 * 1024;

/** The largest window of the frame's shape inside the photo, centred a little low so the car, not the sky, fills it. */
export function coverCrop(imgW: number, imgH: number, outW: number, outH: number): { sx: number; sy: number; sw: number; sh: number } {
  const aspect = outW / outH;
  let sw = imgW, sh = imgW / aspect;
  if (sh > imgH) { sh = imgH; sw = imgH * aspect; }
  return { sx: (imgW - sw) / 2, sy: (imgH - sh) * 0.6, sw, sh };
}

export interface ImageKit { name: string; price: string | null; cta: string; brand: string }

/** A photo is big enough for the frame when it is at least 70% of its width (a thumbnail would look soft). */
export const bigEnough = (imgW: number, fmt: ImageFormat) => imgW >= IMAGE_SIZES[fmt].w * 0.7;

export function drawSocialImage(ctx: CanvasRenderingContext2D, img: CanvasImageSource, size: { w: number; h: number }, kit: ImageKit, fmt: ImageFormat): void {
  const { w, h } = IMAGE_SIZES[fmt];
  const c = coverCrop(size.w, size.h, w, h);
  ctx.fillStyle = '#0B0B0C';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, c.sx, c.sy, c.sw, c.sh, 0, 0, w, h);
  const top = ctx.createLinearGradient(0, 0, 0, 260);
  top.addColorStop(0, 'rgba(0,0,0,0.65)'); top.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = top; ctx.fillRect(0, 0, w, 260);
  const bh = fmt === 'story' ? 700 : 560;
  const bottom = ctx.createLinearGradient(0, h - bh, 0, h);
  bottom.addColorStop(0, 'rgba(0,0,0,0)'); bottom.addColorStop(1, 'rgba(0,0,0,0.88)');
  ctx.fillStyle = bottom; ctx.fillRect(0, h - bh, w, bh);
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 64px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(kit.brand, w / 2, 130);
  ctx.fillStyle = '#E10600'; ctx.fillRect(w / 2 - 60, 160, 120, 8);
  // the story keeps clear of the app's own buttons at the bottom
  let y = h - (fmt === 'story' ? 330 : 200);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 72px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillText(kit.name.length > 28 ? `${kit.name.slice(0, 27)}…` : kit.name, w / 2, y);
  y += 78;
  ctx.font = '600 46px system-ui, -apple-system, "Segoe UI", sans-serif';
  if (kit.cta) ctx.fillText(kit.cta.length > 44 ? `${kit.cta.slice(0, 43)}…` : kit.cta, w / 2, y);
}
