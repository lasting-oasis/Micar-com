/* A suite of the driving lab: one question about the driving, answered in numbers. Each is a file in lab/suites/ that exports `suite`;
   the lab finds it there. Its short form runs with the normal tests (suites.test.ts) and answers in a few seconds; `full` is for the
   command line (pnpm --filter @micar/sim lab), which writes the rows down. No DOM; reads the tracks from disk, nothing else. */
export type Row = Record<string, string | number | boolean | null>;
export type Check = { name: string; ok: boolean; got: string; want: string };
export type SuiteResult = { rows: Row[]; checks: Check[] };
export type Suite = { id: string; /** what it answers, in one line */ about: string; run(full: boolean): SuiteResult };

/** Collects a suite's rows and checks. */
export class Report implements SuiteResult {
  rows: Row[] = []; checks: Check[] = [];
  row(r: Row): void { this.rows.push(r); }
  check(name: string, ok: boolean, got: unknown, want: string): void { this.checks.push({ name, ok, got: typeof got === 'number' ? String(+got.toPrecision(6)) : String(got), want }); }
}
export const RATES = [30, 60, 75, 90, 120, 144, 165, 240];
export const toCsv = (rows: Row[]): string => {
  const cols = [...new Set(rows.flatMap(r => Object.keys(r)))], q = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [cols.map(q).join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\n') + '\n';
};
