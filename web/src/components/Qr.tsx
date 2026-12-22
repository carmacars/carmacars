import qrcode from 'qrcode-generator';

/** The one QR code (REQ-1234): an SVG of the text, with the words a screen reader says. */
export function Qr({ text, label }: { text: string; label: string }) {
  const qr = qrcode(0, 'M'); qr.addData(text); qr.make();
  return <div className="ic-qr" role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ cellSize: 3, margin: 1, scalable: true }) }} />;
}
