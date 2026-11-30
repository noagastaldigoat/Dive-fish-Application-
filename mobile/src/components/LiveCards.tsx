/**
 * Cards for the wind, runoff, swell forecast and 7-day history feeds.
 * Same rules as every other card: say what kind of number it is, where it
 * came from and when, and say plainly when a source is missing.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { ClarityEstimate, ForecastHour, Reading, SpotConditions } from '../lib/types';
import { ageLabel, dayTimeHST, timeHST } from '../lib/format';
import { getHistory, type HistoryDay } from '../lib/api';
import { Big, Body, Card, CardHeader, Chip, Col, DirArrow, Grid, KindChip, Src, Tile, clarityColors, color, font } from '../design';

const HST = -10 * 3_600_000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const compass = (deg: number | null) => (deg == null ? null : COMPASS[Math.round(deg / 22.5) % 16]);
const hstDate = (iso: string) => new Date(Date.parse(iso) + HST).toISOString().slice(0, 10);
const weekday = (date: string) => DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];

function staleChip(r: Reading<unknown>) {
  return (
    <Chip tone="warn" icon="clock">
      {r.ageHours != null ? ageLabel(r.ageHours).replace(' ago', ' old') : 'Out of date'}
    </Chip>
  );
}

/* ---------- Wind ---------- */

/** "12 mph" → value and "gusts 18 · NE" → detail, from a wind reading's display text. */
function windParts(r: Reading | null) {
  if (!r || r.value == null) return null;
  if (r.value === 0) return { value: 'Calm', detail: '', deg: null as number | null };
  const gust = r.display.match(/gusts (\d+)/)?.[1];
  const dir = r.display.match(/from (\w+)/)?.[1] ?? null;
  const i = dir ? COMPASS.indexOf(dir) : -1;
  return { value: `${Math.round(r.value)}`, detail: [gust && `gusts ${gust}`, dir].filter(Boolean).join(' · '), deg: i < 0 ? null : i * 22.5 };
}

/** Short wind text for the spot cards on Home: "12 NE" or "Calm". */
export function shortWind(c: SpotConditions): string {
  const r = c.wind?.measured && !c.wind.measured.stale ? c.wind.measured : c.wind?.forecast ?? c.wind?.measured ?? null;
  const p = windParts(r);
  if (!p) return '–';
  if (p.value === 'Calm') return 'Calm';
  const dir = p.detail.split(' · ').pop();
  return `${p.value} mph${dir && !dir.startsWith('gusts') ? ` ${dir}` : ''}`;
}

function WindTile({ r, chip, sub }: { r: Reading | null; chip: React.ReactNode; sub: string }) {
  const p = windParts(r);
  return (
    <Tile style={{ gap: 4 }}>
      {chip}
      <Big style={r?.stale ? { color: color.muted } : undefined}>
        {p?.value ?? '–'}
        {p && p.value !== 'Calm' ? <Body style={{ fontSize: 16, fontFamily: font.bodySemi }}> mph</Body> : null}
      </Big>
      {p?.detail ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Body style={{ fontSize: 14, fontFamily: font.bodySemi }}>{p.detail}</Body>
          {p.deg != null && <DirArrow color={color.ink} deg={p.deg} />}
        </View>
      ) : null}
      <Src>{sub}</Src>
    </Tile>
  );
}

export function WindCard({ c }: { c: SpotConditions }) {
  const w = c.wind;
  if (!w) return null;
  const station = w.measured?.note?.match(/Measured at (.+?), (\d+) km/);
  const measuredSub = w.measured
    ? `${station ? `${station[1]}, ${station[2]} km` : w.measured.source.name} · ${dayTimeHST(w.measured.observedAt)}`
    : 'No station reporting';
  const fcSub = w.forecast ? `${w.forecast.source.name}` : 'Forecast unavailable';
  const next = everyNth(w.hours.filter((h) => Date.parse(h.time) > Date.now()), 3).slice(0, 4);

  return (
    <Card>
      <CardHeader title="Wind" />
      <Grid>
        <Col>
          <WindTile
            r={w.measured}
            chip={w.measured?.stale ? staleChip(w.measured) : <KindChip kind="measured" text="● Measured now" />}
            sub={measuredSub}
          />
        </Col>
        <Col>
          <WindTile r={w.forecast} chip={<KindChip kind="forecast" text="○ Forecast this hour" />} sub={fcSub} />
        </Col>
      </Grid>
      {next.length > 0 && <HourStrip hours={next} unit="mph" gusts />}
      <Src>Station wind can differ from wind on the water. Measured wind wins when the two disagree.</Src>
    </Card>
  );
}

function everyNth<T>(xs: T[], n: number): T[] {
  return xs.filter((_, i) => i % n === 0);
}

function HourStrip({ hours, unit, gusts }: { hours: ForecastHour[]; unit: string; gusts?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6 }} accessibilityLabel={`Forecast: ${hours.map((h) => `${timeHST(h.time)} ${h.display}`).join('; ')}`}>
      {hours.map((h) => (
        <View key={h.time} style={{ flex: 1, paddingVertical: 8, borderRadius: 10, backgroundColor: color.sunken, alignItems: 'center' }}>
          <Src>{timeHST(h.time).replace(':00', '').replace(' am', 'a').replace(' pm', 'p')}</Src>
          <Body style={{ fontFamily: font.bodyBold, fontSize: 14 }}>
            {h.value == null ? '–' : Math.round(h.value)}
            {gusts && h.gust != null && h.gust > (h.value ?? 0) ? `–${Math.round(h.gust)}` : ''}
          </Body>
          <Src>{compass(h.directionDeg) ?? unit}</Src>
        </View>
      ))}
    </View>
  );
}

