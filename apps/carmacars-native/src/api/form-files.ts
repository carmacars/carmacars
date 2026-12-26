// REQ-1321 (Dec 26 2026): files in a form. Expo 58 puts its own fetch in the place of React Native's, and that one refuses a part
// given as { uri, name, type } ("Unsupported FormDataPart implementation"): no photo, document or voice note left the app, and it
// said there was no connection. A part that can hand over its bytes is taken, so every such part gets that here, in one place, just
// before it is sent. No native modules: the reading is handed in (native.ts), so the unit test runs Expo's own code in Node.

export type ReadFile = (uri: string) => Promise<Uint8Array>;
type FilePart = { uri: string; name?: string; type?: string };
const isFile = (v: unknown): v is FilePart => !!v && typeof v === 'object' && typeof (v as FilePart).uri === 'string' && !('bytes' in v);

/** The form's own parts changed in place; `failed` is called when a file cannot be read (it is gone from the phone). */
export function openFiles(form: FormData, read: ReadFile, failed: () => void): void {
  for (const p of (form as unknown as { _parts?: Array<[string, unknown]> })._parts ?? []) {
    const v = p[1];
    if (!isFile(v)) continue;
    // Expo sends the name percent-encoded: a space would arrive as %20
    p[1] = { uri: v.uri, type: v.type, name: (v.name ?? 'file').replace(/[^\p{L}\p{N}._-]+/gu, '-'),
      bytes: async () => { try { return await read(v.uri); } catch (e) { failed(); throw e; } } };
  }
}
