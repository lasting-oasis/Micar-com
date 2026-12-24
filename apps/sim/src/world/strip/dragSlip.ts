/* A drag run's time slip: the reaction, the elapsed time, the marks along the strip and the trap speed.
   Pure: no THREE, no DOM. Times are kept from the green, as the race clock runs; the slip reads them from the car's own start. */

/** Metres from the start line: 60 ft, the eighth and the quarter mile; the trap is the strip's last 66 ft. */
export const SIXTY_FT = 18.288, EIGHTH = 201.168, QUARTER = 402.336, TRAP_M = 20.1168;
export type MarkId = 'ft60' | 'eighth' | 'quarter' | 'trap';
/** `rt`: when the throttle first went down after the green (0: it was down already); `t`: when the car reached the mark. */
export type Slip = { rt: number | null; marks: { id: MarkId; m: number; t: number | null }[] };

/** The marks between the start of a strip `lenM` long and its finish; the finish is the run's own time (so a quarter-mile strip has no quarter mark). */
export function newSlip(lenM: number): Slip {
  const all: [MarkId, number][] = [['ft60', SIXTY_FT], ['eighth', EIGHTH], ['quarter', QUARTER], ['trap', lenM - TRAP_M]];
  return { rt: null, marks: all.filter(([, m]) => m > 0 && m < lenM - 1).sort((a, b) => a[1] - b[1]).map(([id, m]) => ({ id, m, t: null })) };
}

/** The slip as it is read: seconds from the car's own start, and the average speed through the trap in m/s; null where the car did not get. */
export type SlipRead = { rt: number | null; et: number | null; trap: number | null } & Record<'ft60' | 'eighth' | 'quarter', number | null>;
export function readSlip(s: Slip, ft: number | null, lenM: number): SlipRead {
  const from = (t: number | null) => t == null || s.rt == null ? null : t - s.rt, at = (id: MarkId) => s.marks.find(m => m.id === id) ?? null, tr = at('trap');
  return { rt: s.rt, et: from(ft), ft60: from(at('ft60')?.t ?? null), eighth: from(at('eighth')?.t ?? null), quarter: from(at('quarter')?.t ?? null),
    trap: tr?.t != null && ft != null && ft > tr.t ? (lenM - tr.m) / (ft - tr.t) : null };
}