/* ---------- Runoff ---------- */

const RUNOFF_TEXT: Record<'normal' | 'elevated' | 'high', { title: string; tone: string }> = {
  normal: { title: 'Normal', tone: color.measuredText },
  elevated: { title: 'Above normal', tone: color.warnText },
  high: { title: 'High', tone: color.danger },
};

export function RunoffCard({ c }: { c: SpotConditions }) {
  const ro = c.runoff;
  if (!ro) return null;
  const r = ro.reading;
  const chip = !r ? <Chip tone="warn">No gauge</Chip> : r.stale ? staleChip(r) : <KindChip kind="measured" />;
  const level = r?.value ? RUNOFF_TEXT[r.value] : null;
  return (
    <Card>
      <CardHeader title="Runoff" chip={chip} />
      {r && level ? (
        <>
          <Body style={{ fontFamily: font.display, fontSize: 20, color: level.tone }}>{level.title}</Body>
          {r.note ? <Body style={{ fontSize: 14, lineHeight: 20, color: color.inkSoft }}>{r.note}</Body> : null}
          <Src>
            {r.source.name} · {dayTimeHST(r.observedAt)}
          </Src>
        </>
      ) : (
        <Body style={{ fontSize: 14, color: color.muted }}>{ro.note ?? 'Not available right now.'} Brown water after rain is the biggest clarity killer, so look before you go in.</Body>
      )}
    </Card>
  );
}

/* ---------- Swell forecast ---------- */

/** Next few days of the SWAN model at this spot, as "low–high ft" per day. */
export function SwellForecast({ c }: { c: SpotConditions }) {
  const fc = c.swell.forecast;
  const hours = c.swell.forecastHours ?? [];
  if (!fc && !hours.length) return null;
  const byDay = new Map<string, number[]>();
  for (const h of hours) {
    if (h.value == null) continue;
    const d = hstDate(h.time);
    byDay.set(d, [...(byDay.get(d) ?? []), h.value]);
  }
  const today = hstDate(new Date().toISOString());
  const days = [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(0, 4);
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <Body style={{ fontSize: 14, flexShrink: 1 }}>
          <Body style={{ fontFamily: font.bodyBold, fontSize: 14 }}>Model at this spot</Body>
          {fc ? ` · ${fc.display}` : ''}
        </Body>
        {fc?.stale ? <Chip tone="warn">Old run</Chip> : <KindChip kind="forecast" />}
      </View>
      {days.length > 0 && (
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {days.map(([d, v]) => {
            const lo = Math.round(Math.min(...v));
            const hi = Math.round(Math.max(...v));
            const now = d === today;
            return (
              <View key={d} style={{ flex: 1, paddingVertical: 8, borderRadius: 10, backgroundColor: now ? color.accentTint : color.sunken, alignItems: 'center' }}>
                <Src style={now ? { color: color.accentDark } : undefined}>{now ? 'Today' : weekday(d)}</Src>
                <Body style={{ fontFamily: font.bodyBold, fontSize: 14 }}>{lo === hi ? `${lo}` : `${lo}–${hi}`} ft</Body>
              </View>
            );
          })}
        </View>
      )}
      <Src>{fc?.source.name ?? 'PacIOOS SWAN Maui'} · wave model, not a measurement</Src>
    </View>
  );
}

/* ---------- Last 7 days ---------- */

export function HistoryCard({ spotId }: { spotId: string }) {
  const [days, setDays] = useState<HistoryDay[] | null | 'error'>(null);
  useEffect(() => {
    let live = true;
    getHistory(spotId)
      .then((r) => live && setDays(r.data.days))
      .catch(() => live && setDays('error'));
    return () => {
      live = false;
    };
  }, [spotId]);

  if (days === null) return null;
  const withData = days === 'error' ? [] : days.filter((d) => d.clarity?.value);

  return (
    <Card>
      <CardHeader title="Last 7 days" chip={<KindChip kind="estimate" />} />
      {withData.length === 0 ? (
        <Body style={{ fontSize: 14, color: color.muted }}>
          {days === 'error' ? 'History is not available right now.' : 'We started saving readings recently. Daily history fills in over the next few days.'}
        </Body>
      ) : (
        <HistoryBars days={days as HistoryDay[]} />
      )}
      <Src>Clarity estimate by day, from each day's biggest daytime swell.</Src>
    </Card>
  );
}

function HistoryBars({ days }: { days: HistoryDay[] }) {
  const today = hstDate(new Date().toISOString());
  const label = days
    .map((d) => `${d.date === today ? 'today' : weekday(d.date)} ${d.clarity?.value?.rating.toLowerCase() ?? 'no data'}`)
    .join(', ');
  return (
    <View accessibilityRole="image" accessibilityLabel={`Clarity estimate by day: ${label}`} style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-end', height: 64 }}>
        {days.map((d) => {
          const est: ClarityEstimate | null = d.clarity?.value ?? null;
          const score = est?.score ?? 0;
          const isToday = d.date === today;
          return (
            <View
              key={d.date}
              style={{
                flex: 1,
                height: score ? 13 * score : 4,
                borderRadius: 6,
                backgroundColor: score ? clarityColors[score - 1] : color.border,
                borderWidth: isToday ? 2 : 0,
                borderColor: color.ink,
              }}
            />
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {days.map((d) => {
          const isToday = d.date === today;
          return (
            <Src key={d.date} style={{ flex: 1, textAlign: 'center', fontSize: 11, ...(isToday ? { color: color.ink, fontFamily: font.bodyBold } : null) }}>
              {isToday ? 'Today' : weekday(d.date)}
            </Src>
          );
        })}
      </View>
    </View>
  );
}
