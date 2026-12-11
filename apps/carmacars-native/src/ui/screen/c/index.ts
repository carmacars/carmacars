// Loads every counterpart in this folder (each file calls registerClient for the web module of the same path), so
// threads add files without touching a shared list. Metro's require.context is on in Expo (Expo Router uses it).
declare const require: { context(dir: string, deep: boolean, re: RegExp): { keys(): string[]; (k: string): unknown } };
const all = require.context('./', true, /\.tsx$/);
for (const k of all.keys()) all(k);
export {};
