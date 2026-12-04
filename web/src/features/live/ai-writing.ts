/** REQ-668: the assistant is writing: the chat is the assistant's and the visitor's message is the last word (a reply on
 *  the server's own model can take minutes). Pure, unit tested (ai-writing.test.ts). */
export function aiWriting(status: string | undefined, msgs: Array<{ sender: string; at: string; pending?: boolean }>, now = Date.now()): boolean {
  if (status !== 'ai') return false;
  const last = [...msgs].reverse().find((m) => m.sender !== 'system');
  return !!last && last.sender === 'visitor' && (Boolean(last.pending) || now - Date.parse(last.at) < 15 * 60_000);
}
