import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LINK_BUSY, LINK_IP_BUSY } from '../accounts';
import { EVENTS } from '../data';
import { partPrice, validateEnter } from '../payout';
import { RENTAL_DENIED, VISITOR_DENIED } from '../stripFlow';
import { TESTER_OFF, TESTER_REFUSED } from '../tester';
import { refusalText } from '../testerKey';
import { SERVER_SAYS, heard } from './server';

const read = (f: string) => readFileSync(path.resolve(process.cwd(), f), 'utf8');
/** every sentence written out in `deny('…')` or `reason: '…'` */
const said = (src: string, re: RegExp) => [...src.matchAll(re)].map(m => m[2]);

describe("the server's refusals in Spanish", () => {
  it('every one a player of the Strip can be told is there: read from the server itself', () => {
    const all = [
      ...said(read('server.ts'), /\bdeny\((['"])((?:(?!\1).)+)\1\)/g), ...said(read('server.ts'), /'strip_denied', \{ reason: (['"])((?:(?!\1).)+)\1/g),
      ...said(read('src/world/rental.ts'), /ok: false, reason: (['"])((?:(?!\1).)+)\1 \};/g), ...said(read('src/world/accounts.ts'), /ok: false, reason: (['"])((?:(?!\1).)+)\1 \};/g),
      ...said(read('src/bay/order.ts'), /refused\([^;]*?(['"])([A-Z](?:(?!\1).)+\.)\1\)/g), // a line of a work order: the server passes its reason on
      ...said(read('src/store.ts'), /heard\(getLang\(\), (?:d\?\.reason \|\| )?(['"])((?:(?!\1).)+)\1\)/g), // the page's own two
      RENTAL_DENIED, VISITOR_DENIED, TESTER_OFF, TESTER_REFUSED, LINK_BUSY, LINK_IP_BUSY, ...said(read('server.ts'), /const TESTER_NO_ACCOUNT = (['"])((?:(?!\1).)+)\1/g),
    ];
    expect(new Set(all).size).toBeGreaterThan(39); expect(all).toContain('Too many lines.'); expect(all).toContain('That fault is already fixed.');
    for (const s of all) { expect(SERVER_SAYS[s], s).toBeTruthy(); expect(heard('es', s)).not.toBe(s); expect(heard('en', s)).toBe(s); }
  });
  it('and the ones with a name or a number in them', () => {
    const late = EVENTS.find(e => e.stage === 5)!, no = validateEnter('strip', late, 1); expect(no.ok).toBe(false);
    expect(heard('es', (no as { reason: string }).reason)).toBe(`${late.name} se abre en la etapa 5.`);
    const part = partPrice('perf.engine', 3, 1) as { ok: boolean; reason?: string }; expect(part.ok).toBe(false); expect(heard('es', part.reason!)).toMatch(/^Requiere la etapa \d\.$/);
    expect(heard('es', refusalText({ ok: false, why: 'locked', retryMs: 59_000 }))).toBe('Demasiadas claves incorrectas. Inténtelo de nuevo en 1 minuto.');
    expect(heard('es', refusalText({ ok: false, why: 'locked', retryMs: 9 * 60_000 }))).toBe('Demasiadas claves incorrectas. Inténtelo de nuevo en 9 minutos.');
  });
  it('a sentence it does not know is said as it came', () => { expect(heard('es', 'Fix first: Brakes')).toBe('Fix first: Brakes'); });
});
