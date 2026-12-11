import { redirect } from 'next/navigation';

// REQ-574: the customer tablet is the full-screen /kiosk.
export default function InPerson() {
  redirect('/kiosk');
}
