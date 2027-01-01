import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Image, PanResponder, Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Svg, { G, Path } from 'react-native-svg';
import { RatingDot, TimeStrip } from '../../components/Conditions';
import { WindLayer } from '../../components/WindLayer';
import { WindKey, WindPanel, useWind, type WindPoint } from '../../components/WindPanel';
import { getSwellMap, type SwellArea, type SwellMap } from '../../lib/api';
import { COAST } from '../../lib/coast';
import { ISLANDS, islandName, islandOf } from '../../lib/islands';
import {
  CHAIN, CLOSE_K, DETAIL_K, ISLAND_BOX, Taken, areasIn, clamp, fit, gridStep, groupBox, groupSpots, islandInView, middle, onLand, placeTiles, tilesFor, toLat, toLon, overlaps, toX, toY, visible, zoomAt,
  MAX_K, type Box, type Group, type Size, type TileSet, type View as MapView,
} from '../../lib/mapView';
import { setMapStyle, setMode, useMapStyle, useMode, type MapStyle } from '../../lib/prefs';
import { CLARITY_FT, areaName, bestRating, score, slotAt, slotLabel, spotAlert, surfText } from '../../lib/rank';
import type { Activity, IslandId, OutlookSlot, Rating, Spot, SpotConditions } from '../../lib/types';
import { useConditions, useSpots } from '../../lib/useConditions';
import { Body, CloseIcon, ChevronRight, Display, Dropdown, MinusIcon, PlusIcon, Src, color, font, ratingColor } from '../../design';

type Layer = 'both' | 'swell' | 'wind' | 'spots';
const LAYERS: { value: Layer; label: string; sub: string }[] = [
  { value: 'both', label: 'Swell and wind', sub: 'Arrows for both' },
  { value: 'swell', label: 'Swell', sub: 'Size and direction' },
  { value: 'wind', label: 'Wind', sub: 'Live lines, colors by speed' },
  { value: 'spots', label: 'Spots only', sub: 'No arrows' },
];
const STYLES: { value: MapStyle; label: string; sub: string }[] = [
  { value: 'satellite', label: 'Satellite', sub: 'Photos with towns and roads' },
  { value: 'roads', label: 'Roads', sub: 'Towns, roads and land height' },
  { value: 'chart', label: 'Chart', sub: 'Simple, easiest to read' },
];
/** Arrow colors, and the outline and number plate that lift them off a photo or a road map. */
const ON_CHART = { swell: '#0B5D64', wind: '#1A1E24' };
const INK: Record<MapStyle, { swell: string; wind: string; halo: string | null; plate: string | null }> = {
  chart: { ...ON_CHART, halo: null, plate: null },
  roads: { ...ON_CHART, halo: '#FFFFFF', plate: 'rgba(255,255,255,0.85)' },
  satellite: { swell: '#98DDD9', wind: '#FFFFFF', halo: '#1A1E24', plate: 'rgba(26,30,36,0.72)' },
};
const TOP = 124;
const REFRESH_MS = 10 * 60_000;
/** Where the finer wind grid reaches, in map units. */
const FINE_WIND: Box = [toX(-159.05), toY(21.85), toX(-155.7), toY(20.25)];

const WORDS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
const dirWord = (deg: number | null | undefined) => (deg === null || deg === undefined ? '' : WORDS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]);
const feet = (ft: number) => (ft < 1 ? '<1' : String(Math.round(ft)));

/** The wave model's hour at a spot nearest the chosen time. */
function swellHour(c: SpotConditions | undefined, o: OutlookSlot | undefined) {
  if (!c || !o) return null;
  const gap = (h: { time: string }) => Math.abs(Date.parse(h.time) - Date.parse(o.time));
  const best = c.swell.forecastHours.filter((h) => h.value !== null).sort((a, b) => gap(a) - gap(b))[0];
  return best && gap(best) <= 90 * 60_000 ? best : null;
}

/** Swell for each stretch of water in view, one hour at a time. */
function useSwell(areas: SwellArea[], slot: string, on: boolean) {
  const [got, setGot] = useState<Record<string, SwellMap>>({});
  const [failed, setFailed] = useState<Record<string, true>>({});
  const asked = useRef(new Map<string, number>());
  const [visit, setVisit] = useState(0);
  useFocusEffect(useCallback(() => setVisit((n) => n + 1), []));
  const list = on ? areas.join(',') : '';
  useEffect(() => {
    for (const a of list ? (list.split(',') as SwellArea[]) : []) {
      const key = `${a}|${slot}`;
      if (Date.now() - (asked.current.get(key) ?? 0) < REFRESH_MS) continue;
      asked.current.set(key, Date.now());
      getSwellMap(a, slot)
        .then((m) => {
          setGot((g) => ({ ...g, [key]: m }));
          // Answered, but the wave model itself is down.
          if (!m.swell.points.length) throw new Error('no swell');
          setFailed(({ [key]: _, ...rest }) => rest);
        })
        .catch(() => {
          // An hour-old arrow must not pass for a current one.
          setGot(({ [key]: old, ...rest }) => (old ? { ...rest, [key]: { ...old, swell: { ...old.swell, points: [] } } } : rest));
          setFailed((f) => ({ ...f, [key]: true }));
          // Try again on the next visit or move, but not in a tight loop.
          asked.current.set(key, Date.now() - REFRESH_MS + 30_000);
        });
    }
  }, [list, slot, visit]);
  return { got, failed: areas.length > 0 && areas.every((a) => failed[`${a}|${slot}`]) };
}

