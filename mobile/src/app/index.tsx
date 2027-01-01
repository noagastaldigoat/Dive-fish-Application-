import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { getConditions, getSpots, API_URL } from '../lib/api';
import { useAuth } from '../lib/auth';
import { finishLaunch, launchProgress } from '../lib/launch';
import { shortWind } from '../components/LiveCards';
import { DEFAULT_ISLAND, ISLANDS, isIsland, islandName, islandOf, plain, saveIsland, savedIsland } from '../lib/islands';
import type { Activity, IslandId, Spot, SpotConditions } from '../lib/types';
import { dayTimeHST } from '../lib/format';
import { CLARITY_RANGE, cardWaves, facing, nextTideShort, region, spotStatus } from '../lib/present';
import {
  Body,
  Chip,
  Display,
  Disclaimer,
  InfoIcon,
  UserIcon,
  Label,
  ModeSwitch,
  Screen,
  SearchIcon,
  Src,
  StatusBanner,
  color,
  font,
  l,
  radius,
} from '../design';

const REGIONS = ['All', 'West', 'South', 'North', 'East'] as const;
type Region = (typeof REGIONS)[number];

export default function Home() {
  const params = useLocalSearchParams<{ mode?: Activity; island?: string }>();
  const mode: Activity = params.mode === 'fish' ? 'fish' : 'dive';
  const [spots, setSpots] = useState<Spot[] | null>(null);
  const [conds, setConds] = useState<Record<string, SpotConditions>>({});
  const [offlineSince, setOfflineSince] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const signedIn = !!useAuth().email;
  const [area, setArea] = useState<Region>('All');

  // The link's island wins, then the one picked last time.
  const [saved, setSaved] = useState<IslandId | null>(null);
  const island = isIsland(params.island) ? params.island : saved;
  const asked = useRef(new Set<string>());

  useEffect(() => {
    savedIsland().then(setSaved);
    getSpots()
      .then((r) => {
        setSpots(r.data.spots);
        if (r.offline) setOfflineSince(r.savedAt);
        if (!r.data.spots.length) finishLaunch();
      })
      .catch(() => {
        setError(`Can't reach the conditions server${API_URL ? ` at ${API_URL}` : ''}. Check your connection and pull to refresh.`);
        finishLaunch();
      });
  }, []);

  const q = plain(query.trim());
  const list = useMemo(
    () =>
      (spots ?? []).filter(
        (s) =>
          s.activities.includes(mode) &&
          // A search looks on every island; browsing stays on the chosen one.
          (q ? plain(s.name).includes(q) || plain(s.area).includes(q) : islandOf(s) === island && (area === 'All' || region(s) === area)),
      ),
    [spots, mode, area, q, island],
  );
  const regions = useMemo(
    () => REGIONS.filter((r) => r === 'All' || (spots ?? []).some((s) => islandOf(s) === island && s.activities.includes(mode) && region(s) === r)),
    [spots, mode, island],
  );

  // Conditions load for the chosen island only (both modes, so switching is
  // instant), plus whatever a search turns up. Each spot is asked for once.
  useEffect(() => {
    if (!spots || !island) return;
    // One or two letters match half the state: wait for a real search.
    const wanted = spots.filter((s) => islandOf(s) === island || (q.length > 2 && list.includes(s))).filter((s) => !asked.current.has(s.id));
    const total = wanted.length;
    let done = 0;
    launchProgress(done, total);
    if (!total) finishLaunch();
    wanted.forEach((s) => {
      asked.current.add(s.id);
      getConditions(s.id)
        .then((c) => {
          setConds((m) => ({ ...m, [s.id]: c.data }));
          if (c.offline) setOfflineSince((o) => o ?? c.savedAt);
        })
        .catch(() => asked.current.delete(s.id))
        .finally(() => {
          launchProgress(++done, total);
          if (done === total) finishLaunch();
        });
    });
  }, [spots, island, list, q]);

  const pickIsland = (id: IslandId) => {
    setArea('All');
    setQuery('');
    setSaved(id);
    saveIsland(id);
    router.setParams({ island: id });
  };

  const updated = list
    .flatMap((x) => conds[x.id]?.generatedAt ?? [])
    .sort()
    .pop();

  return (
    <Screen gap={20} top={24}>
      <View style={l.rowCenter}>
        <Text style={s.brand} accessibilityRole="header">
          Clearside <Text style={s.brandSub}>{islandName(island ?? DEFAULT_ISLAND)}</Text>
        </Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Link href="/account" asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={signedIn ? 'Your account' : 'Sign in'} style={s.roundBtn}>
              <UserIcon color={signedIn ? color.accent : color.ink} />
            </Pressable>
          </Link>
          <Link href="/about" asChild>
            <Pressable accessibilityRole="link" accessibilityLabel="Sources and safety" style={s.roundBtn}>
              <InfoIcon color={color.ink} />
            </Pressable>
          </Link>
        </View>
      </View>

      <ModeSwitch mode={mode} onChange={(m) => router.setParams({ mode: m })} />

      {offlineSince && (
        <StatusBanner title="No connection">
          Showing what was saved on this phone at {dayTimeHST(offlineSince)}.
        </StatusBanner>
      )}
      {error && <StatusBanner title="Can't load spots">{error}</StatusBanner>}

      <View style={{ gap: 6 }}>
        <Label>Island</Label>
        <View style={s.filters}>
          {ISLANDS.map(({ id, name }) => {
            const on = id === island;
            return (
              <Pressable
                key={id}
                onPress={() => pickIsland(id)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[s.filter, on ? s.filterOn : null]}
              >
                <Text style={[s.filterText, on && { color: color.onAccent }]}>{name}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 6 }}>
        <Label>Find a spot</Label>
        <View style={s.search}>
          <SearchIcon color={color.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search every island"
            placeholderTextColor={color.muted}
            accessibilityLabel="Find a spot on any island"
            style={s.searchInput}
          />
        </View>
        {!q && regions.length > 2 && <View style={s.filters}>
          {regions.map((r) => {
            const on = r === area;
            return (
              <Pressable
                key={r}
                onPress={() => setArea(r)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[s.filter, on ? s.filterOn : null]}
              >
                <Text style={[s.filterText, on && { color: color.onAccent }]}>{r}</Text>
              </Pressable>
            );
          })}
        </View>}
      </View>

      <View style={l.row}>
        <Display style={{ fontSize: 18 }}>{mode === 'dive' ? 'Dive spots' : 'Fishing spots'}</Display>
        {updated && <Src>updated {dayTimeHST(updated)}</Src>}
      </View>

      {!spots && !error && <ActivityIndicator color={color.accent} />}
      {spots && list.length === 0 && <Body style={{ color: color.muted }}>No {mode === 'dive' ? 'dive' : 'fishing'} spots {q ? 'match that search' : 'here yet'}.</Body>}

      {list.map((spot) => (
        <SpotCard key={spot.id} spot={spot} c={conds[spot.id]} mode={mode} showIsland={!!q} />
      ))}

      <Disclaimer>
        Planning info only, not a safety guarantee. Always check conditions in person.{' '}
        <Link href="/about" style={{ color: color.accent, textDecorationLine: 'underline' }}>
          Sources & safety
        </Link>
      </Disclaimer>
    </Screen>
  );
}

function SpotCard({ spot, c, mode, showIsland }: { spot: Spot; c?: SpotConditions; mode: Activity; showIsland: boolean }) {
  const status = c ? spotStatus(c) : null;
  const clarity = c?.clarity?.value ?? null;
  return (
    <Link href={{ pathname: '/spot/[id]', params: { id: spot.id, mode } }} asChild>
      <Pressable accessibilityRole="link" style={l.card}>
        <View style={[l.rowCenter, { alignItems: 'flex-start' }]}>
          <View style={{ flex: 1 }}>
            <Display style={{ fontSize: 18 }}>{spot.name}</Display>
            <Src>
              {showIsland ? `${islandName(islandOf(spot))} · ` : ''}{spot.area} · {facing(spot)}
            </Src>
          </View>
          {status && (
            <Chip tone={status.tone} icon={status.tone === 'warn' ? 'clock' : undefined}>
              {status.text}
            </Chip>
          )}
        </View>

        {mode === 'dive' && (
          <View style={s.clarityStrip}>
            <Chip tone="estimate">Estimate</Chip>
            <View style={{ flex: 1 }}>
              <Body style={{ fontSize: 13, color: color.muted }}>
                Clarity{clarity && clarity.confidence !== 'High' ? ` · ${clarity.confidence.toLowerCase()} confidence` : ''}
              </Body>
              <Display style={{ fontSize: 17 }}>
                {clarity ? `${clarity.rating} · ${CLARITY_RANGE[clarity.rating]}` : c ? 'Unknown' : '…'}
              </Display>
            </View>
          </View>
        )}

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <MiniStat label={c ? cardWaves(c).label : 'Surf'} value={c ? cardWaves(c).value : '…'} />
          <MiniStat label="Wind" value={c ? shortWind(c) : '…'} />
          <MiniStat label="Tide" value={c ? nextTideShort(c.tide.next) : '…'} />
        </View>
      </Pressable>
    </Link>
  );
}

function MiniStat({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <View style={{ flex: 1 }}>
      <Src>{label}</Src>
      <Body style={{ fontSize: 13, fontFamily: font.bodySemi, color: muted ? color.muted : color.ink }}>{value}</Body>
    </View>
  );
}

const s = StyleSheet.create({
  brand: { fontFamily: font.display, fontSize: 22, letterSpacing: 0.44, color: color.ink },
  brandSub: { fontFamily: font.bodySemi, fontSize: 13, letterSpacing: 0, color: color.muted },
  roundBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.card, borderWidth: 1, borderColor: color.border, alignItems: 'center', justifyContent: 'center' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, backgroundColor: color.card, borderWidth: 1, borderColor: color.borderStrong, borderRadius: radius.input, paddingHorizontal: 14 },
  searchInput: { flex: 1, fontFamily: font.body, fontSize: 15, color: color.ink, height: '100%' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  filter: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, backgroundColor: color.card, borderWidth: 1, borderColor: color.borderStrong },
  filterOn: { backgroundColor: color.ink, borderColor: color.ink },
  filterText: { fontFamily: font.bodySemi, fontSize: 13, color: color.ink },
  clarityStrip: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.tile, backgroundColor: color.estimateBg },
});
