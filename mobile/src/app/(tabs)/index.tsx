import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { RatingDot, TimeStrip } from '../../components/Conditions';
import { alertWhen } from '../../components/NwsAlerts';
import { API_URL } from '../../lib/api';
import { dayTimeHST } from '../../lib/format';
import { ISLANDS, DEFAULT_ISLAND, isIsland, islandName, islandOf, plain, saveIsland, savedIsland } from '../../lib/islands';
import { finishLaunch, launchProgress } from '../../lib/launch';
import { setMode, useMode } from '../../lib/prefs';
import { CLARITY_FT, SORTS, areaName, bestRating, headline, slotAt, slotLabel, sortSpots, surfText, turning, type Sort } from '../../lib/rank';
import type { Activity, IslandId, NwsAlert, Spot, SpotConditions } from '../../lib/types';
import { useConditions, useSpots } from '../../lib/useConditions';
import {
  Body,
  Chip,
  ChevronRight,
  Disclaimer,
  Display,
  Dropdown,
  ModeSwitch,
  Screen,
  SearchIcon,
  Src,
  StatusBanner,
  WarnIcon,
  color,
  font,
  l,
  radius,
} from '../../design';

export default function Home() {
  const params = useLocalSearchParams<{ mode?: Activity; island?: string }>();
  const mode = useMode();
  const { spots, offlineSince, failed } = useSpots();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('best');
  const [picked, setPicked] = useState('now');

  // A link can open Home on Dive or Fish.
  useEffect(() => {
    if (params.mode === 'dive' || params.mode === 'fish') setMode(params.mode);
  }, [params.mode]);

  // The link's island wins, then the one picked last time.
  const [saved, setSaved] = useState<IslandId | null>(null);
  const island = isIsland(params.island) ? params.island : saved;
  useEffect(() => {
    savedIsland().then(setSaved);
  }, []);

  const q = plain(query.trim());
  const here = useMemo(() => (spots ?? []).filter((s) => islandOf(s) === island), [spots, island]);
  const local = useMemo(() => here.filter((s) => s.activities.includes(mode)), [here, mode]);
  // A search looks on every island; browsing stays on the chosen one.
  const found = useMemo(
    () => (q ? (spots ?? []).filter((s) => s.activities.includes(mode) && (plain(s.name).includes(q) || plain(s.area).includes(q))) : local),
    [spots, local, mode, q],
  );
  // Both activities load for the island, so switching is instant, plus what a
  // real search turns up (one or two letters match half the state).
  const wanted = useMemo(() => [...new Set([...here, ...(q.length > 2 ? found : [])])], [here, found, q]);
  const { conds, settled, offline } = useConditions(wanted);

  const done = here.filter((s) => settled[s.id]).length;
  const allIn = !!spots && !!island && done === here.length;
  useEffect(() => {
    if (here.length) launchProgress(done, here.length);
    if (allIn || failed) finishLaunch();
  }, [done, here.length, allIn, failed]);

  const pickIsland = (id: IslandId) => {
    setQuery('');
    setSaved(id);
    saveIsland(id);
    router.setParams({ island: id });
  };

  // Each answer carries the same planning hours, so any one gives the strip.
  const slots = here.map((s) => conds[s.id]?.outlook).filter((o) => !!o).sort((a, b) => b[0].time.localeCompare(a[0].time))[0] ?? [];
  const key = slots.some((o) => !o.now && o.time === picked) ? picked : 'now';
  const slot = slots.find((o) => (key === 'now' ? o.now : o.time === key));
  const when = slot ? slotLabel(slot).spoken : 'now';

  const best = sortSpots(local, conds, mode, key, 'best')[0];
  const rows = sortSpots(found, conds, mode, key, sort);
  const offlineAt = offlineSince ?? Object.values(offline).sort()[0] ?? null;
  const head = offlineAt
    ? { title: 'No connection', text: `Showing what was saved on this phone ${dayTimeHST(offlineAt).replace(/^Today /, 'today at ')}. It may have changed since.` }
    : allIn
      ? headline(best, slotAt(conds[best?.id], key), mode, when)
      : { title: 'Checking the water…', text: here.length ? `${done} of ${here.length} spots checked.` : 'Loading spots.' };
  const turn = allIn && !offlineAt && best && slotAt(conds[best.id], key)?.rating[mode] !== 'Rough' ? turning(conds[best.id], key, mode) : '';

  const noSurf = allIn && local.length > 0 && local.every((s) => conds[s.id] && !conds[s.id].surf?.now);
  const updated = found.flatMap((x) => conds[x.id]?.generatedAt ?? []).sort()[0];
  const counts = (id: IslandId) => (spots ?? []).filter((s) => islandOf(s) === id && s.activities.includes(mode)).length;

  return (
    <Screen gap={16} top={16}>
      <View style={{ gap: 12 }}>
        <View style={l.rowCenter}>
          <Dropdown
            title
            label="Island"
            value={island ?? DEFAULT_ISLAND}
            onChange={pickIsland}
            options={ISLANDS.map((i) => ({ value: i.id, label: i.name, sub: spots ? `${counts(i.id)} ${mode === 'dive' ? 'dive' : 'fishing'} ${counts(i.id) === 1 ? 'spot' : 'spots'}` : undefined }))}
          />
          <Text style={s.brand}>Clearside</Text>
        </View>
        <View style={s.search}>
          <SearchIcon color={color.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Find a spot on any island"
            placeholderTextColor={color.muted}
            accessibilityLabel="Find a spot on any island"
            style={s.searchInput}
          />
        </View>
        <ModeSwitch mode={mode} onChange={setMode} />
      </View>

      {failed && (
        <StatusBanner title="Can't load spots">{`Can't reach the conditions server${API_URL ? ` at ${API_URL}` : ''}. Check your connection and open the app again.`}</StatusBanner>
      )}

      {!failed && !q && (
        <View style={{ gap: 14 }}>
          <View accessibilityLiveRegion="polite">
            <Display heading style={s.headline}>{head.title}</Display>
            <Body style={{ fontSize: 16, lineHeight: 22, color: color.muted, marginTop: 4 }}>{head.text}{turn}</Body>
          </View>
          {slots.length > 0 && !offlineAt && <TimeStrip slots={slots} selected={key} onSelect={setPicked} rating={(k) => bestRating(local, conds, mode, k)} />}
          <IslandAlerts spots={local} conds={conds} mode={mode} />
        </View>
      )}

      {!spots && !failed && <ActivityIndicator color={color.accent} />}

      {spots && (
        <View style={[l.card, { gap: 0, paddingVertical: 12 }]}>
          <View style={l.rowCenter}>
            <Display heading style={{ fontSize: 20 }}>
              {found.length} {q ? 'found' : found.length === 1 ? 'spot' : 'spots'}
            </Display>
            <Dropdown label="Sort" value={sort} onChange={setSort} options={SORTS} />
          </View>
          {found.length === 0 ? (
            <Body style={{ color: color.muted, paddingVertical: 14 }}>No {mode === 'dive' ? 'dive' : 'fishing'} spots {q ? 'match that search' : 'here yet'}.</Body>
          ) : (
            <View style={s.cols} importantForAccessibility="no-hide-descendants" aria-hidden>
              <Src style={{ flex: 1 }}>Spot</Src>
              {mode === 'dive' && <Src style={[s.num, s.see]}>See, ft</Src>}
              <Src style={[s.num, s.wind]}>Wind, mph</Src>
              <Src style={[s.num, s.surf]}>Surf, ft</Src>
            </View>
          )}
          {rows.map((spot) => (
            <SpotRow key={spot.id} spot={spot} c={conds[spot.id]} done={!!settled[spot.id]} mode={mode} slotKey={key} showIsland={!!q} />
          ))}
          {found.length > 0 && (
            <View style={{ gap: 6, paddingTop: 12 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <Chip tone="estimate">Estimate</Chip>
                <Src style={{ flex: 1, minWidth: 200 }}>
                  Ratings{mode === 'dive' ? ' and visibility are' : ' are'} our estimate, low confidence. Wind is {key === 'now' ? 'measured nearby or the NWS forecast' : 'the NWS forecast'}. Surf is the NWS forecast for the exposed shore.
                </Src>
              </View>
              {noSurf && !q && island && <Src>NWS has no current surf height forecast for these spots, so none is rated above Fair.</Src>}
              {updated && <Src>Updated {dayTimeHST(updated).replace(/^Today /, 'today ')}.</Src>}
            </View>
          )}
        </View>
      )}

      <Disclaimer>
        Planning info only, not a safety guarantee. Always check conditions in person.{' '}
        <Link href="/about" style={{ color: color.accent, textDecorationLine: 'underline' }}>
          Sources & safety
        </Link>
      </Disclaimer>
    </Screen>
  );
}

const SMALL_CRAFT = /small craft/i;
const LEVEL = { warning: 0, watch: 1, advisory: 2, statement: 3 } as const;

/** Official NWS alerts for the island's spots, worst first, each opening a spot it covers. */
function IslandAlerts({ spots, conds, mode }: { spots: Spot[]; conds: Record<string, SpotConditions>; mode: Activity }) {
  const byEvent = new Map<string, { a: NwsAlert; spots: Spot[] }>();
  for (const spot of spots)
    for (const a of conds[spot.id]?.alerts?.items ?? []) {
      const hit = byEvent.get(a.event);
      if (!hit) byEvent.set(a.event, { a, spots: [spot] });
      else if (!hit.spots.includes(spot)) hit.spots.push(spot);
    }
  const list = [...byEvent.values()].sort((x, y) => LEVEL[x.a.level] - LEVEL[y.a.level] || Number(SMALL_CRAFT.test(x.a.event)) - Number(SMALL_CRAFT.test(y.a.event)));
  const unchecked = spots.some((s) => conds[s.id]?.alerts?.status === 'unavailable');
  if (!list.length && !unchecked) return null;
  return (
    <View style={{ gap: 8 }}>
      {unchecked && (
        <StatusBanner title="NWS alerts could not be checked">
          Look at{' '}
          <Text accessibilityRole="link" style={{ textDecorationLine: 'underline' }} onPress={() => Linking.openURL('https://www.weather.gov/hfo/')}>weather.gov/hfo</Text>
          {' '}for High Surf and other warnings before you go.
        </StatusBanner>
      )}
      {list.map(({ a, spots: hit }) => {
        const solid = a.level === 'warning';
        const fg = solid ? color.onAccent : color.warnInk;
        const areas = [...new Set(hit.map(areaName))];
        return (
          <Link key={a.event} href={{ pathname: '/spot/[id]', params: { id: hit[0].id, mode } }} asChild>
            <Pressable accessibilityRole="link" style={StyleSheet.flatten([s.alert, solid && { backgroundColor: color.danger, borderColor: color.danger }])}>
              <WarnIcon color={fg} size={22} />
              <View style={{ flex: 1 }}>
                <Body style={{ fontFamily: font.bodySemi, color: fg }}>{a.event}</Body>
                <Body style={{ fontSize: 14, lineHeight: 19, color: fg }}>
                  {(a.summary ?? (areas.length > 2 ? `${hit.length} spots` : areas.join(', '))).replace(/\.$/, '')}. {alertWhen(a)}.
                </Body>
              </View>
              <ChevronRight color={fg} />
            </Pressable>
          </Link>
        );
      })}
    </View>
  );
}

function SpotRow({ spot, c, done, mode, slotKey, showIsland }: { spot: Spot; c?: SpotConditions; done: boolean; mode: Activity; slotKey: string; showIsland: boolean }) {
  const o = slotAt(c, slotKey);
  const r = o?.rating[mode] ?? null;
  const word = r ?? (c || done ? 'Not rated' : 'Checking…');
  // Small craft advisories are about boats and up most of the year; the banner above still lists them.
  // And an alert for other shores in the same wide zone isn't about this spot.
  const alert = r !== 'Rough' ? undefined : c?.alerts?.items.find((a) => !SMALL_CRAFT.test(a.event));
  const see = o?.clarity ? CLARITY_FT[o.clarity] : '–';
  const wind = o?.wind ? String(o.wind.mph) : '–';
  const surf = surfText(o);
  const where = showIsland ? `${islandName(islandOf(spot))}, ${areaName(spot)}` : areaName(spot);
  return (
    <Link href={{ pathname: '/spot/[id]', params: { id: spot.id, mode } }} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={[
          spot.name, where, word, alert?.event,
          mode === 'dive' && o?.clarity && `visibility ${see} feet`,
          o?.wind && `wind ${wind} miles an hour`,
          o?.surf && `surf ${surf} feet`,
        ].filter(Boolean).join(', ')}
        style={s.row}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Display style={{ fontSize: 17, lineHeight: 21 }}>{spot.name}</Display>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
            <RatingDot rating={r} size={11} />
            <Body style={{ fontSize: 14, color: color.muted, flexShrink: 1 }}>{word} · {where}</Body>
          </View>
          {alert && <Body style={{ fontSize: 14, fontFamily: font.bodySemi, color: color.warnText, marginTop: 1 }}>{alert.event}</Body>}
        </View>
        {mode === 'dive' && <Text style={[s.val, s.see]}>{see}</Text>}
        <Text style={[s.val, s.wind]}>{wind}</Text>
        <Text style={[s.val, s.surf]}>{surf}</Text>
      </Pressable>
    </Link>
  );
}

const s = StyleSheet.create({
  brand: { fontFamily: font.bodySemi, fontSize: 14, color: color.muted },
  headline: { fontSize: 30, lineHeight: 34 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, backgroundColor: color.card, borderWidth: 1.5, borderColor: color.ink, borderRadius: radius.input, paddingHorizontal: 14 },
  // 16 px keeps iPhone Safari from zooming in on focus.
  searchInput: { flex: 1, fontFamily: font.body, fontSize: 16, color: color.ink, height: '100%' },
  alert: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, backgroundColor: color.warnBg, borderWidth: 1.5, borderColor: color.danger, borderRadius: radius.tile, paddingHorizontal: 12, paddingVertical: 8 },
  cols: { flexDirection: 'row', gap: 8, paddingTop: 10, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: color.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 60, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: color.border },
  num: { textAlign: 'right' },
  val: { fontFamily: font.bodySemi, fontSize: 15, color: color.ink, textAlign: 'right' },
  see: { width: 46 },
  wind: { width: 58 },
  surf: { width: 44 },
});
