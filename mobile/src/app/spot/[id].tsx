import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Link, router, useLocalSearchParams } from 'expo-router';
import { getConditions, type Loaded } from '../../lib/api';
import { finishLaunch } from '../../lib/launch';
import { HistoryCard, RunoffCard, SwellForecast, WindCard } from '../../components/LiveCards';
import { NwsAlerts, alertsSourceRow } from '../../components/NwsAlerts';
import type { Activity, ClarityEstimate, Reading, SpotConditions } from '../../lib/types';
import { ageLabel, dayTimeHST, timeHST } from '../../lib/format';
import { islandName, islandOf } from '../../lib/islands';
import { setMode, toggleFavorite, useFavorites } from '../../lib/prefs';
import { CLARITY_RANGE, facing, reasonEffect, shortTime, swellParts, usesBackupBuoy, type Effect } from '../../lib/present';
import {
  BackLink,
  Big,
  Body,
  Card,
  CardHeader,
  Chip,
  ClarityScale,
  Col,
  ConfidenceBars,
  DirArrow,
  Disclaimer,
  Display,
  Divider,
  Grid,
  KindChip,
  Label,
  ModeSwitch,
  MoonIcon,
  Screen,
  SoftButton,
  StarIcon,
  Src,
  Stat,
  StatusBanner,
  Tile,
  TideCurve,
  color,
  font,
  l,
} from '../../design';

export default function SpotScreen() {
  const { id, mode: m } = useLocalSearchParams<{ id: string; mode?: Activity }>();
  const mode: Activity = m === 'fish' ? 'fish' : 'dive';
  const favorite = useFavorites().includes(id);
  const [state, setState] = useState<Loaded<SpotConditions> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setState(await getConditions(id));
      setError(null);
    } catch {
      setError('Could not load conditions, and there is no saved copy on this phone yet.');
    } finally {
      setRefreshing(false);
      finishLaunch();
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const c = state?.data;

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}>
      <View style={l.rowCenter}>
        <BackLink />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <ModeSwitch
            size="compact"
            mode={mode}
            onChange={(next) => {
              setMode(next);
              router.setParams({ mode: next });
            }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={favorite ? 'Remove from favorites' : 'Add to favorites'}
            accessibilityState={{ selected: favorite }}
            onPress={() => toggleFavorite(id)}
            style={[s.star, favorite && { backgroundColor: color.accent }]}
          >
            <StarIcon color={favorite ? color.onAccent : color.ink} filled={favorite} size={22} />
          </Pressable>
        </View>
      </View>

      {!c && !error && <ActivityIndicator color={color.accent} style={{ marginTop: 40 }} />}
      {error && <StatusBanner title="Can't load this spot">{error}</StatusBanner>}

      {c && (
        <>
          <View>
            <Display heading style={{ fontSize: 30, lineHeight: 33 }}>{c.spot.name}</Display>
            <Src style={{ fontSize: 13, marginTop: 4 }}>
              {islandName(islandOf(c.spot))} · {c.spot.area} · {facing(c.spot)} · {dayTimeHST(c.generatedAt).replace(/^Today /, 'today ')}
            </Src>
            {state.offline || c.warnings.length ? null : (
              <View style={s.liveRow}>
                <View style={s.liveDot} />
                <Text style={s.liveText}>All sources live · updated {timeHST(c.generatedAt)}</Text>
              </View>
            )}
          </View>

          <NwsAlerts alerts={c.alerts} />

          {state.offline && (
            <StatusBanner title="No connection">
              Showing the copy saved on this phone {ageLabel((Date.now() - Date.parse(state.savedAt)) / 3.6e6)}.
            </StatusBanner>
          )}
          {c.warnings.length > 0 && (
            <StatusBanner title="Some data is out of date">
              {c.warnings.join(' ')}
            </StatusBanner>
          )}

          {mode === 'dive' ? (
            <>
              <ClarityCard reading={c.clarity} />
              <RunoffCard c={c} />
              <SwellCard c={c} title="Swell at this spot" />
              <WindCard c={c} />
              <TideCard c={c} mode="dive" />
              <HistoryCard spotId={c.spot.id} />
              <SunMoonCard c={c} />
              <ComingCard />
            </>
          ) : (
            <>
              <TideCard c={c} mode="fish" />
              <WindCard c={c} />
              <LightCard c={c} />
              <SwellCard c={c} title="Surf & swell" />
              <ComingCard />
            </>
          )}

          <SourcesCard c={c} />
          <Disclaimer>
            Planning info only, not a guarantee of safe conditions. Ocean conditions change fast. If in doubt, don't go out.
          </Disclaimer>
        </>
      )}
    </Screen>
  );
}

