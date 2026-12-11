/** REQ-571: with no delivery address the place is the CarmaCars pickup address, never just "our location". */
export const ourPlace = (place: string | null, address: string | null) => place ?? (address ? `Our location, ${address}` : null);
