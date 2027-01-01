import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { RatingKey } from '../../components/Conditions';
import { Body, Disclaimer, Display, Dropdown, ModeSwitch, Screen, Src, StatusBanner, color, font, l, ratingColor } from '../../design';
import { dayTimeHST } from '../../lib/format';
import { ISLANDS, islandName, islandOf } from '../../lib/islands';
import { setMode, useFavorites, useMode } from '../../lib/prefs';
import { CLARITY_FT, slotLabel } from '../../lib/rank';
import type { Activity, IslandId, OutlookSlot, Spot, SpotConditions } from '../../lib/types';
import { useConditions, useSpots } from '../../lib/useConditions';

export default function Favorites() {
  const mode = useMode();
  const ids = useFavorites();
  const [island, setIsland] = useState<IslandId | 'all'>('all');
  const { spots, failed } = useSpots();
  const saved = (spots ?? []).filter((s) => ids.includes(s.id));
  const { conds, offline } = useConditions(saved);
  const islands = ISLANDS.filter((i) => saved.some((s) => islandOf(s) === i.id));
  // The chosen island can lose its last favorite while this page is open.
  const from = islands.some((i) => i.id === island) ? island : 'all';
  const shown = saved.filter((s) => s.activities.includes(mode) && (from === 'all' || islandOf(s) === from));
  const offlineAt = Object.values(offline).sort()[0];

  return (
    <Screen top={24}>
      <View style={{ gap: 4 }}>
        <Display heading style={{ fontSize: 30, lineHeight: 33 }}>Favorites</Display>
        <Body style={{ color: color.muted }}>Your spots side by side, now and later.</Body>
      </View>
      <ModeSwitch mode={mode} onChange={setMode} />
      {islands.length > 1 && (
        <View style={{ alignSelf: 'flex-start' }}>
          <Dropdown
            label="Show favorites from"
            value={from}
            onChange={setIsland}
            options={[{ value: 'all', label: 'All islands' }, ...islands.map((i) => ({ value: i.id, label: i.name }))]}
          />
        </View>
      )}
      {offlineAt && <StatusBanner title="No connection">Showing what was saved on this phone {dayTimeHST(offlineAt).replace(/^Today /, 'today at ')}.</StatusBanner>}
      {failed && <StatusBanner title="Can't load spots">Check your connection and open this page again.</StatusBanner>}
      {!spots && !failed && <ActivityIndicator color={color.accent} />}
      {spots && shown.length === 0 && (
        <View style={l.card}>
          <Body style={{ lineHeight: 22 }}>
            {saved.length ? `None of these favorites are ${mode === 'dive' ? 'dive' : 'fishing'} spots.` : 'No favorites yet. Open a spot and tap the star to keep it here.'}
          </Body>
        </View>
      )}
      {shown.map((s) => <FavoriteCard key={s.id} spot={s} c={conds[s.id]} mode={mode} offline={!!offline[s.id]} />)}
      {shown.length > 0 && (
        <View style={{ gap: 8 }}>
          <RatingKey />
          <Src>
            Colors are our estimate. {mode === 'dive' ? 'Numbers are estimated visibility in feet.' : 'Numbers are wind in mph: measured nearby or forecast for now, forecast for later.'}
          </Src>
        </View>
      )}
      <Disclaimer>Planning info only, not a safety guarantee. Always check conditions in person.</Disclaimer>
    </Screen>
  );
}

function FavoriteCard({ spot, c, mode, offline }: { spot: Spot; c?: SpotConditions; mode: Activity; offline: boolean }) {
  const alert = c?.alerts?.items[0];
  // NWS zones are wide: a north-shore surf advisory also covers south-facing spots in the zone.
  const alertHere = c?.outlook?.find((o) => o.now)?.rating[mode] === 'Rough';
  const num = (o: OutlookSlot) => (mode === 'dive' ? (o.clarity ? CLARITY_FT[o.clarity] : '–') : o.wind ? String(o.wind.mph) : '–');
  return (
    <Link href={{ pathname: '/spot/[id]', params: { id: spot.id, mode } }} asChild>
      <Pressable accessibilityRole="link" style={StyleSheet.flatten([l.card, { gap: 10 }])}>
        <View>
          <Display style={{ fontSize: 18 }}>{spot.name}</Display>
          <Src>{islandName(islandOf(spot))} · {spot.area}</Src>
          {alert && <Body style={{ fontSize: 14, fontFamily: font.bodySemi, color: color.warnText, marginTop: 2 }}>{alert.event}{alertHere ? '' : ', parts of this area'}</Body>}
        </View>
        {c?.outlook ? (
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {c.outlook.map((o) => {
              const r = o.rating[mode];
              // An old copy's "now" is the time it was saved.
              const { top, day } = slotLabel(offline ? { ...o, now: false } : o);
              const tone = r ? ratingColor[r] : { bg: color.sunken, fg: color.muted };
              return (
                <View key={o.time} accessible accessibilityLabel={`${day} ${top}: ${r ?? 'not rated'}, ${num(o)}`} style={{ flex: 1, minWidth: 0, gap: 4 }}>
                  <Text style={s.time}>{top}{'\n'}{day}</Text>
                  <View style={[s.cell, { backgroundColor: tone.bg }]}>
                    <Text style={[s.num, { color: tone.fg }]}>{num(o)}</Text>
                  </View>
                </View>
              );
            })}
          </View>
        ) : (
          <Body style={{ fontSize: 14, color: color.muted }}>{c ? 'Open the spot for its latest readings.' : 'Loading…'}</Body>
        )}
      </Pressable>
    </Link>
  );
}

const s = StyleSheet.create({
  time: { fontFamily: font.body, fontSize: 12, color: color.muted, textAlign: 'center' },
  cell: { height: 42, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  num: { fontFamily: font.bodySemi, fontSize: 14 },
});
