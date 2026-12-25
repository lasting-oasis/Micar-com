/** A time in seconds as every screen shows it: m:ss.hh from a minute, else seconds to the hundredth; rounded once to the
 *  hundredth, so 119.997 reads 2:00.00 (never 1:60.00). */
export const fmtTime = (s: number): string => {
  const c = Math.round(s * 100), m = Math.floor(c / 6000), r = (c - m * 6000) / 100;
  return m ? `${m}:${r.toFixed(2).padStart(5, '0')}` : r.toFixed(2);
};
