// Copied from web/src/features/supply/renter-contact.ts (REQ-842 slice 2, trips): a pure rule file, kept the same as the website's. Change both together.
// Add a rental: when the renter must be reachable (migration 2310, REQ-607 in 5560). A rental needs only the renter's
// name (and the date of birth unless an insurer pays): no account, phone or email, unless the renter pays by a payment
// link or a saved card. The database enforces the same rule; this keeps the form honest.

export interface RenterContactCase {
  /** the "paid by" choice on the form */ paidBy: string;
  /** the "Blocks the car's calendar" box */ blocks: boolean;
  /** an Admin's placeholder booking */ placeholder?: boolean;
  /** the rental has already ended (2740) */ past?: boolean;
  /** "Do not email the renter" is ticked (2740) */ doNotEmail?: boolean;
}

/** True when the renter's email may be left empty (migration 2740): the rental already ended, is billed to an insurer, or "Do not email the renter" is ticked. */
export function emailOptional(c: RenterContactCase): boolean {
  return c.paidBy === 'insurer' || !!c.past || !!c.doNotEmail;
}

export const EMAIL_OPTIONAL_NOTE = 'No email needed here: the rental has ended, is billed to an insurer, or "Do not email the renter" is ticked. The agreement is signed online, so nothing is sent until you add an email later.';

/** True when the renter's email and phone are optional. REQ-607 (Dec 4, the owner: "U can sign an agreement without an
 *  email or phone number"): any rental, insurer-billed or not, on the calendar or off, unless the renter pays by a payment
 *  link or a saved card (those need an email). The renter signs in person on the staff device. */
export function contactOptional(c: RenterContactCase): boolean {
  return c.paidBy !== 'link' && c.paidBy !== 'card_on_file' && !c.placeholder;
}

/** True when the renter's date of birth is optional (migration 2510): the rent is billed to an insurer. The name is still needed. */
export function dobOptional(c: RenterContactCase): boolean {
  return c.paidBy === 'insurer';
}

export const DOB_OPTIONAL_HINT = 'Optional when billed to an insurer. Decides the young driver fee';

export const CONTACT_OPTIONAL_NOTE = 'Billed to an insurer and not on the calendar: the renter needs only a name. No email, phone or account. Nothing is sent to the renter without one.';

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export interface NewRenterFields { full_name?: string; date_of_birth?: string; email?: string; mobile?: string }

/** The first problem with a new renter's details, in words, or null. */
export function renterProblem(f: NewRenterFields, c: RenterContactCase): string | null {
  const email = (f.email ?? '').trim();
  const mobile = (f.mobile ?? '').trim();
  if (dobOptional(c)) {
    if (!(f.full_name ?? '').trim()) return 'Enter the renter\'s full legal name.';
  } else if (!(f.full_name ?? '').trim() || !(f.date_of_birth ?? '').trim()) return 'Enter the renter\'s full legal name and date of birth.';
  if (contactOptional(c)) {
    if (email && !EMAIL.test(email)) return 'The email address does not look right: correct it, or leave it empty.';
    return null;
  }
  if (emailOptional(c)) {
    if (email && !EMAIL.test(email)) return 'The email address does not look right: correct it, or leave it empty.';
    // an upcoming or underway rental that is not billed to an insurer still needs a way to reach the renter
    if (!email && !mobile && c.paidBy !== 'insurer' && !c.past) return 'Enter the renter\'s email address or phone number.';
    return null;
  }
  if (!email || !EMAIL.test(email)) return 'Enter the renter\'s email address (like name@example.com).';
  if (!mobile) return 'Enter the renter\'s phone number.';
  return null;
}
