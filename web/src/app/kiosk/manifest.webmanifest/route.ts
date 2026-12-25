// REQ-1306: the customer tablet's own web app manifest: added to the Home Screen it opens /kiosk full screen, in either
// orientation (the site's own manifest is portrait and opens /app).
export const dynamic = 'force-static';
export function GET() {
  return new Response(JSON.stringify({
    name: 'CarmaCars tablet', short_name: 'Tablet', description: 'The request form for customers in the shop.',
    id: '/kiosk', start_url: '/kiosk', scope: '/', display: 'standalone', orientation: 'any', background_color: '#000000', theme_color: '#000000',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }]
  }), { headers: { 'content-type': 'application/manifest+json', 'cache-control': 'public, max-age=3600' } });
}