/* ---------- Clarity ---------- */

const EFFECT: Record<Effect, { sign: string; bg: string; fg: string; a11y: string }> = {
  hurt: { sign: '−', bg: color.warnBg, fg: color.warnText, a11y: 'Hurts clarity' },
  help: { sign: '+', bg: color.measuredBg, fg: color.measuredText, a11y: 'Helps clarity' },
  info: { sign: 'i', bg: color.sunken, fg: color.muted, a11y: 'Note' },
};

function ClarityCard({ reading }: { reading: Reading<ClarityEstimate> | null }) {
  const est = reading?.value ?? null;
  return (
    <Card style={{ borderWidth: 1.5, borderColor: color.estimateBorder }}>
      <CardHeader title="Water clarity" chip={<KindChip kind="estimate" />} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
        <Display style={{ fontSize: 44, lineHeight: 46, color: est ? color.ink : color.muted }}>{est ? est.rating : 'Unknown'}</Display>
        {est && (
          <Body style={{ fontFamily: font.bodySemi, paddingBottom: 6 }}>about {CLARITY_RANGE[est.rating]}</Body>
        )}
      </View>
      <ClarityScale score={est?.score ?? null} />
      {est && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Body style={{ fontSize: 13, fontFamily: font.bodySemi }}>Confidence: {est.confidence}</Body>
          <ConfidenceBars level={est.confidence} />
        </View>
      )}
      {est && est.reasons.length > 0 && (
        <>
          <Divider />
          <Label>What's driving it</Label>
          <View style={{ gap: 10 }}>
            {est.reasons.map((r) => {
              const e = EFFECT[reasonEffect(r)];
              return (
                <View key={r} style={{ flexDirection: 'row', gap: 10 }}>
                  <View accessibilityLabel={e.a11y} style={[s.badge, { backgroundColor: e.bg }]}>
                    <Text style={{ color: e.fg, fontFamily: font.bodyBold, fontSize: 13 }}>{e.sign}</Text>
                  </View>
                  <Body style={{ flex: 1, fontSize: 14, lineHeight: 20 }}>{r}</Body>
                </View>
              );
            })}
          </View>
        </>
      )}
      {!reading && <Body style={{ color: color.muted, fontSize: 14 }}>No estimate: no swell data for this spot right now.</Body>}
      {reading?.note && !est && <Body style={{ color: color.muted, fontSize: 14 }}>{reading.note}</Body>}
      <SoftButton href="/clarity">How we estimate clarity →</SoftButton>
      <Src>Our calculation from swell, surf, wind, runoff and NWS warnings for this spot. Not a measurement. Check it yourself when you get in.</Src>
    </Card>
  );
}

/* ---------- Swell ---------- */