/** Land, with rings of shallower-looking water like a chart. Decorative: not depths. */
const Coast = memo(function Coast({ view, size }: { view: MapView; size: Size }) {
  const box = visible(view, size, 30 / view.k);
  const fine = view.k < 2 ? 0 : view.k < DETAIL_K ? 1 : 2;
  const shown = COAST.flatMap((c) => (c.d[fine] && overlaps(c.box, box) ? [c.d[fine]] : []));
  const px = 100 / view.k; // one screen pixel in path units
  return (
    <Svg width={size.w} height={size.h} style={StyleSheet.absoluteFill}>
      <G transform={`translate(${size.w / 2} ${size.h / 2}) scale(${view.k / 100}) translate(${-view.x * 100} ${-view.y * 100})`}>
        {([[40, '#C6ECE8'], [25, '#98DDD9'], [12, '#5CC6C6']] as const).map(([w, c]) => (
          <G key={w}>{shown.map((d, i) => <Path key={i} d={d!} fill={c} stroke={c} strokeWidth={w * px} strokeLinejoin="round" />)}</G>
        ))}
        {shown.map((d, i) => <Path key={i} d={d!} fill={color.accent} />)}
      </G>
    </Svg>
  );
});

/**
 * USGS The National Map: aerial and satellite photos with place names and
 * roads, or its topographic map. Public domain, no key. Tiles load straight
 * from USGS.
 */
const TILES = {
  satellite: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryTopo/MapServer/tile',
  roads: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile',
} as const;
const Tiles = memo(function Tiles({ from, z, x, y, cols, rows }: TileSet & { from: string }) {
  return Array.from({ length: cols * rows }, (_, i) => {
    const [c, r] = [i % cols, Math.floor(i / cols)];
    return (
      <Image
        key={`${x + c}/${y + r}`}
        source={{ uri: `${from}/${z}/${y + r}/${x + c}` }}
        accessible={false}
        // A hair over 256, so no seams show between scaled tiles.
        style={{ position: 'absolute', left: c * 256, top: r * 256, width: 256.6, height: 256.6 }}
      />
    );
  });
});

/** A wider, blurrier level sits underneath, so moving doesn't flash empty squares. */
function Photos({ view, size, style }: { view: MapView; size: Size; style: 'satellite' | 'roads' }) {
  return [3, 0].map((coarser) => {
    const t = tilesFor(view, size, coarser);
    const { left, top, scale } = placeTiles(t, view, size);
    return (
      <View key={coarser} aria-hidden style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, pointerEvents: 'none', transformOrigin: '0 0', transform: [{ translateX: left }, { translateY: top }, { scale }] }}>
        <Tiles from={TILES[style]} {...t} />
      </View>
    );
  });
}

/** Just the coastline, on top of the wind colors. */
const Shore = memo(function Shore({ view, size }: { view: MapView; size: Size }) {
  const seen = visible(view, size, 2 / view.k);
  const fine = view.k < 2 ? 0 : view.k < DETAIL_K ? 1 : 2;
  return (
    <Svg width={size.w} height={size.h} style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}>
      <G transform={`translate(${size.w / 2} ${size.h / 2}) scale(${view.k / 100}) translate(${-view.x * 100} ${-view.y * 100})`}>
        {COAST.map((c, i) => c.d[fine] && overlaps(c.box, seen) && <Path key={i} d={c.d[fine]!} fill={color.ink} fillOpacity={view.k < DETAIL_K ? 0.22 : 0} stroke="#FFFFFF" strokeWidth={130 / view.k} strokeLinejoin="round" />)}
      </G>
    </Svg>
  );
});

const Target = ({ x, y }: { x: number; y: number }) => (
  <Svg width={44} height={44} viewBox="-22 -22 44 44" style={{ position: 'absolute', left: x - 22, top: y - 22, pointerEvents: 'none' }}>
    {([[5.5, color.ink], [2.5, '#FFFFFF']] as const).map(([w, c]) => (
      <Path key={w} d="M-14 0a14 14 0 1 0 28 0a14 14 0 1 0 -28 0M0 -18v9M0 18v-9M-18 0h9M18 0h-9" fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" />
    ))}
  </Svg>
);

/** Arrows point the way the swell or wind is going; the words say where it comes from. */
function arrow(x: number, y: number, from: number, kind: 'swell' | 'wind'): string {
  const a = ((from + 180) * Math.PI) / 180;
  const p = (fwd: number, side: number) =>
    `${(x + fwd * Math.sin(a) + side * Math.cos(a)).toFixed(1)} ${(y - fwd * Math.cos(a) + side * Math.sin(a)).toFixed(1)}`;
  return kind === 'swell'
    ? `M${p(-10, 0)}L${p(9, 0)}M${p(3, -6)}L${p(10, 0)}L${p(3, 6)}`
    : `M${p(-11, 0)}L${p(10, 0)}M${p(6, -3.5)}L${p(10, 0)}L${p(6, 3.5)}M${p(-11, 0)}L${p(-14, 6)}M${p(-7, 0)}L${p(-10, 6)}`;
}

interface Mark {
  x: number;
  y: number;
  from: number;
  text: string;
  kind: 'swell' | 'wind';
}

