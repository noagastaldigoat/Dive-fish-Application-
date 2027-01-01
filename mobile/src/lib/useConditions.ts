import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getConditions, getSpots } from './api';
import type { Spot, SpotConditions } from './types';

/** Tabs stay open in the background, so coming back to one asks again after this long. */
const REFRESH_MS = 10 * 60_000;

export function useSpots() {
  const [spots, setSpots] = useState<Spot[] | null>(null);
  const [offlineSince, setOfflineSince] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    getSpots()
      .then((r) => {
        setSpots(r.data.spots);
        if (r.offline) setOfflineSince(r.savedAt);
      })
      .catch(() => setFailed(true));
  }, []);
  return { spots, offlineSince, failed };
}

/**
 * Conditions for a set of spots. Each is asked for once, then again when the
 * screen is reopened with data over ten minutes old. `settled` lists the spots
 * that have answered or failed, so a screen can wait before ranking them.
 */
export function useConditions(wanted: Spot[]) {
  const [conds, setConds] = useState<Record<string, SpotConditions>>({});
  const [settled, setSettled] = useState<Record<string, true>>({});
  /** When each offline copy was saved. Cleared when the spot loads live again. */
  const [offline, setOffline] = useState<Record<string, string>>({});
  const asked = useRef(new Map<string, number>());
  const [visit, setVisit] = useState(0);
  useFocusEffect(useCallback(() => setVisit((n) => n + 1), []));

  const ids = wanted.map((s) => s.id).join(',');
  useEffect(() => {
    for (const id of ids ? ids.split(',') : []) {
      if (Date.now() - (asked.current.get(id) ?? 0) < REFRESH_MS) continue;
      asked.current.set(id, Date.now());
      getConditions(id)
        .then((c) => {
          setConds((m) => ({ ...m, [id]: c.data }));
          setOffline(({ [id]: _, ...rest }) => (c.offline ? { ...rest, [id]: c.savedAt } : rest));
          if (c.offline) asked.current.delete(id);
        })
        .catch(() => asked.current.delete(id))
        .finally(() => setSettled((m) => ({ ...m, [id]: true })));
    }
  }, [ids, visit]);

  return { conds, settled, offline };
}