function SwellCard({ c, title }: { c: SpotConditions; title: string }) {
  const p = c.swell.primary ?? c.swell.significant;
  const backup = usesBackupBuoy(c);
  // The spot's own buoy, when it is up, is the best number we have. A buoy on
  // another island is not "swell at this spot": then the wave model at the
  // spot leads and the far buoy drops to a one-line reference.
  const ownBuoy = !!p && !backup && !p.stale;
  const model = c.swell.forecast;
  const chip = ownBuoy ? (
    <KindChip kind="measured" />
  ) : model || c.surf?.now ? (
    <KindChip kind="forecast" />
  ) : p?.stale ? (
    <Chip tone="warn" icon="clock">
      {ageLabel(p.ageHours).replace(' ago', ' old')}
    </Chip>
  ) : (
    <Chip tone="warn">No data</Chip>
  );

  return (
    <Card>
      <CardHeader title={title} chip={chip} />
      {ownBuoy && (
        <>
          <Grid>
            <Col>
              <SwellTile label={c.swell.primary ? 'Primary' : 'All waves'} parts={swellParts(p)} />
            </Col>
            <Col>
              <SwellTile label="Secondary" parts={swellParts(c.swell.secondary)} />
            </Col>
          </Grid>
          <Src>
            {p!.source.name} · {dayTimeHST(p!.observedAt)}
          </Src>
          <Divider />
        </>
      )}
      <SurfForecastBlock c={c} />
      {(model || c.swell.forecastHours?.length) ? (
        <>
          <Divider />
          <SwellForecast c={c} />
        </>
      ) : null}
      {!ownBuoy && p && (
        <>
          <Divider />
          <Body style={{ fontSize: 14 }}>
            <Text style={{ fontFamily: font.bodySemi }}>{backup ? 'Nearest working buoy:' : 'Local buoy, last reading:'}</Text> {p.display}
          </Body>
          <Src>
            {p.source.name} · {dayTimeHST(p.observedAt)}
            {backup ? ' · on another island, for reference only' : ' · out of date'}
          </Src>
        </>
      )}
      {!p && !model && !c.surf?.now && <Body style={{ color: color.muted, fontSize: 14 }}>No swell data for this spot right now.</Body>}
    </Card>
  );
}

/** Official NWS surf forecast for the spot's shore: the number locals go by. */
function SurfForecastBlock({ c }: { c: SpotConditions }) {
  const surf = c.surf;
  if (!surf?.now) return surf?.note ? <Src>{surf.note}</Src> : null;
  const r = surf.now;
  const shore = /for (\w+)-facing/.exec(r.note ?? '')?.[1];
  const later = surf.periods.slice(1, 4);
  return (
    <View style={{ gap: 6 }}>
      <View style={l.rowCenter}>
        <Body style={{ fontFamily: font.bodyBold, fontSize: 14 }}>NWS surf forecast{shore ? `, ${shore}-facing shores` : ''}</Body>
        {r.stale ? <Chip tone="warn" icon="clock">Old forecast</Chip> : <KindChip kind="forecast" />}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
        <Big>{r.display}</Big>
        <Body style={{ fontSize: 14, color: color.muted, paddingBottom: 4 }}>{surf.periods[0]?.label}</Body>
      </View>
      {later.length > 0 && (
        <Body style={{ fontSize: 14, color: color.inkSoft }}>
          {later.map((x) => `${x.label}: ${x.display}`).join(' · ')}
        </Body>
      )}
      <Src>Breaking-wave face height on exposed shores. Inside a sheltered bay it can be smaller. Issued {dayTimeHST(r.observedAt)}.</Src>
    </View>
  );
}

function SwellTile({ label, parts, stale }: { label: string; parts: ReturnType<typeof swellParts>; stale?: boolean }) {
  return (
    <Tile>
      <Src>{label}</Src>
      <Big style={stale ? { color: color.muted } : undefined}>{parts?.height ?? '–'}</Big>
      {parts && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Body style={{ fontSize: 14, fontFamily: font.bodySemi }}>{parts.detail}</Body>
          {parts.dirDeg != null && <DirArrow color={color.ink} deg={parts.dirDeg} />}
        </View>
      )}
    </Tile>
  );
}

/* ---------- Tide ---------- */