export default function MapPage() {
  const mode = useMode();
  const mapStyle = useMapStyle();
  const ink = INK[mapStyle];
  const { spots, failed: noSpots } = useSpots();
  const [size, setSize] = useState<Size | null>(null);
  const [panel, setPanel] = useState(150);
  const [view, setViewState] = useState<MapView | null>(null);
  const [layer, setLayer] = useState<Layer>('both');
  const [picked, setPicked] = useState<string | null>(null);
  const [time, setTime] = useState('now');
  const [windTime, setWindTime] = useState('now');
  const [windPoint, setWindPoint] = useState<WindPoint | null>(null);
  const windView = layer === 'wind';
  const inset = useMemo(() => ({ top: TOP, bottom: panel }), [panel]);

  // The gesture handlers are made once, so they read the latest values from here.
  const dragged = useRef(0); // when the map last moved under a finger
  const live = useRef({ view, size, inset, windView });
  live.current = { view, size, inset, windView };
  const frame = useRef(0);
  const setView = useCallback((v: MapView) => {
    const { size: z, inset: i } = live.current;
    if (!z) return;
    const next = clamp(v, z, i);
    live.current.view = next;
    setViewState(next);
  }, []);
  const stop = () => cancelAnimationFrame(frame.current);
  const fly = useCallback((to: MapView) => {
    const from = live.current.view;
    stop();
    if (!from) return setView(to);
    const t0 = Date.now();
    const tick = () => {
      const t = Math.min(1, (Date.now() - t0) / 420);
      const e = 1 - (1 - t) ** 3;
      const k = from.k * (to.k / from.k) ** e;
      // Move in step with the zoom, so the target doesn't swing off screen.
      const m = Math.abs(to.k - from.k) < 0.01 ? e : (1 / from.k - 1 / k) / (1 / from.k - 1 / to.k);
      setView({ k, x: from.x + (to.x - from.x) * m, y: from.y + (to.y - from.y) * m });
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    tick();
  }, [setView]);
  useEffect(() => stop, []);

  // The card grows when a point is picked: bring the point back out from under it.
  useEffect(() => {
    const { view: v, size: z } = live.current;
    if (!windPoint || !v || !z) return;
    const y = (toY(windPoint.lat) - v.y) * v.k + z.h / 2;
    const over = y - (z.h - panel - 120);
    if (over > 0) fly({ ...v, y: v.y + over / v.k });
  }, [windPoint, panel, fly]);

  // Open on the whole chain. After that the map stays where it was left.
  useEffect(() => {
    if (size && !live.current.view) setView(fit(CHAIN, size, live.current.inset));
  }, [size, setView]);

  // ---- Moving around ------------------------------------------------------
  const box = useRef<ComponentRef<typeof View>>(null);
  const pan = useMemo(() => {
    let last: { x: number; y: number; d: number; n: number } | null = null;
    let moved = false; // dragged or pinched, even if it ended where it began
    const read = (e: GestureResponderEvent) => {
      const t = e.nativeEvent.touches ?? [];
      const pts = t.length ? t.slice(0, 2) : [e.nativeEvent];
      const [a, b] = [pts[0], pts[1] ?? pts[0]];
      return { x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, d: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY), n: pts.length };
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      // A drag that starts on a pin still moves the map; a tap still reaches the pin.
      onMoveShouldSetPanResponderCapture: (e, g) => (e.nativeEvent.touches?.length ?? 0) > 1 || Math.hypot(g.dx, g.dy) > 6,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        stop();
        moved = false;
        last = read(e);
      },
      onPanResponderMove: (e, g) => {
        const now = read(e);
        if (now.n > 1 || Math.hypot(g.dx, g.dy) > 6) {
          moved = true;
          dragged.current = Date.now();
        }
        const { view: v, size: z } = live.current;
        // A finger added or lifted: start again from here instead of jumping.
        if (v && z && last && last.n === now.n) {
          let next = { ...v, x: v.x - (now.x - last.x) / v.k, y: v.y - (now.y - last.y) / v.k };
          if (now.n > 1 && last.d > 0) next = zoomAt(next, now.d / last.d, now.x, now.y, z);
          setView(next);
        }
        last = now;
      },
      // In the wind view a tap reads the wind there. Otherwise, with the whole
      // chain in view, a tap on or near an island opens it.
      onPanResponderRelease: (e, g) => {
        const { view: v, size: z, inset: i, windView: windy } = live.current;
        if (!v || !z || Math.hypot(g.dx, g.dy) > 6 || moved || (!windy && islandInView(v, z, i))) return;
        const r = Platform.OS === 'web' ? (box.current as unknown as HTMLElement).getBoundingClientRect() : { left: 0, top: 0 };
        const x = v.x + (e.nativeEvent.pageX - r.left - z.w / 2) / v.k;
        const y = v.y + (e.nativeEvent.pageY - r.top - z.h / 2) / v.k;
        if (windy) return setWindPoint({ lat: toLat(y), lon: toLon(x) });
        const gap = (b: Box) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3])) * v.k;
        const hit = [...ISLANDS].sort((a, b) => gap(ISLAND_BOX[a.id]) - gap(ISLAND_BOX[b.id]))[0];
        if (gap(ISLAND_BOX[hit.id]) < 24) fly(fit(ISLAND_BOX[hit.id], z, i));
      },
    });
  }, [setView, fly]);

  // Mouse wheel and trackpad, on the web.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = box.current as unknown as HTMLElement | null;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      stop();
      const { view: v, size: z } = live.current;
      const r = el.getBoundingClientRect();
      if (v && z) setView(zoomAt(v, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002)), e.clientX - r.left, e.clientY - r.top, z));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [setView]);

  // ---- Data for what is in view -------------------------------------------
  const near = view && size ? islandInView(view, size, inset) : null;
  const mine = useMemo(() => (spots ?? []).filter((s) => s.activities.includes(mode)), [spots, mode]);
  const shownBox = view && size ? visible(view, size) : null;
  // Wait for the map to rest before asking, so a fly-by doesn't load every island.
  const [rest, setRest] = useState<{ near: IslandId | null; areas: string }>({ near: null, areas: '' });
  const areasNow = shownBox ? areasIn(shownBox).join(',') : '';
  useEffect(() => {
    const t = setTimeout(() => setRest({ near, areas: areasNow }), 250);
    return () => clearTimeout(t);
  }, [near, areasNow]);
  const areas = useMemo(() => (rest.areas ? (rest.areas.split(',') as SwellArea[]) : []), [rest.areas]);
  // The island in view, plus any spot of a neighbor that has come on screen.
  const islandsSeen = near && shownBox ? ISLANDS.filter((i) => i.id === near || (view!.k >= DETAIL_K / 2 && overlaps(ISLAND_BOX[i.id], shownBox))).map((i) => i.id) : [];
  const seenKey = rest.near ? islandsSeen.join(',') : '';
  const wanted = useMemo(() => (spots ?? []).filter((s) => seenKey.split(',').includes(islandOf(s))), [spots, seenKey]);
  const { conds, settled, offline } = useConditions(wanted);
  const { got, failed: noSwell } = useSwell(areas, time, layer === 'both' || layer === 'swell');

  const fineWind = !!shownBox && view!.k > 1.6 && overlaps(FINE_WIND, shownBox);
  const wind = useWind(windView, windTime, fineWind);

  const slots =
    Object.values(got).map((m) => m.slots).sort((a, b) => b[0].time.localeCompare(a[0].time))[0] ??
    wanted.flatMap((s) => (conds[s.id]?.outlook ? [conds[s.id].outlook!] : []))[0] ?? [];
  useEffect(() => {
    if (time !== 'now' && slots.length && !slots.some((o) => o.time === time)) setTime('now');
  }, [slots, time]);
  const slot = slots.find((o) => (time === 'now' ? o.now : o.time === time));
  const when = slot ? slotLabel(slot).spoken : 'now';

  const spot = picked ? mine.find((s) => s.id === picked) : undefined;
  const pick = (s: Spot) => {
    if (windView) return setWindPoint({ lat: s.lat, lon: s.lon, spot: s });
    setPicked(s.id);
    const { view: v, size: z } = live.current;
    if (!v || !z) return;
    const k = Math.max(v.k, DETAIL_K);
    // The card is taller than the panel it replaces; keep the spot above it.
    fly({ k, x: toX(s.lon), y: toY(s.lat) + (Math.max(panel, 290) - TOP) / 2 / k });
  };
  const zoom = (f: number) => {
    if (!view || !size) return;
    // Around the picked spot, so it doesn't slide under the card; else around the middle.
    const at = spot && { x: (toX(spot.lon) - view.x) * view.k + size.w / 2, y: (toY(spot.lat) - view.y) * view.k + size.h / 2 };
    const seen = at && at.x > 0 && at.x < size.w && at.y > TOP && at.y < size.h - panel;
    fly(clamp(zoomAt(view, f, seen ? at.x : size.w / 2, seen ? at.y : (TOP + size.h - panel) / 2, size), size, inset));
  };
  const goIsland = (v: IslandId | 'all') => {
    setPicked(null);
    if (size) fly(fit(v === 'all' ? CHAIN : ISLAND_BOX[v], size, inset));
  };

  const scene = view && size ? buildScene({ view, size, panel, near, mine, conds, mode, time, layer, picked: spot?.id ?? null, areas, got }) : null;
  const local = near ? mine.filter((s) => islandOf(s) === near) : [];
  const windOn = layer === 'both';
  const swellOn = layer === 'both' || layer === 'swell';
  const offlineAt = wanted.some((s) => offline[s.id]);
  const hint = noSpots
    ? "Can't load spots. Check your connection."
    : !near
      ? `Tap an island to see its spots${windOn ? ' and wind' : ''}.`
      : view!.k >= DETAIL_K
        ? mode === 'dive' ? 'Number in a dot: visibility in feet.' : 'Number in a dot: surf in feet.'
        : 'Tap a spot, or a white number to zoom in.';

  return (
    <View
      ref={box}
      style={s.map}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (w && h) setSize((z) => (z && z.w === w && z.h === h ? z : { w, h }));
      }}
    >
      {view && size && scene && (
        <View style={[StyleSheet.absoluteFill, webTouch]} {...pan.panHandlers}>
          {/* The chart stays underneath, and shows through if the photos don't load. */}
          <Coast view={view} size={size} />
          {mapStyle !== 'chart' && <Photos key={mapStyle} style={mapStyle} view={view} size={size} />}
          {windView && <WindLayer view={view} size={size} coarse={wind.drawn.coarse} fine={wind.drawn.fine} active={wind.active} />}
          {windView && <Shore view={view} size={size} />}
          {windView && windPoint && !windPoint.spot && <Target x={(toX(windPoint.lon) - view.x) * view.k + size.w / 2} y={(toY(windPoint.lat) - view.y) * view.k + size.h / 2} />}
          <Svg width={size.w} height={size.h} style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} accessibilityLabel="Swell and wind arrows">
            {(['wind', 'swell'] as const).map((kind) => {
              const d = scene.marks.filter((m) => m.kind === kind).map((m) => arrow(m.x, m.y, m.from, kind)).join('');
              const w = kind === 'swell' ? 3 : 1.8;
              const line = { d, fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
              return (
                <G key={kind}>
                  {ink.halo && <Path {...line} stroke={ink.halo} strokeOpacity={0.8} strokeWidth={w + 3} />}
                  <Path {...line} stroke={ink[kind]} strokeWidth={w} />
                </G>
              );
            })}
          </Svg>
          {scene.marks.map((m, i) => (
            <Text key={i} style={[s.mark, { left: m.x - 7 - m.text.length * 4, width: 14 + m.text.length * 8, top: m.y + 13, color: ink[m.kind] }, ink.plate && { backgroundColor: ink.plate }]}>{m.text}</Text>
          ))}
          {scene.labels.map((n) => (
            <Text key={n.id} numberOfLines={1} style={[s.name, { left: n.x, top: n.y, width: n.w }]}>{n.text}</Text>
          ))}
          {!near && ISLANDS.map((i) => {
            const m = middle(ISLAND_BOX[i.id]);
            const count = mine.filter((x) => islandOf(x) === i.id).length;
            return (
              <Pressable
                key={i.id}
                accessibilityRole="button"
                accessibilityLabel={`${i.name}, ${count} spots. Zoom in`}
                onPress={() => goIsland(i.id)}
                style={[s.pillHit, { left: (m.x - view.x) * view.k + size.w / 2 - 50 + NUDGE[i.id][0], top: (m.y - view.y) * view.k + size.h / 2 - 22 + NUDGE[i.id][1] }]}
              >
                <View style={s.pill}><Text style={s.pillText}>{i.name}</Text></View>
              </Pressable>
            );
          })}
          {near && scene.groups.map((g) => (
            <Pin key={g.spots[0].id} g={g} plain={windView} conds={conds} settled={settled} mode={mode} time={time} big={view.k >= DETAIL_K} on={g.spots[0].id === (windView ? windPoint?.spot?.id : picked)}
              onPress={() => Date.now() - dragged.current > 200 && (g.spots.length > 1 ? (setPicked(null), fly(closer(g.spots, view, size, inset))) : pick(g.spots[0]))} />
          ))}
        </View>
      )}

      <View style={s.top}>
        <View style={s.topRow}>
          <Dropdown
            label="Island"
            value={near ?? 'all'}
            onChange={goIsland}
            options={[{ value: 'all', label: 'All islands', sub: 'See the whole chain' }, ...ISLANDS.map((i) => {
              const n = mine.filter((x) => islandOf(x) === i.id).length;
              return { value: i.id, label: i.name, sub: spots ? `${n} ${mode === 'dive' ? 'dive' : 'fishing'} ${n === 1 ? 'spot' : 'spots'}` : undefined };
            })]}
          />
          <Dropdown label="Map shows" value={layer} onChange={(l) => { setLayer(l); setPicked(null); setWindPoint(null); }} options={LAYERS} />
        </View>
        <View accessibilityRole="radiogroup" accessibilityLabel="Activity" style={{ flexDirection: 'row', gap: 8, pointerEvents: 'box-none' }}>
          {(['dive', 'fish'] as const).map((m) => (
            <Pressable key={m} accessibilityRole="radio" accessibilityState={{ checked: mode === m }} onPress={() => setMode(m)} style={[s.modeBtn, mode === m && { backgroundColor: color.accent }]}>
              <Text style={[s.modeText, mode === m && { color: color.onAccent }]}>{m === 'dive' ? 'Dive' : 'Fish'}</Text>
            </Pressable>
          ))}
          <View style={{ flex: 1, pointerEvents: 'none' }} />
          <Dropdown label="Map style" value={mapStyle} onChange={setMapStyle} options={STYLES} />
        </View>
      </View>

      <View style={s.zoom}>
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom in" onPress={() => zoom(1.9)} style={s.zoomBtn}><PlusIcon color={color.ink} /></Pressable>
        <View style={{ height: 1, backgroundColor: color.border }} />
        <Pressable accessibilityRole="button" accessibilityLabel="Zoom out" onPress={() => zoom(1 / 1.9)} style={s.zoomBtn}><MinusIcon color={color.ink} /></Pressable>
      </View>

      <View style={s.bottom} onLayout={(e) => setPanel(Math.round(e.nativeEvent.layout.height))}>
        {windView && (
          <View style={s.legend}>
            <WindKey />
            {mapStyle !== 'chart' && <Text style={[s.keyText, { color: color.muted }]}>Map: USGS</Text>}
          </View>
        )}
        {!windView && (swellOn || windOn || mapStyle !== 'chart') && (
          <View style={s.legend}>
            {swellOn && !noSwell && <Key kind="swell" text="Swell, ft" />}
            {windOn && near && <Key kind="wind" text="Wind, mph" />}
            {swellOn && noSwell && <Text style={s.keyText}>Swell model not answering</Text>}
            {windOn && !near && <Text style={s.keyText}>Zoom in for wind</Text>}
            {mapStyle !== 'chart' && <Text style={[s.keyText, { color: color.muted }]}>Map: USGS</Text>}
          </View>
        )}
        <View style={s.panel}>
          <View style={s.inner}>
            {windView ? (
              <WindPanel point={windPoint} onClose={() => setWindPoint(null)} coarse={wind.coarse} fine={wind.fine} state={wind.state} time={windTime} onTime={setWindTime} />
            ) : spot ? (
              <SpotCard spot={spot} c={conds[spot.id]} done={!!settled[spot.id]} saved={!!offline[spot.id]} mode={mode} time={time} when={when} onClose={() => setPicked(null)} />
            ) : (
              <View style={{ gap: 8 }}>
                <Body style={{ fontSize: 15 }}>{hint}</Body>
                {near && <View style={{ flexDirection: 'row', gap: 14 }}>
                  {(['Good', 'Fair', 'Rough'] as const).map((r) => (
                    <View key={r} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><RatingDot rating={r} size={11} /><Text style={s.keyText}>{r}</Text></View>
                  ))}
                  <Text style={[s.keyText, { color: color.muted }]}>Our estimate</Text>
                </View>}
                {offlineAt && <Src>No connection. Showing numbers saved on this phone.</Src>}
              </View>
            )}
            {!windView && slots.length > 0 && (
              <TimeStrip slots={slots} selected={time} onSelect={setTime} rating={near ? (k) => bestRating(spot ? [spot] : local, conds, mode, k) : undefined} />
            )}
          </View>
        </View>
      </View>
    </View>
  );
}

