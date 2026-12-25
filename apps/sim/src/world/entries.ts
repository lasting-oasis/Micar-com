/* What the server has to hear of a run besides its result (outbox.ts): that it began, that it was given up, and that an outrun was won. A line that
   stands still takes such a word along and nobody is told, so each is kept until it is answered and said again on the next
   connection, in the order they were said: a race given up is closed before the next one opens. The server takes a word that
   comes twice as one (server.ts enter_event, quit_event). A server that does not answer yet hears each word once, as it would
   start a race's clock again. Pure: the socket is given. */

export type Word = {
  ev: 'enter_event' | 'quit_event' | /** one that was won, by a name of its own; a lost one only when there was no connection, as a rental goes back with it */ 'finish_outrun';
  msg: { eventId?: string; key?: string; restart?: true; won?: boolean };
  /** the account it was said on; none: a guest's, who may have signed in since */ who?: string;
};

export class Entries {
  private open: Word[] = []; private readonly heard = new WeakSet<Word>();
  /** `emit` says one word and whether there was a connection; `refused` hears the name of a run that is not entered after all; `answers`: whether this server answers. */
  constructor(private readonly emit: (w: Word, answer: (a: unknown) => void) => boolean, private readonly refused: (key: string) => void, private readonly answers: () => boolean) {}
  say(w: Word): void { this.open.push(w); this.tell(w); }
  /** A new connection, of `who`: what was not answered once more; the words of somebody else, whose page this was, are let go. */
  again(who?: string): void {
    for (const w of [...this.open]) if ((w.who && w.who !== who) || (w.ev === 'enter_event' && this.heard.has(w) && !this.answers())) this.drop(w); else this.tell(w);
  }
  clear(): void { this.open = []; }
  private drop(w: Word): void { this.open = this.open.filter(o => o !== w); }
  private tell(w: Word): void {
    const up = this.emit(w, a => {
      const ok = (a as { ok?: unknown } | null)?.ok; if (typeof ok !== 'boolean' || !this.open.includes(w)) return;
      this.drop(w); if (!ok && w.msg.key) this.refused(w.msg.key);
    });
    if (up) { this.heard.add(w); if (!this.answers() || (w.ev === 'finish_outrun' && !w.msg.key)) this.drop(w); }
  }
}
