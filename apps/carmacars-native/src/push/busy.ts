// A call is on (ui/clients/sphone/voice.ts says so): nothing opens over it by itself (REQ-1560).
let call = false;
export const setOnCall = (on: boolean) => { call = on; };
export const onCall = () => call;
