// The initials a package signature records (migration 0049): the first letter of each word of the signer's name that
// starts with a letter, at most four, or X. Pure: the signing form and the app's link page (REQ-844) share it.
export const initialsOf = (name: string) => name.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).map((w) => w[0]!.toUpperCase()).join('').slice(0, 4) || 'X';
