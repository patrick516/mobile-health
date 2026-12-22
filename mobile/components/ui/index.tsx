import React from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  StatusBar,
  ViewStyle,
  StyleProp,
  ActivityIndicator,
  TouchableOpacity,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { COLORS, SIZES, SHADOWS } from "../../constants/theme";

/* ------------------------------------------------------------------ Screen */

interface ScreenProps {
  title?: string;
  subtitle?: string;
  /** Rendered on the right of the header (buttons, toggles) */
  headerRight?: React.ReactNode;
  /** Large "hero" header — used by Home */
  variant?: "default" | "plain";
  children: React.ReactNode;
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  /** Sticky footer (primary actions) */
  footer?: React.ReactNode;
}

/**
 * Standard screen chrome: status bar, optional titled header, scroll area,
 * optional sticky footer. Removes the per-screen StyleSheet duplication.
 */
export function Screen({
  title,
  subtitle,
  headerRight,
  variant = "default",
  children,
  scroll = true,
  contentStyle,
  footer,
}: ScreenProps) {
  const router = useRouter();
  const canBack = router.canGoBack();

  const header =
    variant === "plain" ? (
      title ? (
        <View style={s.plainHeader}>
          <View style={{ flex: 1 }}>
            <Text style={s.plainTitle}>{title}</Text>
            {subtitle ? <Text style={s.plainSub}>{subtitle}</Text> : null}
          </View>
          {headerRight}
        </View>
      ) : null
    ) : title ? (
      <View style={s.header}>
        {canBack ? (
          <TouchableOpacity
            onPress={() => router.back()}
            style={s.backBtn}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="chevron-back" size={22} color={COLORS.text} />
          </TouchableOpacity>
        ) : null}
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{title}</Text>
          {subtitle ? <Text style={s.subtitle}>{subtitle}</Text> : null}
        </View>
        {headerRight}
      </View>
    ) : null;

  const body = scroll ? (
    <ScrollView
      style={s.scroll}
      contentContainerStyle={[s.scrollContent, contentStyle]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[s.scroll, s.scrollContent, contentStyle]}>{children}</View>
  );

  return (
    <View style={s.root}>
      <StatusBar
        barStyle="dark-content"
        backgroundColor={COLORS.background}
      />
      {header}
      {body}
      {footer ? <View style={s.footer}>{footer}</View> : null}
    </View>
  );
}

/* -------------------------------------------------------------------- Card */

interface CardProps {
  children: React.ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  tone?: "default" | "accent" | "danger" | "warning" | "success";
  /** Removes inner padding (for lists that manage their own) */
  flush?: boolean;
}

const CARD_TONES = {
  default: { bg: COLORS.card, border: COLORS.border },
  accent: { bg: COLORS.primaryLight, border: "#BFDDD5" },
  danger: { bg: COLORS.dangerLight, border: "#F0CDCD" },
  warning: { bg: COLORS.warningLight, border: "#EEDDC4" },
  success: { bg: COLORS.successLight, border: "#C9E5D5" },
};

export function Card({ children, onPress, style, tone = "default", flush }: CardProps) {
  const t = CARD_TONES[tone];
  const inner = [
    s.card,
    { backgroundColor: t.bg, borderColor: t.border },
    flush && { padding: 0, overflow: "hidden" as const },
    style,
  ];
  if (onPress) {
    return (
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={onPress}
        style={inner}
      >
        {children}
      </TouchableOpacity>
    );
  }
  return <View style={inner}>{children}</View>;
}

/* ------------------------------------------------------------------ Button */

interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "md" | "lg";
  icon?: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  loading?: boolean;
  full?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  icon,
  disabled,
  loading,
  full = true,
  style,
}: ButtonProps) {
  const v = BUTTON_VARIANTS[variant];
  const isDisabled = disabled || loading;
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      disabled={isDisabled}
      style={[
        s.btn,
        size === "lg" && s.btnLg,
        { backgroundColor: v.bg, borderColor: v.border },
        full && { alignSelf: "stretch" },
        isDisabled && { opacity: 0.45 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} size="small" />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={size === "lg" ? 20 : 17} color={v.fg} /> : null}
          <Text style={[s.btnText, size === "lg" && s.btnTextLg, { color: v.fg }]}>
            {label}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
}

const BUTTON_VARIANTS = {
  primary: { bg: COLORS.primary, fg: COLORS.white, border: COLORS.primary },
  secondary: { bg: COLORS.white, fg: COLORS.text, border: COLORS.borderDark },
  ghost: { bg: "transparent", fg: COLORS.primary, border: "transparent" },
  danger: { bg: COLORS.danger, fg: COLORS.white, border: COLORS.danger },
};

/* ------------------------------------------------------------------- Badge */

type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

export function Badge({
  label,
  tone = "neutral",
  icon,
  style,
}: {
  label: string;
  tone?: BadgeTone;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
}) {
  const t = TONE_MAP[tone];
  return (
    <View style={[s.badge, { backgroundColor: t.bg, borderColor: t.border }, style]}>
      {icon ? <Ionicons name={icon} size={11} color={t.fg} /> : null}
      <Text style={[s.badgeText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

const TONE_MAP: Record<BadgeTone, { fg: string; bg: string; border: string }> = {
  neutral: { fg: COLORS.textSecondary, bg: COLORS.surface, border: COLORS.border },
  accent: { fg: COLORS.primary, bg: COLORS.primaryLight, border: "#BFDDD5" },
  success: { fg: COLORS.success, bg: COLORS.successLight, border: "#C9E5D5" },
  warning: { fg: COLORS.warning, bg: COLORS.warningLight, border: "#EEDDC4" },
  danger: { fg: COLORS.danger, bg: COLORS.dangerLight, border: "#F0CDCD" },
};

/* ------------------------------------------------------------ SectionHeader */

export function SectionHeader({
  title,
  action,
  onAction,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={s.sectionHeader}>
      <Text style={s.sectionTitle}>{title}</Text>
      {action ? (
        <TouchableOpacity onPress={onAction} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={s.sectionAction}>{action}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/* --------------------------------------------------------------- EmptyState */

export function EmptyState({
  icon = "checkmark-circle-outline",
  title,
  message,
  actionLabel,
  onAction,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={s.empty}>
      <Ionicons name={icon} size={40} color={COLORS.disabled} />
      <Text style={s.emptyTitle}>{title}</Text>
      {message ? <Text style={s.emptyMsg}>{message}</Text> : null}
      {actionLabel ? (
        <Button label={actionLabel} onPress={onAction} variant="secondary" full={false} />
      ) : null}
    </View>
  );
}

/* ------------------------------------------------------------------ styles */

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },

  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.sm,
    paddingHorizontal: SIZES.lg,
    paddingTop: 52,
    paddingBottom: SIZES.md,
    backgroundColor: COLORS.background,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.divider,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  title: { fontSize: SIZES.fontXl, fontWeight: "700", color: COLORS.text },
  subtitle: {
    fontSize: SIZES.fontSm,
    color: COLORS.textSecondary,
    marginTop: 2,
  },

  plainHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: SIZES.lg,
    paddingTop: 56,
    paddingBottom: SIZES.sm,
    gap: SIZES.md,
  },
  plainTitle: { fontSize: SIZES.fontXxl, fontWeight: "800", color: COLORS.text },
  plainSub: { fontSize: SIZES.fontSm, color: COLORS.textSecondary, marginTop: 3 },

  scroll: { flex: 1 },
  scrollContent: { paddingBottom: SIZES.xxxl },

  footer: {
    padding: SIZES.lg,
    paddingTop: SIZES.md,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },

  card: {
    backgroundColor: COLORS.card,
    borderRadius: SIZES.radiusLg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SIZES.lg,
    ...SHADOWS.sm,
  },

  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SIZES.sm,
    minHeight: 46,
    paddingHorizontal: SIZES.lg,
    borderRadius: SIZES.radiusMd,
    borderWidth: 1,
  },
  btnLg: { minHeight: 56, borderRadius: SIZES.radiusMd },
  btnText: { fontSize: SIZES.fontMd, fontWeight: "700" },
  btnTextLg: { fontSize: SIZES.fontLg },

  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: SIZES.sm,
    paddingVertical: 3,
    borderRadius: SIZES.radiusFull,
    borderWidth: 1,
    alignSelf: "flex-start",
  },
  badgeText: { fontSize: SIZES.fontXs, fontWeight: "700" },

  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SIZES.lg,
    paddingTop: SIZES.xl,
    paddingBottom: SIZES.sm,
  },
  sectionTitle: {
    fontSize: SIZES.fontSm,
    fontWeight: "800",
    color: COLORS.textMuted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  sectionAction: { fontSize: SIZES.fontSm, fontWeight: "700", color: COLORS.primary },

  empty: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: SIZES.xxxl,
    gap: SIZES.sm,
  },
  emptyTitle: {
    fontSize: SIZES.fontMd,
    fontWeight: "700",
    color: COLORS.textSecondary,
    marginTop: SIZES.xs,
  },
  emptyMsg: {
    fontSize: SIZES.fontSm,
    color: COLORS.textMuted,
    textAlign: "center",
    maxWidth: 280,
    lineHeight: 19,
  },
});
