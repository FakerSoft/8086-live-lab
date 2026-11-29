import { useEffect, useState } from 'react';

export function useMedia(query: string): boolean {
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

/** Tabs layout for phones and tablets. */
export const COMPACT_QUERY = '(max-width: 1099px)';
export const useCompact = () => useMedia(COMPACT_QUERY);
export const useNarrow = () => useMedia('(max-width: 520px)');
