/** Some catalogue labels name a whole range: this follows one body of the right shape across the years. (The AMG GT here is the sports car, not its four-door relative.) */
export function sameLine(id: string, r: Record<string, string>): boolean {
  if (id === 'audi-rs') return /^RS ?7\b/i.test(r.model);
  if (id === 'bmw-m') return /^M3\b/i.test(r.model);
  if (id === 'mercedes-benz-amg-gt') return /two seater/i.test(r.VClass);
  if (id === 'toyota-gr86') return Number(r.year) >= 2022;
  return true;
}
