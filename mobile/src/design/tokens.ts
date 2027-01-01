/**
 * Design tokens: the "Lava and lagoon" palette. Lava for text and buttons,
 * foam and lagoon teals for water and data, hibiscus for "now" and warnings.
 * Every color, font and radius in the app should come from here.
 */

export const color = {
  // Surfaces
  page: '#E3F5F3',
  card: '#FFFFFF',
  sunken: '#EEF7F6', // tiles inside a card
  sourcesCard: '#F6FBFA',
  track: '#C6ECE8', // mode switch background

  // Lines
  border: '#C5D3D6',
  borderStrong: '#9FB4B8',
  divider: '#DCE6E8',
  dashed: '#7F979C',

  // Text
  ink: '#1A1E24',
  inkSoft: '#343B44',
  muted: '#4C5661',
  onAccent: '#FFFFFF',

  // Brand
  accent: '#2A2F36',
  accentDark: '#14171B',
  accentTint: '#C6ECE8',

  // Reading kinds
  measuredBg: '#C6ECE8',
  measuredText: '#0B4F55',
  forecastBg: '#E8ECEE',
  forecastText: '#2A2F36',
  estimateBg: '#EEF9F8',
  estimateText: '#0B5D64',
  estimateLine: '#1FA3AC',
  estimateBorder: '#5CC6C6',
  estimateTrack: '#C6ECE8',

  // Warnings
  warnBg: '#FCEAF1',
  warnText: '#A3134C',
  warnInk: '#7D0F3B',
  warnBorder: '#DE7FA6',
  warnBorderSoft: '#F0BDD2',
  danger: '#C2185B',

  // Tide chart
  tideLine: '#1FA3AC',
  tideFill: '#C6ECE8',
  tideLineFish: '#1FA3AC',
  tideFillFish: '#C6ECE8',
  night: '#E8ECEE',
  now: '#C2185B',
} as const;

/** Murky → Excellent: silt browns to lagoon teal. Always shown with the word. */
export const clarityColors = ['#75695A', '#B0A48F', '#98DDD9', '#5CC6C6', '#1FA3AC'] as const;

/** Our Good / Fair / Rough estimate. Always shown with the word or a key. */
export const ratingColor = {
  Good: { bg: '#5CC6C6', fg: '#1A1E24' },
  Fair: { bg: '#D9CDB8', fg: '#1A1E24' },
  Rough: { bg: '#75695A', fg: '#FFFFFF' },
} as const;

export const font = {
  body: 'IBMPlexSans_400Regular',
  bodyMedium: 'IBMPlexSans_500Medium',
  bodySemi: 'IBMPlexSans_600SemiBold',
  bodyBold: 'IBMPlexSans_700Bold',
  display: 'BaiJamjuree_700Bold',
  displaySemi: 'BaiJamjuree_600SemiBold',
} as const;

export const radius = {
  chip: 999,
  tile: 12,
  input: 12,
  banner: 14,
  card: 16,
} as const;

export const space = {
  gutter: 16,
  cardPad: 16,
  gap: 12,
  stack: 16,
} as const;

/** Content column width on wide screens, matching the 390 px mockups. */
export const MAX_WIDTH = 390;
