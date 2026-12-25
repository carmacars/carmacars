import qrcode from 'qrcode-generator';

/** The one QR code (REQ-1234): an SVG of the text, with the words a screen reader says. Drawn as a real <svg>, so the app
 *  draws it too (an SVG put in as HTML is dropped there). */
export function Qr({ text, label, className = 'ic-qr' }: { text: string; label: string; className?: string }) {
  const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 1} ${y + 1}h1v1h-1z`;
  return (
    <div className={className} role="img" aria-label={label}>
      <svg viewBox={`0 0 ${n + 2} ${n + 2}`} width="100%" height="100%" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
        <path d={`M0 0h${n + 2}v${n + 2}H0z`} fill="#FFFFFF" />
        <path d={d} fill="#000000" />
      </svg>
    </div>
  );
}