/** Where each name sits beside its island, in pixels, so the land shows and close neighbors don't collide. */
const NUDGE: Record<IslandId, [number, number]> = { kauai: [4, -38], oahu: [-10, -38], molokai: [34, -34], lanai: [-34, 34], maui: [62, -14], hawaii: [0, 4] };

/** Zoom far enough to pull a group apart, always by a clear step. */
function closer(spots: Spot[], v: MapView, size: Size, inset: { top: number; bottom: number }): MapView {
  const to = fit(groupBox(spots), size, inset);
  const k = Math.min(MAX_K, Math.max(to.k, v.k * 1.8));
  const m = middle(groupBox(spots));
  return { k, x: m.x, y: m.y + (inset.bottom - inset.top) / 2 / k };
}

interface SceneInput {
  view: MapView;
  size: Size;
  panel: number;
  near: IslandId | null;
  mine: Spot[];
  conds: Record<string, SpotConditions>;
  mode: Activity;
  time: string;
  layer: Layer;
  picked: string | null;
  areas: SwellArea[];
  got: Record<string, SwellMap>;
}

/** Decides what fits on screen. Pins first, then names, wind beside the pins, and swell in the open water left. */
function buildScene({ view, size, panel, near, mine, conds, mode, time, layer, picked, areas, got }: SceneInput) {
  const taken = new Taken();
  const marks: Mark[] = [];
  const labels: { id: string; text: string; x: number; y: number; w: number }[] = [];
  const X = (lon: number) => (toX(lon) - view.x) * view.k + size.w / 2;
  const Y = (lat: number) => (toY(lat) - view.y) * view.k + size.h / 2;
  // Nothing is drawn under the controls.
  taken.add([0, 0, size.w, TOP]);
  taken.add([size.w - 64, TOP, size.w, TOP + 104]);
  taken.add([0, size.h - panel, size.w, size.h]);

  // An arrow and its number, clear of land: dark marks vanish on dark ground.
  const wet = (x: number, y: number) =>
    [[0, 0], [0, -13], [-11, -9], [11, -9], [-9, 22], [9, 22]].every(([a, b]) => !onLand(view.x + (x + a - size.w / 2) / view.k, view.y + (y + b - size.h / 2) / view.k, view.k >= CLOSE_K));
  const onScreen = (x: number, y: number) => x > -20 && x < size.w + 20 && y > -20 && y < size.h + 20;
  const groups = near ? groupSpots(mine, view, size, picked).filter((g) => onScreen(g.x, g.y)) : [];
  for (const g of groups) taken.add([g.x - 20, g.y - 20, g.x + 20, g.y + 20]);
  if (!near)
    for (const i of ISLANDS) {
      const m = middle(ISLAND_BOX[i.id]);
      const [x, y] = [(m.x - view.x) * view.k + size.w / 2 + NUDGE[i.id][0], (m.y - view.y) * view.k + size.h / 2 + NUDGE[i.id][1]];
      taken.add([x - 44, y - 18, x + 44, y + 18]);
    }

  const wind = near && layer === 'both';
  const arrowAt = (g: Group, kind: Mark['kind']) => {
    // The best-rated spot speaks for a group, like its color does.
    const s0 = [...g.spots].sort((a, b) => (score(b, slotAt(conds[b.id], time), mode) ?? -999) - (score(a, slotAt(conds[a.id], time), mode) ?? -999))[0];
    const o = slotAt(conds[s0.id], time);
    const swell = kind === 'swell' ? swellHour(conds[s0.id], o) : null;
    const from = kind === 'wind' ? o?.wind?.directionDeg : swell?.directionDeg;
    if (from === null || from === undefined) return;
    const text = kind === 'wind' ? String(o!.wind!.mph) : feet(swell!.value!);
    // Out to sea from the spot, so it doesn't cover the shore.
    const arc = s0.exposure;
    const sea = arc.from + ((arc.to - arc.from + 360) % 360) / 2;
    for (const turn of [0, 35, -35, 70, -70])
      for (const r of [50, 68, 96]) {
        const a = ((sea + turn) * Math.PI) / 180;
        const [x, y] = [g.x + r * Math.sin(a), g.y - r * Math.cos(a)];
        if (wet(x, y) && taken.claim([x - 16, y - 15, x + 16, y + 27])) return void marks.push({ x, y, from, text, kind });
      }
  };
  const label = (g: Group) => {
    const { name } = g.spots[0];
    const w = Math.round(name.length * 7.1 + (name.match(/[mw]/gi)?.length ?? 0) * 4 + 12);
    for (const [x, y] of [[g.x + 22, g.y - 10], [g.x - 22 - w, g.y - 10], [g.x - w / 2, g.y + 22], [g.x - w / 2, g.y - 42]])
      if (x > 4 && x + w < size.w - 4 && taken.claim([x, y, x + w, y + 20])) return void labels.push({ id: g.spots[0].id, text: g.spots[0].name, x, y, w });
  };
  const order = [...groups].sort((a, b) => Number(b.spots[0].id === picked) - Number(a.spots[0].id === picked));
  const swellOn = layer === 'both' || layer === 'swell';
  if (swellOn && view.k >= CLOSE_K) order.forEach((g) => arrowAt(g, 'swell'));
  if (wind) order.forEach((g) => arrowAt(g, 'wind'));
  order.filter((g) => g.spots.length === 1).forEach(label);

  if (swellOn) {
    // The whole chain leaves little room between names, so there any point that fits will do.
    const step = near ? gridStep(view.k) : 4;
    for (const a of areas)
      for (const [lat, lon, ft, , from] of got[`${a}|${time}`]?.swell.points ?? []) {
        // The same grid lines at every zoom, so arrows stay put while you move.
        if (Math.round(lat / 0.02) % step || Math.round(lon / 0.02) % step) continue;
        const [x, y] = [X(lon), Y(lat)];
        if (!onScreen(x, y)) continue;
        const b: Box = near ? [x - 16, y - 15, x + 16, y + 27] : [x - 24, y - 20, x + 24, y + 32];
        if (taken.free(b) && wet(x, y) && taken.claim(b)) marks.push({ x, y, from, text: feet(ft), kind: 'swell' });
      }
  }
  return { marks, labels, groups };
}

