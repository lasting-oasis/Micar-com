import { describe, expect, it } from 'vitest';
import { Entries, type Word } from './entries';

const enter = (key: string, who?: string): Word => ({ ev: 'enter_event', msg: { eventId: 'royal_drag', key }, ...(who ? { who } : {}) });
const quit = (key: string, restart = false): Word => ({ ev: 'quit_event', msg: { eventId: 'royal_drag', key, ...(restart ? { restart: true } : {}) } });
/** A line to a server: what came through, and how it answers. */
const line = (answers = true) => {
  const L = { up: true, answers, sent: [] as string[], acks: [] as ((a: unknown) => void)[], refused: [] as string[] };
  const E = new Entries((w, a) => { if (!L.up) return false; L.sent.push([w.ev, w.msg.key ?? w.msg.eventId ?? w.msg.won, ...(w.msg.restart ? ['restart'] : [])].join(' ')); L.acks.push(a); return true; }, k => { L.refused.push(k); }, () => L.answers);
  return { L, E, took: () => L.sent.splice(0) };
};

describe('what the server hears of a run besides its result', () => {
  it('a start that has no answer is said again on each new connection, until it has one', () => {
    const { L, E, took } = line(); E.say(enter('a')); expect(took()).toEqual(['enter_event a']);
    E.again(); E.again(); expect(took()).toEqual(['enter_event a', 'enter_event a']);
    for (const junk of [null, 'x', {}, { ok: 1 }]) L.acks[2](junk); E.again(); expect(took()).toEqual(['enter_event a']); // that was no answer
    L.acks[3]({ ok: true }); E.again(); expect(took()).toEqual([]); expect(L.refused).toEqual([]);
  });
  it('a race that is not entered after all is told once, by its name, and not said again', () => {
    const { L, E, took } = line(); E.say(enter('a')); E.again(); L.acks[0]({ ok: false }); L.acks[1]({ ok: false });
    expect(L.refused).toEqual(['a']); took(); E.again(); expect(took()).toEqual([]);
  });
  it('a race given up without a connection is given up on the next one, and all of it is said in its order: closed before the next one opens', () => {
    const { L, E, took } = line(); E.say(enter('a')); L.acks[0]({ ok: true }); took();
    L.up = false; E.say(quit('a')); expect(took()).toEqual([]);
    L.up = true; E.again(); expect(took()).toEqual(['quit_event a']); L.acks[1]({ ok: true }); E.again(); expect(took()).toEqual([]);
    // a line that stands still while the page thinks it is up: a race given up, begun again, and given up for good
    E.say(quit('a', true)); E.say(enter('b')); E.say(quit('b')); took(); E.again(); expect(took()).toEqual(['quit_event a restart', 'enter_event b', 'quit_event b']);
  });
  it('a server from before it answered hears each word once: a start said again would start its clock again', () => {
    const { L, E, took } = line(false); E.say(enter('a')); E.again(); expect(took()).toEqual(['enter_event a']);
    L.up = false; E.say(quit('a')); L.up = true; E.again(); E.again(); expect(took()).toEqual(['quit_event a']); // it closes the race that is on there
    L.answers = true; E.say(enter('b')); L.answers = false; took(); E.again(); L.answers = true; E.again(); expect(took()).toEqual([]); // one that heard of the race, then one from before it
  });
  it('an outrun lost without a connection is told once on the next one', () => {
    const { L, E, took } = line(); L.up = false; E.say({ ev: 'finish_outrun', msg: { won: false } }); L.up = true; E.again(); E.again(); expect(took()).toEqual(['finish_outrun false']);
  });
  it('an outrun that was won is said until it is answered, by a name of its own; a server that does not answer hears it once', () => {
    const { L, E, took } = line(); E.say({ ev: 'finish_outrun', msg: { won: true, key: 'w' } }); E.again(); expect(took()).toEqual(['finish_outrun w', 'finish_outrun w']); L.acks[1]({ ok: true }); E.again(); expect(took()).toEqual([]);
    L.up = false; E.say({ ev: 'finish_outrun', msg: { won: true, key: 'x' } }); L.up = true; E.again(); expect(took()).toEqual(['finish_outrun x']); L.acks[2]({ ok: false }); E.again(); expect(took()).toEqual([]);
    const old = line(false); old.E.say({ ev: 'finish_outrun', msg: { won: true, key: 'y' } }); old.E.again(); expect(old.took()).toEqual(['finish_outrun y']);
  });
  it("the page has become another account's, or a guest's: nothing is said for the driver before; a guest who signed in since is still the same one", () => {
    const { E, took } = line(); E.say(enter('a', 'ana')); took(); E.again('bo'); E.again('ana'); expect(took()).toEqual([]);
    E.say(enter('b', 'ana')); took(); E.again(undefined); E.again('ana'); expect(took()).toEqual([]);
    E.say(enter('c')); took(); E.again('ana'); expect(took()).toEqual(['enter_event c']);
    E.clear(); E.again('ana'); expect(took()).toEqual([]);
  });
});
