/**
 * Design tokens, taken from the approved mockups (server/mockups/*.html).
 * Every color, font and radius in the app should come from here so the app
 * and the mockups stay in step.
 */

export const color = {
  // Surfaces
  page: '#F4F7F8',
  card: '#FFFFFF',
  sunken: '#F4F7F8', // tiles inside a card
  sourcesCard: '#EEF3F5',
  track: '#E2E9ED', // mode switch background

  // Lines
  border: '#DCE4E8',
  borderStrong: '#C9D4DA',
  divider: '#E6ECEF',
  dashed: '#9FB2BC',

  // Text
  ink: '#0E1E2A',
  inkSoft: '#33414A',
  muted: '#4A5B66',
  onAccent: '#FFFFFF',

  // Brand
  accent: '#0A6E7C',
  accentDark: '#075561',
  accentTint: '#E3F1F3',

  // Reading kinds
  measuredBg: '#E3F1F3',
  measuredText: '#075561',
  forecastBg: '#EBEEF7',
  forecastText: '#33406E',
  estimateBg: '#F6F2FB',
  estimateText: '#5A3F8C',
  estimateLine: '#6B4FA0',
  estimateBorder: '#CFC2E6',
  estimateTrack: '#DCD3EC',

  // Warnings
  warnBg: '#FFF1E6',
  warnText: '#9A3412',
  warnInk: '#7C2D12',
  warnBorder: '#E8A87C',
  warnBorderSoft: '#F3C9A8',
  danger: '#9A3412',

  // Tide chart
  tideLine: '#0A6E7C',
  tideFill: '#E3F1F3',
  tideLineFish: '#1F4E79',
  tideFillFish: '#DCE8F3',
  night: '#EEF1F6',
} as const;

/** Murky → Excellent, as in the clarity scale on the mockups. */
export const clarityColors = ['#8A6A3B', '#B9965E', '#4F9A93', '#8CC7DA', '#CFE9F3'] as const;

export const font = {
  body: 'Inter_400Regular',
  bodyMedium: 'Inter_500Medium',
  bodySemi: 'Inter_600SemiBold',
  bodyBold: 'Inter_700Bold',
  display: 'SpaceGrotesk_700Bold',
  displaySemi: 'SpaceGrotesk_600SemiBold',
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