function TideCard({ c, mode }: { c: SpotConditions; mode: Activity }) {
  const next = c.tide.next;
  const first = next[0];
  const lowNext = next.find((e) => e.type === 'low');
  return (
    <Card>
      <CardHeader title={mode === 'fish' ? 'Tide today' : 'Tide'} chip={<KindChip kind="forecast" text="○ Predicted" />} />
      {first ? (
        mode === 'dive' ? (
          <Display style={{ fontSize: 20 }}>
            {first.type === 'high' ? 'High' : 'Low'} {first.heightFt.toFixed(1)} ft at {timeHST(first.time).toUpperCase()}
          </Display>
        ) : (
          <View>
            <Display style={{ fontSize: 20 }}>
              {first.type === 'high' ? 'Rising' : 'Falling'} · next {first.type} {timeHST(first.time).toUpperCase()}
            </Display>
            {lowNext && (
              <Body style={{ fontSize: 14, color: color.muted, marginTop: 2 }}>
                Next low {lowNext.heightFt.toFixed(1)} ft at {timeHST(lowNext.time).toUpperCase()}
              </Body>
            )}
          </View>
        )
      ) : (
        <Body style={{ color: color.muted }}>Tide predictions are unavailable right now.</Body>
      )}
      <TideCurve
        events={next}
        nowLevel={c.tide.now?.value ?? null}
        variant={mode}
        sun={{ sunrise: c.sunMoon.sunrise, sunset: c.sunMoon.sunset }}
      />
      {next.length > 0 && (
        <Grid gap={4}>
          {next.map((e) => (
            <Col key={e.time}>
              <Stat align="center" label={e.type === 'high' ? 'High' : 'Low'} value={shortTime(e.time)} sub={`${e.heightFt.toFixed(1)} ft`} />
            </Col>
          ))}
        </Grid>
      )}
      {c.tide.now && (
        <View style={l.rowCenter}>
          <Body style={{ fontSize: 14 }}>
            Water level now <Text style={{ fontFamily: font.bodySemi }}>{c.tide.now.display}</Text>
          </Body>
          {c.tide.now.stale ? <Chip tone="warn" icon="clock">{ageLabel(c.tide.now.ageHours).replace(' ago', ' old')}</Chip> : <KindChip kind="measured" />}
        </View>
      )}
      <Src>{tideNote(c)}</Src>
    </Card>
  );
}

function tideNote(c: SpotConditions): string {
  const name = c.tide.source.name.replace(/^NOAA CO-OPS · /, '');
  if (name.startsWith('Kahului')) return `NOAA predictions and measured water level, ${name}.`;
  return `NOAA predictions for ${name}, the closest NOAA tide station. Water level now is measured at Kahului Harbor, so it can differ from here.`;
}

/* ---------- Sun & moon ---------- */

function SunMoonCard({ c }: { c: SpotConditions }) {
  return (
    <Card>
      <Label>Sun & moon</Label>
      <Grid gap={8}>
        <Col><Stat label="Sunrise" value={timeHST(c.sunMoon.sunrise).toUpperCase()} /></Col>
        <Col><Stat label="Sunset" value={timeHST(c.sunMoon.sunset).toUpperCase()} /></Col>
        <Col><Stat label="Moon" value={`${moonShort(c.sunMoon.moonPhase)}, ${c.sunMoon.moonIllumination}%`} /></Col>
      </Grid>
      <Src>Calculated for this spot</Src>
    </Card>
  );
}

function LightCard({ c }: { c: SpotConditions }) {
  return (
    <Card>
      <Label>Light & moon</Label>
      <Grid>
        <Col><Tile><Src>Sunrise</Src><Body style={s.tileValue}>{timeHST(c.sunMoon.sunrise).toUpperCase()}</Body></Tile></Col>
        <Col><Tile><Src>Sunset</Src><Body style={s.tileValue}>{timeHST(c.sunMoon.sunset).toUpperCase()}</Body></Tile></Col>
      </Grid>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <MoonIcon color={color.ink} />
        <Body style={{ fontFamily: font.bodySemi }}>
          {c.sunMoon.moonPhase} · {c.sunMoon.moonIllumination}%
        </Body>
      </View>
      <Src>Calculated for this spot</Src>
    </Card>
  );
}

