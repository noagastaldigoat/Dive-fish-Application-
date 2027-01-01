import type { ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { Link, router, type Href } from 'expo-router';
import { color, font, MAX_WIDTH, radius, space } from './tokens';
import { BackIcon, ClockIcon, DiveIcon, FishIcon, WarnIcon } from './icons';
import type { Activity, ReadingKind } from '../lib/types';

/* ---------- Text ---------- */

type TP = { children: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number };

/** Bai Jamjuree headline text. Pass heading for a screen or section title (screen readers jump between them). */
export const Display = ({ children, style, numberOfLines, heading }: TP & { heading?: boolean }) => (
  <Text numberOfLines={numberOfLines} style={[t.display, style]} accessibilityRole={heading ? 'header' : undefined}>
    {children}
  </Text>
);
/** Body text (IBM Plex Sans). */
export const Body = ({ children, style, numberOfLines }: TP) => (
  <Text numberOfLines={numberOfLines} style={[t.body, style]}>
    {children}
  </Text>
);
/** Small grey source / caption line. */
export const Src = ({ children, style }: TP) => <Text style={[t.src, style]}>{children}</Text>;
/** Uppercase section label. */
export const Label = ({ children, style }: TP) => (
  <Text accessibilityRole="header" style={[t.label, style]}>
    {children}
  </Text>
);
/** Big number used in tiles (28 px Bai Jamjuree). */
export const Big = ({ children, style }: TP) => <Text style={[t.big, style]}>{children}</Text>;

/* ---------- Layout ---------- */

/** Scrolling page with the 390 px mockup column, centred on wide screens. */
export function Screen({ children, gap = space.stack, top = 16, refreshControl }: {
  children: ReactNode;
  gap?: number;
  top?: number;
  refreshControl?: React.ComponentProps<typeof ScrollView>['refreshControl'];
}) {
  return (
    <ScrollView style={{ backgroundColor: color.page }} refreshControl={refreshControl}>
      {/* role="main": one landmark per screen, so screen-reader users can jump to the content. */}
      <View role="main" style={[l.column, { gap, paddingTop: top }]}>{children}</View>
    </ScrollView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[l.card, style]}>{children}</View>;
}

/** Card header row: label on the left, chip on the right. */
export function CardHeader({ title, chip }: { title: string; chip?: ReactNode }) {
  return (
    <View style={l.rowCenter}>
      <Label>{title}</Label>
      {chip}
    </View>
  );
}

/** Grey tile inside a card (swell, wind). */
export function Tile({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[l.tile, style]}>{children}</View>;
}

export const Divider = () => <View style={{ height: 1, backgroundColor: color.divider }} />;

/** Equal-width columns, like CSS grid repeat(n, 1fr). */
export function Grid({ children, gap = 12 }: { children: ReactNode; gap?: number }) {
  return <View style={{ flexDirection: 'row', gap }}>{children}</View>;
}
export const Col = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => (
  <View style={[{ flex: 1, minWidth: 0 }, style]}>{children}</View>
);

/** Label-over-value pair used in stat grids. */
export function Stat({ label, value, sub, align = 'left' }: { label: string; value: string; sub?: string; align?: 'left' | 'center' }) {
  const ta = { textAlign: align } as const;
  return (
    <View>
      <Src style={ta}>{label}</Src>
      <Body style={[{ fontFamily: font.bodySemi, fontSize: 14 }, ta]}>{value}</Body>
      {sub ? <Src style={ta}>{sub}</Src> : null}
    </View>
  );
}

/* ---------- Chips ---------- */

export type ChipTone = 'measured' | 'forecast' | 'estimate' | 'warn' | 'ok' | 'alert' | 'danger';

const CHIP: Record<ChipTone, { bg: string; fg: string; dashed?: boolean; outline?: boolean }> = {
  measured: { bg: color.measuredBg, fg: color.measuredText },
  ok: { bg: color.measuredBg, fg: color.measuredText },
  forecast: { bg: color.forecastBg, fg: color.forecastText },
  estimate: { bg: color.estimateBg, fg: color.estimateText, dashed: true },
  // Old or missing data. Kept neutral so pink on a card always means a real NWS alert.
  warn: { bg: color.card, fg: color.muted, outline: true },
  // NWS watches/advisories (pale pink) and warnings (solid hibiscus).
  alert: { bg: color.warnBg, fg: color.warnInk },
  danger: { bg: color.danger, fg: color.onAccent },
};

export function Chip({ tone, children, icon, style }: { tone: ChipTone; children: ReactNode; icon?: 'clock'; style?: StyleProp<ViewStyle> }) {
  const c = CHIP[tone];
  return (
    <View
      style={[
        l.chip,
        { backgroundColor: c.bg },
        c.dashed && { borderWidth: 1.5, borderStyle: 'dashed', borderColor: color.estimateLine, paddingVertical: 1.5 },
        c.outline && { borderWidth: 1, borderColor: color.borderStrong, paddingVertical: 2 },
        style,
      ]}
    >
      {icon === 'clock' && <ClockIcon color={c.fg} />}
      <Text style={[t.chip, { color: c.fg }]}>{children}</Text>
    </View>
  );
}

const KIND_CHIP: Record<ReadingKind, { tone: ChipTone; text: string }> = {
  measured: { tone: 'measured', text: '● Measured' },
  forecast: { tone: 'forecast', text: '○ Forecast' },
  estimate: { tone: 'estimate', text: 'Estimate' },
  computed: { tone: 'forecast', text: 'Calculated' },
};

/** The Measured / Forecast / Estimate chip for a reading. */
export function KindChip({ kind, text, style }: { kind: ReadingKind; text?: string; style?: StyleProp<ViewStyle> }) {
  const k = KIND_CHIP[kind];
  return (
    <Chip tone={k.tone} style={style}>
      {text ?? k.text}
    </Chip>
  );
}

/* ---------- Banners ---------- */

/** Pink "some data is out of date" banner (role=status). */
export function StatusBanner({ title, children, linkText, href }: { title: string; children: ReactNode; linkText?: string; href?: Href }) {
  return (
    <View accessibilityRole="summary" style={l.statusBanner}>
      <WarnIcon color={color.warnInk} />
      <View style={{ flex: 1, gap: 4 }}>
        <Body style={{ fontFamily: font.bodyBold, fontSize: 15, color: color.warnInk }}>{title}</Body>
        <Body style={{ fontSize: 14, lineHeight: 20, color: color.warnInk }}>{children}</Body>
        {linkText && href ? (
          <Link href={href} style={[t.body, { fontSize: 13, fontFamily: font.bodySemi, color: color.warnInk, textDecorationLine: 'underline', marginTop: 2 }]}>
            {linkText}
          </Link>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Official alert banner. `danger` (solid hibiscus) for warnings, as in the
 * "dangerous surf" mockup; `caution` (pink outline) for watches and
 * advisories, so a Small Craft Advisory doesn't look like a Tsunami Warning.
 */
export function AlertBanner({
  title,
  children,
  source,
  tone = 'danger',
}: {
  title: string;
  children: ReactNode;
  source?: ReactNode;
  tone?: 'danger' | 'caution';
}) {
  const fg = tone === 'danger' ? color.onAccent : color.warnInk;
  return (
    <View accessibilityRole="alert" style={[l.alertBanner, tone === 'caution' && l.alertCaution]}>
      <WarnIcon color={fg} />
      <View style={{ flex: 1, gap: 4 }}>
        <Body style={{ fontFamily: font.bodyBold, fontSize: 16, color: fg }}>{title}</Body>
        <Body style={{ fontSize: 14, lineHeight: 20, color: fg }}>{children}</Body>
        {source ? <Body style={{ fontSize: 12, lineHeight: 17, color: fg, opacity: tone === 'danger' ? 0.9 : 1 }}>{source}</Body> : null}
      </View>
    </View>
  );
}

/* ---------- Navigation ---------- */

/** Dive / Fish switch. `size="large"` on Home, `"compact"` in the spot header. */
export function ModeSwitch({ mode, onChange, size = 'large' }: { mode: Activity; onChange: (m: Activity) => void; size?: 'large' | 'compact' }) {
  const large = size === 'large';
  return (
    <View accessibilityRole="tablist" style={[l.switch, large ? l.switchLarge : l.switchCompact]}>
      {(['dive', 'fish'] as const).map((m) => {
        const on = m === mode;
        const fg = on ? color.onAccent : color.ink;
        return (
          <Pressable
            key={m}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(m)}
            style={[large ? l.switchBtnLarge : l.switchBtnCompact, on && { backgroundColor: color.accent }]}
          >
            {large && (m === 'dive' ? <DiveIcon color={fg} /> : <FishIcon color={fg} />)}
            <Text style={[t.switchText, { color: fg, fontSize: large ? 16 : 13 }]}>{m === 'dive' ? 'Dive' : 'Fish'}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** "‹ Back" at the top of detail screens. Opened from a link with nothing behind it, it goes to `href`. */
export function BackLink({ href = '/' as Href }: { href?: Href }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => (router.canGoBack() ? router.back() : router.replace(href))}
      style={{ height: 44, flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}
    >
      <BackIcon color={color.accent} />
      <Text style={[t.body, { fontFamily: font.bodySemi, color: color.accent, fontSize: 16 }]}>Back</Text>
    </Pressable>
  );
}

/** A full-width secondary button (e.g. "How we estimate clarity →"). */
export function SoftButton({ children, href, tone = 'estimate' }: { children: string; href: Href; tone?: 'estimate' | 'accent' }) {
  const bg = tone === 'estimate' ? color.estimateBg : color.accentTint;
  const fg = tone === 'estimate' ? color.estimateText : color.accentDark;
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" style={{ height: 44, borderRadius: radius.tile, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={[t.body, { fontFamily: font.bodySemi, color: fg }]}>{children}</Text>
      </Pressable>
    </Link>
  );
}

export const Disclaimer = ({ children }: { children: ReactNode }) => (
  <Src style={{ textAlign: 'center', paddingHorizontal: 4 }}>{children}</Src>
);

/* ---------- Styles ---------- */

export const t = StyleSheet.create({
  body: { fontFamily: font.body, fontSize: 15, color: color.ink },
  display: { fontFamily: font.display, color: color.ink },
  src: { fontFamily: font.body, fontSize: 12, lineHeight: 17, color: color.muted },
  label: { fontFamily: font.bodySemi, fontSize: 12, letterSpacing: 0.72, textTransform: 'uppercase', color: color.muted },
  big: { fontFamily: font.display, fontSize: 28, lineHeight: 31, color: color.ink },
  chip: { fontFamily: font.bodySemi, fontSize: 12 },
  switchText: { fontFamily: font.bodySemi },
});

export const l = StyleSheet.create({
  column: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', paddingHorizontal: space.gutter, paddingBottom: 32 },
  card: { backgroundColor: color.card, borderWidth: 1, borderColor: color.border, borderRadius: radius.card, padding: space.cardPad, gap: space.gap },
  tile: { backgroundColor: color.sunken, borderRadius: radius.tile, padding: 12, gap: 4 },
  rowCenter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.chip, alignSelf: 'flex-start' },
  statusBanner: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', backgroundColor: color.warnBg, borderWidth: 1.5, borderColor: color.warnBorder, borderRadius: radius.banner, padding: 14 },
  alertBanner: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', backgroundColor: color.danger, borderRadius: radius.banner, padding: 14 },
  alertCaution: { backgroundColor: color.warnBg, borderWidth: 1.5, borderColor: color.warnBorder },
  switch: { flexDirection: 'row', backgroundColor: color.track },
  switchLarge: { padding: 4, gap: 4, borderRadius: 14 },
  switchCompact: { padding: 3, gap: 2, borderRadius: 11 },
  switchBtnLarge: { flex: 1, height: 44, borderRadius: 11, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  switchBtnCompact: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 9 },
});
