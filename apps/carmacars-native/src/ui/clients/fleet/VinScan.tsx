// Mirrors web/src/features/vin/VinScan.tsx. Build once (REQ-791): the one VIN scanner of the app is src/ui/vin-scan.tsx
// (the live barcode scan as on the site, or a photo read by the site's /api/vin/read), used by every VIN field.
export { VinScan } from '@/ui/vin-scan';