function moonShort(phase: string) {
  if (phase.startsWith('Waning')) return 'Waning';
  if (phase.startsWith('Waxing')) return 'Waxing';
  return phase.replace(' moon', '');
}

/* ---------- Coming next ---------- */

function ComingCard() {
  return (
    <Card style={{ borderStyle: 'dashed', borderColor: color.dashed, backgroundColor: 'transparent' }}>
      <CardHeader title="Coming next" chip={<Chip tone="forecast">In progress</Chip>} />
      <Body style={{ fontSize: 14, lineHeight: 20, color: color.inkSoft }}>
        Rain gauges, and dive reports from you.
      </Body>
    </Card>
  );
}

/* ---------- Sources ---------- */

function SourcesCard({ c }: { c: SpotConditions }) {
  const swell = c.swell.primary ?? c.swell.significant;
  const rows: { name: string; url: string; status: string; ok: boolean }[] = [];
  if (swell) rows.push({ name: swell.source.name, url: swell.source.url, status: swell.stale ? `${ageLabel(swell.ageHours).replace(' ago', ' old')} ⚠` : `${timeHST(swell.observedAt).toUpperCase()} ✓`, ok: !swell.stale });
  rows.push({ name: `NOAA tides, ${c.tide.source.name.replace(/^NOAA CO-OPS · /, '').replace(/ \(.*\)$/, '')}`, url: c.tide.source.url, status: c.tide.next.length ? 'predicted ✓' : 'unavailable ⚠', ok: c.tide.next.length > 0 });
  if (c.tide.now) rows.push({ name: c.tide.now.source.name, url: c.tide.now.source.url, status: c.tide.now.stale ? `${ageLabel(c.tide.now.ageHours).replace(' ago', ' old')} ⚠` : `${timeHST(c.tide.now.observedAt).toUpperCase()} ✓`, ok: !c.tide.now.stale });
  const add = (r: Reading<unknown> | null | undefined, name?: string) => {
    if (!r || rows.some((x) => x.name === (name ?? r.source.name))) return;
    const when = r.kind === 'forecast' ? 'forecast' : timeHST(r.observedAt).toUpperCase();
    rows.push({ name: name ?? r.source.name, url: r.source.url, status: r.stale ? `${r.ageHours != null ? ageLabel(r.ageHours).replace(' ago', ' old') : 'out of date'} ⚠` : `${when} ✓`, ok: !r.stale });
  };
  add(c.surf?.now);
  add(c.swell.forecast);
  add(c.wind?.measured);
  add(c.wind?.forecast);
  add(c.runoff?.reading);
  const alertRow = alertsSourceRow(c.alerts);
  if (alertRow) rows.push(alertRow);
  rows.push({ name: 'Sun & moon', url: c.sunMoon.source.url, status: 'calculated ✓', ok: true });

  return (
    <Card style={{ backgroundColor: color.sourcesCard }}>
      <Label>Sources on this page</Label>
      <View style={{ gap: 8 }}>
        {rows.map((r) => (
          <View key={r.name} style={l.row}>
            <Text onPress={() => Linking.openURL(r.url)} style={[s.srcName]} accessibilityRole="link">
              {r.name}
            </Text>
            <Src style={!r.ok ? { color: color.warnText, fontFamily: font.bodySemi } : undefined}>{r.status}</Src>
          </View>
        ))}
      </View>
      <Link href="/about" style={s.aboutLink}>
        About our sources & safety
      </Link>
    </Card>
  );
}

const s = StyleSheet.create({
  star: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: color.ink, backgroundColor: color.card, alignItems: 'center', justifyContent: 'center' },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: color.accent },
  liveText: { fontFamily: font.bodySemi, fontSize: 13, color: color.accentDark },
  badge: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  tileValue: { fontFamily: font.bodySemi, fontSize: 16 },
  srcName: { fontFamily: font.body, fontSize: 13, color: color.ink, flexShrink: 1 },
  aboutLink: { fontFamily: font.bodySemi, fontSize: 14, color: color.accent, textDecorationLine: 'underline' },
});