function Pin({ g, plain, conds, settled, mode, time, big, on, onPress }: {
  g: Group; /** In the wind view pins only mark places. */ plain: boolean; conds: Record<string, SpotConditions>; settled: Record<string, true>; mode: Activity; time: string; big: boolean; on: boolean; onPress: () => void;
}) {
  const many = g.spots.length > 1;
  const first = g.spots[0];
  const o = plain ? undefined : slotAt(conds[first.id], time);
  const r: Rating | null = o?.rating[mode] ?? null;
  const warn = plain ? undefined : g.spots.map((x) => spotAlert(conds[x.id], slotAt(conds[x.id], time)?.rating[mode] ?? null)).find((a) => a);
  const num = mode === 'dive' ? (o?.clarity ? { '<5': '<5', '5–15': '5+', '15–30': '15+', '30–50': '30+', '50+': '50+' }[CLARITY_FT[o.clarity]] : '') : o?.surf ? String(o.surf.hi) : '';
  const d = many ? 30 : big && !plain ? 34 : plain ? 16 : 22;
  const word = r ?? (conds[first.id] || settled[first.id] ? 'not rated' : 'checking');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={[many ? `${g.spots.length} spots near ${first.name}. Zoom in` : plain ? `Wind at ${first.name}` : `${first.name}, ${word}`, warn?.event].filter(Boolean).join(', ')}
      onPress={onPress}
      style={[s.pin, { left: g.x - 22, top: g.y - 22, zIndex: on ? 2 : 1 }]}
    >
      <View style={[
        { width: d, height: d, borderRadius: d / 2, borderWidth: warn ? 2.5 : 2, borderColor: warn ? color.danger : color.ink, alignItems: 'center', justifyContent: 'center', backgroundColor: !many && r ? ratingColor[r].bg : color.card },
        s.halo, on && s.haloOn,
      ]}>
        {many ? <Text style={s.pinMany}>{g.spots.length}</Text> : big && num ? <Text style={[s.pinNum, { color: r ? ratingColor[r].fg : color.ink }]}>{num}</Text> : null}
      </View>
    </Pressable>
  );
}

