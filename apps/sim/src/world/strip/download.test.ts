import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SILENT_MS, download } from './download';

/** a server whose answer comes in pieces, when they are sent; a request that is dropped fails, as the browser's does */
function line() {
  let to!: ReadableStreamDefaultController<Uint8Array>, answer!: (r: Response) => void, dropped = false;
  const body = new ReadableStream<Uint8Array>({ start(c) { to = c; } });
  vi.stubGlobal('fetch', (_u: string, o?: { signal?: AbortSignal }) => new Promise<Response>((ok, no) => { answer = ok; o?.signal?.addEventListener('abort', () => { dropped = true; no(o.signal!.reason); try { to.error(o.signal!.reason); } catch { /* it is over */ } }); }));
  return { head: (status = 200) => answer(new Response(body, { status })), send: (s: string) => to.enqueue(new TextEncoder().encode(s)), end: () => to.close(), get dropped() { return dropped; } };
}
const settled = (p: Promise<Blob>) => { const o: { text?: string; error?: string } = {}; void p.then(async b => { o.text = await b.text(); }, e => { o.error = String(e); }); return o; };

describe('a file of the Strip', () => {
  beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('that is never answered is given up, and its request dropped: whoever waits for it is told, and the next one asks anew', async () => {
    const l = line(), o = settled(download('/a.json')); await vi.advanceTimersByTimeAsync(SILENT_MS - 1); expect(o).toEqual({}); await vi.advanceTimersByTimeAsync(1); expect(o.error).toContain('/a.json'); expect(l.dropped).toBe(true);
  });
  it('and one that stops half way too', async () => {
    const l = line(), o = settled(download('/a.json')); l.head(); l.send('{"a":'); await vi.advanceTimersByTimeAsync(SILENT_MS + 1); expect(o.error).toContain('/a.json'); expect(l.dropped).toBe(true);
  });
  it('takes as long as it takes over a slow line: it is the silence that is counted', async () => {
    const l = line(), o = settled(download('/a.json')); l.head(); for (const s of ['{"a"', ':', '[1,', '2]', '}']) { await vi.advanceTimersByTimeAsync(SILENT_MS * .8); l.send(s); } l.end();
    await vi.advanceTimersByTimeAsync(1); vi.useRealTimers(); await vi.waitFor(() => expect(o).toEqual({ text: '{"a":[1,2]}' })); expect(l.dropped).toBe(false);
  });
  it('a refusal is a failure at once', async () => { const l = line(), o = settled(download('/a.json')); l.head(404); await vi.advanceTimersByTimeAsync(1); expect(o.error).toContain('404'); });
  it('a page that slept meanwhile (a phone was locked) has not waited: its timer comes late, and the line gets its time again. If it died meanwhile, that is said after it', async () => {
    const sleep = () => { vi.setSystemTime(Date.now() + 60_000); }; // (the clock goes on, the timers do not)
    const a = line(), o = settled(download('/a.json')); a.head(); await vi.advanceTimersByTimeAsync(5000); sleep(); await vi.advanceTimersByTimeAsync(SILENT_MS); expect([o, a.dropped]).toEqual([{}, false]); a.send('{}'); a.end(); await vi.advanceTimersByTimeAsync(1); vi.useRealTimers(); await vi.waitFor(() => expect(o).toEqual({ text: '{}' }));
    vi.useFakeTimers(); const b = line(), q = settled(download('/b.json')); sleep(); await vi.advanceTimersByTimeAsync(SILENT_MS); expect([q, b.dropped]).toEqual([{}, false]); await vi.advanceTimersByTimeAsync(SILENT_MS); expect(q.error).toContain('/b.json'); expect(b.dropped).toBe(true);
  });
});
