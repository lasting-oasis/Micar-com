import { useEffect, useState } from 'react';

const size = () => ({ W: window.innerWidth, H: window.innerHeight });
/** The page's size as it is now, for what is placed by it: a phone is turned while nothing else would draw the screen again. */
export function usePage(): { W: number; H: number } {
  const [page, setPage] = useState(size);
  useEffect(() => { const f = () => setPage(size()); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return page;
}
/** Whether the page can be seen: not in a tab behind another, nor on a phone that is locked. */
export function useSeen(): boolean {
  const [seen, setSeen] = useState(() => !document.hidden);
  useEffect(() => { const f = () => setSeen(!document.hidden); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, []);
  return seen;
}
