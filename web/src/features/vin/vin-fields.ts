// REQ-194: every place on the site where a person types a VIN has the camera and photo reader (VinScan, directly or through
// VinEntry or the Act form's "vin" field). This list is what vin-fields.test.ts checks: each file must use the reader, and a
// file that asks for a VIN and is not here fails the test, so a new VIN field cannot be added without the camera.
export const VIN_FIELDS: Array<{ file: string; where: string; reader: 'VinScan' | 'VinEntry' | "type: 'vin'" }> = [
  { file: 'src/features/vin/VinEntry.tsx', where: 'Add a car (Admin, staff, owner), the car form', reader: 'VinScan' },
  { file: 'src/features/supply/AddCarForm.tsx', where: 'Add a car for an owner (Admin and staff)', reader: 'VinEntry' },
  { file: 'src/features/owner-billing/AddOwnerCar.tsx', where: 'Add a car (owner portal)', reader: 'VinEntry' },
  { file: 'src/features/owner/ApplyWizard.tsx', where: 'The owner application (the first car and each other car)', reader: 'VinScan' },
  { file: 'src/features/owner/EarningsCalculator.tsx', where: 'The earnings calculator', reader: 'VinScan' },
  { file: 'src/features/vehicles/Registration.tsx', where: 'The car page: registration and VIN', reader: 'VinScan' },
  { file: 'src/features/onboarding/VinList.tsx', where: 'Add cars from a list of VINs (owner, staff and Admin)', reader: 'VinScan' },
  { file: 'src/features/agreements/AgreementActions.tsx', where: 'The agreement: edit the car and fill a missing VIN', reader: 'VinScan' },
  { file: 'src/app/admin/listings/page.tsx', where: 'Admin: Start a listing', reader: "type: 'vin'" },
  { file: 'src/app/admin/vehicles/page.tsx', where: 'Admin: Start a listing (cars)', reader: "type: 'vin'" },
  { file: 'src/app/staff/listings/page.tsx', where: 'Staff (Fleet): Start a listing', reader: "type: 'vin'" },
  { file: 'src/features/vehicle-page/VehiclePage.tsx', where: 'The car page: add the VIN', reader: "type: 'vin'" }
];
/** Files that mention a VIN but are not a place a VIN is typed (searches, read-only displays, the reader itself). */
export const VIN_NOT_FIELDS = [
  'src/features/vin/VinScan.tsx', 'src/features/vin/vin-read.ts', 'src/features/vin/vin-fields.ts', 'src/features/vin/vin-fields.test.ts',
  'src/app/admin/search/page.tsx', 'src/app/staff/page.tsx', 'src/app/staff/owners/page.tsx', 'src/app/staff/cars/page.tsx',
  'src/app/admin/owners/[id]/page.tsx', 'src/app/staff/owners/[id]/page.tsx', 'src/app/admin/applications/[id]/page.tsx', 'src/app/owner/sign/page.tsx',
  'src/features/rideshare/Letters.tsx', 'src/features/owner-billing/OwnerReview.tsx', 'src/features/onboarding/GovFormEditor.tsx', 'src/features/vehicles/PermitScan.tsx',
  'src/features/vehicles/PermitBulk.tsx', 'src/features/admin/Similarity.tsx', 'src/app/api/vin/read/route.ts'
];
