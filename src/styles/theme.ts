/**
 * Kratos Theme System — Obsidian & Nostr Violet Edition
 *
 * High-contrast dark aesthetic built for outdoor glanceability, OLED efficiency,
 * and modern Spartan-Nostr craft:
 * - Deep Obsidian canvas (#07060B) + layered Basalt cards (#11101A / #191726)
 * - Crisp Alabaster primary typography (#F8F7FC) & Ash-Lavender secondary (#C4BEDA)
 * - Nostr Royal Violet (#8B5CF6 / #A855F7) primary energy & active rings
 * - Forged Bronze/Gold (#F59E0B) reserved for podiums, PRs & lightning zaps
 *
 * Legacy color token aliases (orangeBright, textOrange, etc.) are preserved
 * and mapped onto the Kratos palette so every component upgrades seamlessly.
 */

export const colors = {
  // Core layered obsidian surfaces
  background: '#07060B',
  cardBackground: '#11101A',
  card: '#11101A',
  surface: '#191726',
  surfaceElevated: '#221F33',
  border: '#242136',
  borderStrong: '#383354',

  // Kratos Nostr Violet primary energy scale
  violetBright: '#C084FC',
  violet: '#9333EA',
  violetCore: '#8B5CF6',
  violetDeep: '#6D28D9',
  violetMuted: 'rgba(139, 92, 246, 0.16)',
  violetSubtle: 'rgba(139, 92, 246, 0.08)',

  // Forged Bronze / Gold (medals, PRs, zaps)
  gold: '#F59E0B',
  goldSoft: 'rgba(245, 158, 11, 0.16)',

  // Legacy token aliases mapped to Kratos Violet palette for zero breakage
  orangeBright: '#A855F7',
  orangeDeep: '#8B5CF6',
  orangeBurnt: '#6D28D9',
  orangeDark: '#4C1D95',

  // Crisp readable alabaster / ash typography
  text: '#F8F7FC',
  textPrimary: '#F8F7FC',
  textBright: '#FFFFFF',
  textSecondary: '#C4BEDA',
  textMuted: '#8B84A6',
  textDark: '#5E5878',
  textTertiary: '#6F698A',
  textOrange: '#C084FC',
  textOrangeDeep: '#9333EA',

  // Accents
  accent: '#8B5CF6',
  accentBright: '#A855F7',
  accentText: '#FFFFFF',
  primary: '#8B5CF6',

  // Interactive buttons
  button: 'transparent',
  buttonBorder: '#8B5CF6',
  buttonHover: '#191726',
  buttonPrimary: '#8B5CF6',

  // Overlays & chrome
  modalOverlay: 'rgba(5, 4, 10, 0.92)',
  inputFocus: '#A855F7',
  prizeBackground: '#191726',
  navBackground: '#0D0C14',
  syncBackground: '#242136',
  switchTrackOff: '#2F2B44',

  // Semantic status indicators
  statusConnected: '#22C55E',
  statusDot: '#5E5878',
  gray: '#2B2740',
  error: '#EF4444',
  warning: '#F59E0B',
  success: '#22C55E',

  buttons: {
    primary: {
      background: '#8B5CF6',
      text: '#FFFFFF',
      border: '#A855F7',
    },
    secondary: {
      background: '#191726',
      text: '#F8F7FC',
      border: '#383354',
    },
  },
} as const;

export const typography = {
  statusBar: 16,
  teamName: 20,
  prizeNumber: 24,
  balanceNumber: 24,
  leaderboardTitle: 18,
  cardTitle: 16,
  leaderboardName: 15,
  aboutText: 14,
  eventName: 13,
  prizeCurrency: 12,
  rankText: 12,
  eventDetails: 11,
  aboutTitle: 11,
  addBtn: 10,
  challengePrize: 10,
  navLabel: 11,

  headingSecondary: 18,
  headingTertiary: 16,
  body: 14,

  weights: {
    regular: '400' as const,
    medium: '500' as const,
    semiBold: '600' as const,
    bold: '700' as const,
    extraBold: '800' as const,
  },

  size: {
    xs: 11,
    sm: 13,
    base: 15,
    md: 17,
    lg: 22,
    xl: 32,
    '2xl': 48,
    '3xl': 72,
  },
} as const;

export const spacing = {
  xs: 2,
  sm: 4,
  md: 6,
  lg: 8,
  xl: 12,
  xxl: 16,
  xxxl: 20,

  scale: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    '2xl': 32,
    '3xl': 48,
  },
} as const;

export const borderRadius = {
  small: 8,
  medium: 12,
  large: 16,
  xl: 20,
  circle: 24,
  round: 999,
} as const;

export const layout = {
  phoneWidth: 375,
  phoneHeight: 812,
  statusBarHeight: 44,
  bottomNavHeight: 64,
  headerHeight: 58,

  menuBtnSize: 36,
  rankSize: 28,
  avatarSize: 38,
  profileAvatarSize: 64,
  syncIconSize: 32,

  batteryWidth: 24,
  batteryHeight: 12,
} as const;

export const theme = {
  colors,
  typography,
  spacing,
  borderRadius,
  layout,
} as const;

export type Theme = typeof theme;
export type Colors = typeof colors;
export type Typography = typeof typography;
