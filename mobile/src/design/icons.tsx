import Svg, { Circle, Path } from 'react-native-svg';

/** Line icons from the mockups (24×24, 2px round strokes). */
type P = { size?: number; color: string; strokeWidth?: number };

const base = (size: number, color: string, sw: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: color,
  strokeWidth: sw,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
});

export const InfoIcon = ({ size = 20, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Circle cx={12} cy={12} r={9} />
    <Path d="M12 11v5M12 8h.01" />
  </Svg>
);

export const BackIcon = ({ size = 20, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M15 5l-7 7 7 7" />
  </Svg>
);

export const DiveIcon = ({ size = 18, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M3 15c2 0 2-1.5 4.5-1.5S10 15 12 15s2-1.5 4.5-1.5S19 15 21 15" />
    <Path d="M3 19c2 0 2-1.5 4.5-1.5S10 19 12 19s2-1.5 4.5-1.5S19 19 21 19" />
    <Circle cx={12} cy={7} r={3} />
  </Svg>
);

export const FishIcon = ({ size = 18, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M3 12c3-4 7-5 10-5 3 0 6 2 8 5-2 3-5 5-8 5-3 0-7-1-10-5z" />
    <Path d="M3 12l-1 4M3 12L2 8" />
    <Circle cx={16} cy={11} r={0.8} />
  </Svg>
);

export const WarnIcon = ({ size = 20, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M12 3l9.5 17h-19z" />
    <Path d="M12 10v4M12 17h.01" />
  </Svg>
);

export const ClockIcon = ({ size = 12, color, strokeWidth = 2.5 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Circle cx={12} cy={12} r={9} />
    <Path d="M12 7v5l3 2" />
  </Svg>
);

export const SearchIcon = ({ size = 18, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Circle cx={11} cy={11} r={7} />
    <Path d="M20 20l-4-4" />
  </Svg>
);

export const MoonIcon = ({ size = 28, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
  </Svg>
);

/** Arrow pointing where the swell or wind is going (rotated from "from" direction). */
export const DirArrow = ({ size = 14, color, deg }: { size?: number; color: string; deg: number }) => (
  <Svg {...base(size, color, 2.5)} style={{ transform: [{ rotate: `${deg + 180}deg` }] }}>
    <Path d="M12 4v16M6 10l6-6 6 6" />
  </Svg>
);

export const UserIcon = ({ size = 20, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Circle cx={12} cy={8} r={4} />
    <Path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" />
  </Svg>
);

export const HomeIcon = ({ size = 24, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />
  </Svg>
);

export const MapIcon = ({ size = 24, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M3.5 6.5l5.5-2.5 6 2.5 5.5-2.5v13.5l-5.5 2.5-6-2.5-5.5 2.5zM9 4v13.5M15 6.5v13.5" />
  </Svg>
);

export const PlusIcon = ({ size = 22, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M12 5v14M5 12h14" />
  </Svg>
);

export const MinusIcon = ({ size = 22, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M5 12h14" />
  </Svg>
);

export const CloseIcon = ({ size = 22, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);

export const StarIcon = ({ size = 24, color, strokeWidth = 2, filled = false }: P & { filled?: boolean }) => (
  <Svg {...base(size, color, strokeWidth)} fill={filled ? color : 'none'}>
    <Path d="M12 4l2.4 5 5.6.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.6-.8z" />
  </Svg>
);

export const MenuIcon = ({ size = 24, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M4 7h16M4 12h16M4 17h16" />
  </Svg>
);

export const ChevronDown = ({ size = 18, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M6 9l6 6 6-6" />
  </Svg>
);

export const ChevronRight = ({ size = 18, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M9 6l6 6-6 6" />
  </Svg>
);

export const CheckIcon = ({ size = 20, color, strokeWidth = 2 }: P) => (
  <Svg {...base(size, color, strokeWidth)}>
    <Path d="M5 12.5l4.5 4.5L19 7.5" />
  </Svg>
);
