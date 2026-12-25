/** REQ-1186: a car with a VIN or plate is added with its registration (it goes to the fleet insurer); null when it is there. */
export const permitMissing = (mode: string, hasPermit: boolean): string | null => (mode === 'none' || hasPermit ? null
  : 'Upload the ownership permit (the registration): read it with the camera, or choose the file under Documents.');
