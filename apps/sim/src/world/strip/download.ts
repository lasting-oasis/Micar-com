/* A file of a circuit, given up when its line falls silent. A request that is never answered would hold the driver who waits for it, and everybody who asks for the
   same file after that, until the page is loaded anew. It is the silence that counts and not the whole time: over a slow line a file takes as long as it takes;
   and only what the page was awake for: the timer of a phone that was locked meanwhile comes far too late, and then the line gets its time again. */
export const SILENT_MS = 15_000;
export async function download(url: string): Promise<Blob> {
  const off = new AbortController(), parts: BlobPart[] = []; let t: ReturnType<typeof setTimeout> | undefined;
  const heard = (): void => { const at = Date.now(); clearTimeout(t); t = setTimeout(() => { if (Date.now() - at > 1.5 * SILENT_MS) heard(); else off.abort(new Error('no answer: ' + url)); }, SILENT_MS); };
  try {
    heard(); const r = await fetch(url, { signal: off.signal }); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); if (!r.body) return await r.blob();
    for (const rd = r.body.getReader(); ;) { heard(); const { done, value } = await rd.read(); if (done) return new Blob(parts); parts.push(value); }
  } finally { clearTimeout(t); }
}
