// The website's pure helper files the owners area reads (relative imports only inside them, no packages).
// The integrator: add web/src/features/vin, features/vehicles and features/info to metro.config.js watchFolders if not there yet.
export { MAKES, yearChoices } from '../../../../../../web/src/features/vin/vin.ts';
export { permitScore, type PermitRead } from '../../../../../../web/src/features/vehicles/permit-read.ts';
export { infoText } from '../../../../../../web/src/features/info/text.ts';
export { fitScale, LONG_SIDE, QUALITIES } from '../../../../../../web/src/features/uploads/formats.ts';
