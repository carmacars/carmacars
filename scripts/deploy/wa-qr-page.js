// REQ-1532: shows the sealed pictures of a `pair-qr` run (scripts/deploy/wa-relay.sh, qr_line) as a QR code. Typed codes have a limit per number.
// 1. Make a new key each time (node): a P-256 pair; the public half (spki, base64) is the run's page_key, the private half (jwk) goes into KEY below.
// 2. Try it with the action qr-test (made-up pictures, contacts nobody), then start pair-qr once, with the phone in hand.
// 3. Open the run's job page in the CarmaCars Chrome and run this there. Never send the picture to a chat: who scans it links a device.
window.waQr = async (KEY) => {
  const EC = { name: 'ECDH', namedCurve: 'P-256' };
  const priv = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', ...KEY }, EC, false, ['deriveBits']);
  const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const page = document.body.appendChild(document.createElement('div'));
  page.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#fff;color:#111;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;font:600 20px system-ui';
  const head = page.appendChild(document.createElement('div')), cv = page.appendChild(document.createElement('canvas'));
  let last = '', shown = 0;
  setInterval(async () => {
    const walk = document.createTreeWalker(document.querySelector('main') ?? document.body, NodeFilter.SHOW_TEXT), sets = new Map();
    while (walk.nextNode()) {
      const s = walk.currentNode.data, m = s.match(/qr-sealed: ([0-9a-f]{32}) (\d+)\/(\d+) ([A-Za-z0-9+/=,]+)/);
      if (s.includes('linked: the poster is connected')) { head.textContent = 'Linked. Done.'; cv.hidden = true; return; }
      if (m) { const p = sets.get(m[1]) ?? { of: +m[3], parts: [] }; p.parts[+m[2] - 1] = m[4]; sets.set(m[1], p); }
    }
    const [iv, p] = [...sets].filter(([, x]) => x.parts.filter(Boolean).length === x.of).pop() ?? [];
    if (iv && iv !== last) {
      const [rows, once, text] = p.parts.join('').split(',');
      const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('spki', bytes(once), EC, false, []) }, priv, 256);
      const key = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', secret), 'AES-CBC', false, ['decrypt']);
      const bits = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv: Uint8Array.from(iv.match(/../g), (x) => parseInt(x, 16)) }, key, bytes(text)));
      const n = +rows, size = Math.max(5, Math.floor((innerHeight - 130) / (n + 8))), g = cv.getContext('2d');
      cv.width = cv.height = (n + 8) * size; g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.fillStyle = '#000';
      for (let i = 0; i < n * n; i++) if ((bits[i >> 3] >> (7 - (i & 7))) & 1) g.fillRect(((i % n) + 4) * size, (Math.floor(i / n) + 4) * size, size, size);
      last = iv; shown = Date.now();
    }
    head.textContent = shown ? `Scan with the CarmaCars phone: Linked devices > Link a device (${Math.round((Date.now() - shown) / 1000)} s old)` : 'Waiting for the QR code';
  }, 500);
};
