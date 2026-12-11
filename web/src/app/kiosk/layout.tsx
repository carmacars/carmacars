// REQ-574: the customer tablet is full screen: the site's header and footer are hidden (the root layout draws them for
// every page), so a customer sees only the request form.
export default function KioskLayout({ children }: { children: React.ReactNode }) {
  return (<>
    <style>{'.site-header, .site-footer { display: none !important; }'}</style>
    {children}
  </>);
}
