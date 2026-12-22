/**
 * MobileHealth Malawi — design tokens
 *
 * Rules:
 *  - ONE accent colour: teal `primary`. It marks the single primary action per screen.
 *  - Everything else is greyscale.
 *  - Colour is ONLY allowed for genuine clinical status: danger / warning / success.
 *    (emergency, danger signs, MUAC bands, referral urgency)
 */

export const COLORS = {
  // The one and only accent
  primary: "#0A6B52",
  primaryLight: "#E6F2EF",
  primaryDark: "#064D3B",
  primaryMuted: "#F0F7F5",

  // Neutral alias kept for existing call sites — greyscale, not a second brand colour
  secondary: "#2A2A2A",
  secondaryLight: "#EDEDEB",

  // Clinical status — the ONLY sanctioned uses of colour
  success: "#157A4A",
  successLight: "#E7F4EC",
  warning: "#B45309",
  warningLight: "#FBF0E1",
  danger: "#C62828",
  dangerLight: "#FBEAEA",
  info: "#0A6B52",
  infoLight: "#E6F2EF",
  amber: "#B45309",

  // MUAC bands (WHO) — clinical, keep exact
  muacGreen: "#157A4A",
  muacYellow: "#B45309",
  muacRed: "#C62828",

  // Neutrals
  white: "#FFFFFF",
  background: "#F6F6F4",
  surface: "#FAFAF9",
  card: "#FFFFFF",
  border: "#E6E5E1",
  borderDark: "#CFCEC8",
  divider: "#EFEFEC",
  text: "#161616",
  textSecondary: "#5C5C5C",
  textMuted: "#8C8C8C",
  placeholder: "#A3A3A3",
  disabled: "#C7C7C7",
  scrim: "rgba(0,0,0,0.35)",
};

export const FONTS = {
  regular: "System",
  medium: "System",
  bold: "System",
};

export const SIZES = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,

  // Border radius
  radiusSm: 6,
  radiusMd: 10,
  radiusLg: 16,
  radiusXl: 24,
  radiusFull: 999,

  // Font sizes
  fontXs: 11,
  fontSm: 13,
  fontMd: 15,
  fontLg: 17,
  fontXl: 20,
  fontXxl: 24,
  fontXxxl: 30,
};

export const SHADOWS = {
  sm: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
    elevation: 2,
  },
  md: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 4,
  },
  lg: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 8,
  },
};

/** Semantic status → colours. Use this instead of picking hexes ad-hoc. */
export type StatusTone = "neutral" | "accent" | "success" | "warning" | "danger";

export const TONE: Record<
  StatusTone,
  { fg: string; bg: string; border: string }
> = {
  neutral: { fg: COLORS.textSecondary, bg: COLORS.surface, border: COLORS.border },
  accent: { fg: COLORS.primary, bg: COLORS.primaryLight, border: "#BFDDD5" },
  success: { fg: COLORS.success, bg: COLORS.successLight, border: "#C9E5D5" },
  warning: { fg: COLORS.warning, bg: COLORS.warningLight, border: "#EEDDC4" },
  danger: { fg: COLORS.danger, bg: COLORS.dangerLight, border: "#F0CDCD" },
};