function SpotCard({ spot, c, done, saved, mode, time, when, onClose }: {
  spot: Spot; c?: SpotConditions; done: boolean; saved: boolean; mode: Activity; time: string; when: string; onClose: () => void;
}) {
  const o = slotAt(c, time);
  const r = o?.rating[mode] ?? null;
  const alert = spotAlert(c, r);
  const swell = swellHour(c, o);
  const act = mode === 'dive' ? 'diving' : 'fishing';
  const text = r ? `${r} for ${act} ${when}` : c || done ? 'Not enough data to rate it' : 'Checking…';
  const cells = [
    ['Swell', swell ? `${swell.value!.toFixed(1)} ft${swell.directionDeg === null ? '' : `, ${dirWord(swell.directionDeg)}`}` : '–'],
    ['Wind', o?.wind ? `${o.wind.mph} mph${o.wind.directionDeg === null ? '' : `, ${dirWord(o.wind.directionDeg)}`}` : '–'],
    mode === 'dive' ? ['Visibility', o?.clarity ? `${CLARITY_FT[o.clarity]} ft` : '–'] : ['Surf', o?.surf ? `${surfText(o)} ft` : '–'],
  ];
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Display heading style={{ fontSize: 21, lineHeight: 26 }}>{spot.name}</Display>
          <Src>{areaName(spot)}, {islandName(islandOf(spot))}</Src>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={s.close}><CloseIcon color={color.ink} /></Pressable>
      </View>
      <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <RatingDot rating={r} size={13} />
        <Body style={{ flexShrink: 1, fontSize: 15 }}>{text}</Body>
      </View>
      {alert && <Body style={{ fontSize: 15, fontFamily: font.bodySemi, color: color.warnText }}>{alert.event}</Body>}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {cells.map(([k, v]) => (
          <View key={k} style={{ flexGrow: 1 }}>
            <Src>{k}</Src>
            <Text style={s.cell}>{v}</Text>
          </View>
        ))}
      </View>
      <Src>{saved ? 'No connection: saved numbers, may have changed. ' : ''}Swell is a model forecast. Wind is {o?.wind?.kind === 'measured' ? 'measured nearby' : 'a forecast'}. {mode === 'dive' ? 'Visibility and rating are our estimate.' : 'Surf is the NWS forecast. The rating is our estimate.'}</Src>
      <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: '/spot/[id]', params: { id: spot.id, mode } })} style={s.open}>
        <Text style={s.openText}>Open spot</Text>
        <ChevronRight color={color.onAccent} />
      </Pressable>
    </View>
  );
}

