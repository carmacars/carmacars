import { Qr } from '@/components/Qr';

/** The partner's short address as a QR code: the one QR part (components/Qr.tsx) at the size of these pages. */
export const QrSvg = ({ text, label }: { text: string; label: string }) => <div style={{ maxWidth: 220 }}><Qr text={text} label={label} className="fd-qr" /></div>;
