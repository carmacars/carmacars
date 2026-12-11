// REQ-862 (Dec 11): a promise a person waits on answers within ms, else the late answer. The work itself is not cut off.
export async function answerWithin<T>(work: Promise<T>, ms: number, late: () => T): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const timer = new Promise<T>((res) => { t = setTimeout(() => res(late()), ms); });
  try { return await Promise.race([work, timer]); } finally { clearTimeout(t); }
}