const Key = ({ kind, text }: { kind: 'swell' | 'wind'; text: string }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
    <Svg width={30} height={16}>
      <Path d={arrow(15, kind === 'wind' ? 6 : 8, 270, kind)} stroke={ON_CHART[kind]} strokeWidth={kind === 'swell' ? 3 : 1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
    <Text style={s.keyText}>{text}</Text>
  </View>
);

/** Keeps the browser from scrolling or zooming the page under the map. */
const webTouch = Platform.OS === 'web' ? ({ touchAction: 'none', userSelect: 'none', cursor: 'grab' } as object) : null;

const s = StyleSheet.create({
  map: { flex: 1, overflow: 'hidden', backgroundColor: color.page },
  top: { position: 'absolute', left: 16, right: 16, top: 14, gap: 8, pointerEvents: 'box-none' },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, pointerEvents: 'box-none' },
  modeBtn: { minHeight: 44, minWidth: 64, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1.5, borderColor: color.ink, backgroundColor: color.card, boxShadow: '0 0 0 2px #FFFFFF' },
  modeText: { fontFamily: font.bodySemi, fontSize: 15, color: color.ink },
  zoom: { position: 'absolute', right: 16, top: TOP + 4, borderRadius: 12, borderWidth: 1.5, borderColor: color.ink, backgroundColor: color.card, overflow: 'hidden' },
  zoomBtn: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  mark: { position: 'absolute', borderRadius: 7, textAlign: 'center', fontFamily: font.bodySemi, fontSize: 12, lineHeight: 15, pointerEvents: 'none' },
  name: { position: 'absolute', height: 20, lineHeight: 20, textAlign: 'center', borderRadius: 6, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.94)', fontFamily: font.bodySemi, fontSize: 13, color: color.ink, pointerEvents: 'none' },
  pin: { position: 'absolute', width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  halo: { boxShadow: '0 0 0 2px #FFFFFF' },
  haloOn: { boxShadow: '0 0 0 3px #FFFFFF, 0 0 0 5.5px #1A1E24' },
  pinMany: { fontFamily: font.bodyBold, fontSize: 14, color: color.ink },
  pinNum: { fontFamily: font.bodyBold, fontSize: 12 },
  pillHit: { position: 'absolute', width: 100, height: 44, alignItems: 'center', justifyContent: 'center' },
  pill: { height: 32, paddingHorizontal: 11, borderRadius: 16, borderWidth: 1.5, borderColor: color.ink, backgroundColor: color.card, justifyContent: 'center' },
  pillText: { fontFamily: font.bodySemi, fontSize: 14, color: color.ink },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, pointerEvents: 'box-none' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'flex-start', columnGap: 14, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.94)', pointerEvents: 'none' },
  keyText: { fontFamily: font.body, fontSize: 14, color: color.ink },
  panel: { backgroundColor: color.card, borderTopWidth: 1, borderColor: color.ink, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 },
  inner: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 12 },
  close: { width: 44, height: 44, marginTop: -6, marginRight: -10, alignItems: 'center', justifyContent: 'center' },
  cell: { fontFamily: font.bodySemi, fontSize: 15, lineHeight: 20, color: color.ink },
  open: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderRadius: 12, backgroundColor: color.accent, paddingHorizontal: 16 },
  openText: { fontFamily: font.bodySemi, fontSize: 16, color: color.onAccent },
});
