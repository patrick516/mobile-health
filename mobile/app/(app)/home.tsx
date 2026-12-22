import { useState, useCallback } from "react";
import { View, Text, StyleSheet, TouchableOpacity, Alert, StatusBar, ScrollView, Modal } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { COLORS, SIZES, SHADOWS } from "../../constants/theme";
import { Card, Badge, SectionHeader } from "../../components/ui";
import { useAppStore } from "../../src/store";
import { getPendingCount } from "../../src/db/sync-queue";
import { runSync } from "../../src/services/sync.service";

/* ------------------------------------------------------------------ tools */

type Tool = {
  label: string;
  labelNy: string;
  icon: keyof typeof Ionicons.glyphMap;
  route: string;
  hint?: string;
};

const PRIMARY_TOOLS: Tool[] = [
  { label: "Households", labelNy: "Nyumba", icon: "home", route: "/(app)/households/" },
  { label: "Referrals", labelNy: "Kutumiza", icon: "medical", route: "/(app)/referrals/" },
  { label: "Drug Stock", labelNy: "Mankhwala", icon: "flask", route: "/(app)/drugs/" },
  { label: "Notifications", labelNy: "Uthenga", icon: "notifications", route: "/(app)/notifications/" },
];

const PROGRAMS: Tool[] = [
  { label: "Immunisations", labelNy: "Ulembo", icon: "shield-checkmark", route: "/(app)/immunisations/" },
  { label: "ANC", labelNy: "ANC", icon: "heart", route: "/(app)/anc/" },
  { label: "PNC", labelNy: "PNC", icon: "woman", route: "/(app)/pnc/" },
  { label: "TB Follow-up", labelNy: "TB", icon: "medkit", route: "/(app)/tb/" },
  { label: "Family Planning", labelNy: "Banja", icon: "heart-circle", route: "/(app)/fp/" },
];

/* ------------------------------------------------------------------ task */

type Task = {
  id: string;
  kind: "referral" | "vaccine" | "stock" | "sync";
  title: string;
  detail: string;
  tone: "danger" | "warning" | "neutral";
  route: string;
};

const TONE_RANK: Record<Task["tone"], number> = { danger: 0, warning: 1, neutral: 2 };

export default function HomeScreen() {
  const user = useAppStore((s) => s.user);
  const language = useAppStore((s) => s.language);
  const toggleLanguage = useAppStore((s) => s.toggleLanguage);
  const pendingCount = useAppStore((s) => s.pendingCount);
  const isSyncing = useAppStore((s) => s.isSyncing);
  const lastSyncAt = useAppStore((s) => s.lastSyncAt);
  const setPendingCount = useAppStore((s) => s.setPendingCount);
  const setIsSyncing = useAppStore((s) => s.setIsSyncing);
  const setLastSyncAt = useAppStore((s) => s.setLastSyncAt);
  const clearAuth = useAppStore((s) => s.clearAuth);
  const t = (en: string, ny: string) => (language === "en" ? en : ny);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [todayCount, setTodayCount] = useState(0);
  const [unread, setUnread] = useState(0);
  const [showAllTools, setShowAllTools] = useState(false);
  const [showAllTasks, setShowAllTasks] = useState(false);

  const refresh = useCallback(async () => {
    const tt = (en: string, ny: string) => (language === "en" ? en : ny);
    const db = await import("../../src/db/schema").then((m) => m.getDb());
    const out: Task[] = [];
    const now = new Date().toISOString();

    try {
      // 1. Referrals still open past their due date
      const overdue = await db.getAllAsync<{
        id: string;
        reason: string;
        urgency: string;
        due_by: string | null;
        member_name: string;
      }>(
        `SELECT r.id, r.reason, r.urgency, r.due_by, m.full_name AS member_name
         FROM referrals r
         LEFT JOIN members m ON m.id = r.member_id
         WHERE r.status IN ('PENDING','OVERDUE')
         ORDER BY (r.due_by IS NULL), r.due_by ASC
         LIMIT 10`,
      );
      overdue.forEach((r) => {
        const late = r.due_by && r.due_by < now;
        const who = r.member_name?.trim() || tt("Unidentified patient", "Munthu wosadziwika");
        out.push({
          id: `ref-${r.id}`,
          kind: "referral",
          title: tt(`${who} — referral ${late ? "overdue" : "pending"}`, `${who} — kutumiza ${late ? "kakwera" : "kudikira"}`),
          detail: `${r.reason.replace(/_/g, " ")} · ${r.urgency}`,
          tone: late || r.urgency === "EMERGENCY" ? "danger" : "warning",
          route: "/(app)/referrals/",
        });
      });
    } catch {}

    try {
      // 2. Vaccines due or overdue
      const vaccines = await db.getAllAsync<{
        id: string;
        vaccine_code: string;
        due_date: string;
        status: string;
        member_name: string;
      }>(
        `SELECT s.id, s.vaccine_code, s.due_date, s.status, m.full_name AS member_name
         FROM immunisation_schedules s
         LEFT JOIN members m ON m.id = s.member_id
         WHERE s.status IN ('DUE','OVERDUE')
         ORDER BY s.due_date ASC
         LIMIT 10`,
      );
      vaccines.forEach((v) => {
        const late = v.status === "OVERDUE" || v.due_date < now;
        const who = v.member_name?.trim();
        out.push({
          id: `vac-${v.id}`,
          kind: "vaccine",
          title: who
            ? tt(`${who} — ${v.vaccine_code} due`, `${who} — ${v.vaccine_code} ndikuyenera`)
            : tt(`${v.vaccine_code} due`, `${v.vaccine_code} ndikuyenera`),
          detail: `${tt("Due", "Yikuyenera")} ${v.due_date.slice(0, 10)}${late ? ` · ${tt("OVERDUE", "KAKWERA")}` : ""}`,
          tone: late ? "danger" : "neutral",
          route: "/(app)/immunisations/",
        });
      });
    } catch {}

    try {
      // 3. Low drug stock
      const low = await db.getAllAsync<{ id: string; name_english: string; quantity_current: number; quantity_minimum: number }>(
        `SELECT id, name_english, quantity_current, quantity_minimum
         FROM drug_stock
         WHERE quantity_current <= quantity_minimum
         ORDER BY quantity_current ASC
         LIMIT 5`,
      );
      low.forEach((d) => {
        out.push({
          id: `stock-${d.id}`,
          kind: "stock",
          title: tt(`${d.name_english} low`, `${d.name_english} watsika`),
          detail: `${d.quantity_current} left · ${tt("minimum", "kosacheke")} ${d.quantity_minimum}`,
          tone: d.quantity_current === 0 ? "danger" : "warning",
          route: "/(app)/drugs/",
        });
      });
    } catch {}

    // 4. Anything waiting to sync
    const pc = await getPendingCount();
    setPendingCount(pc);
    if (pc > 0) {
      out.push({
        id: "sync",
        kind: "sync",
        title: tt(`${pc} record${pc > 1 ? "s" : ""} not yet synced`, `Marekodi ${pc} sanatumizidwe`),
        detail: tt("Tap to send when you have signal", "Dikanani kutumiza ngati muli ndi chizindikiro"),
        tone: "neutral",
        route: "/(app)/sync/",
      });
    }

    out.sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone]);
    setTasks(out);

    // Today's activity
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    try {
      const v = await db.getFirstAsync<{ c: number }>(
        "SELECT COUNT(*) as c FROM visits WHERE visited_at >= ?",
        [todayStart.toISOString()],
      );
      setTodayCount(v?.c ?? 0);
      const fb = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM supervisor_feedback WHERE is_read = 0`,
      );
      const nt = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM notifications WHERE is_read = 0`,
      );
      setUnread((fb?.count ?? 0) + (nt?.count ?? 0));
    } catch {}
  }, [language, setPendingCount]);

  useFocusEffect(
    useCallback(() => {
      refresh();
      handleSync();
    }, [refresh]),
  );

  const handleSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    await runSync();
    setIsSyncing(false);
    setLastSyncAt(new Date());
    await refresh();
  };

  const handleLogout = () => {
    Alert.alert("Logout", t("Are you sure you want to log out?", "Ukutsimikiza kuti mufuna kusiya?"), [
      { text: t("Cancel", "Kuletsa"), style: "cancel" },
      {
        text: t("Logout", "Siya"),
        style: "destructive",
        onPress: async () => {
          await AsyncStorage.removeItem("auth_token");
          await AsyncStorage.removeItem("auth_user");
          clearAuth();
          router.replace("/(auth)/login");
        },
      },
    ]);
  };

  const greeting = () => {
    const h = new Date().getHours();
    if (h < 12) return t("Good morning", "Mwadzuka bwanji");
    if (h < 17) return t("Good afternoon", "Muli bwanji");
    return t("Good evening", "Madzulo abwino");
  };

  const displayName = user?.firstName
    ? `${user.firstName} ${user.lastName || ""}`.trim()
    : (user as any)?.fullName || t("Health Worker", "Mankhwala wathanzi");

  const urgent = tasks.filter((x) => x.tone === "danger").length;

  return (
    <View style={s.root}>
      <StatusBar barStyle="dark-content" backgroundColor={COLORS.background} />

      {/* header */}
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={s.greeting}>{greeting()},</Text>
          <Text style={s.userName}>{displayName}</Text>
          <Text style={s.role}>{user?.role?.replace("_", " ")}</Text>
        </View>
        <View style={s.headerActions}>
          <TouchableOpacity style={s.iconBtn} onPress={toggleLanguage}>
            <Text style={s.iconBtnText}>{language === "en" ? "NY" : "EN"}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={handleLogout} style={s.iconBtn}>
            <Ionicons name="log-out-outline" size={18} color={COLORS.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: SIZES.sm, paddingBottom: SIZES.xxxl }}
        showsVerticalScrollIndicator={false}
      >
        {/* ── PRIMARY ACTION ── */}
        <View style={{ paddingHorizontal: SIZES.lg }}>
          <TouchableOpacity
            activeOpacity={0.9}
            style={s.hero}
            onPress={() => router.push("/(app)/triage/" as any)}
          >
            <View style={s.heroIcon}>
              <Ionicons name="pulse" size={26} color={COLORS.white} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.heroTitle}>{t("Start sick-child triage", "Tsegulani kuyesa mwana")}</Text>
              <Text style={s.heroSub}>
                {t(
                  "IMCI check → classify → treat → refer",
                  "IMNCI → yesetsani → pezani → tumizani",
                )}
              </Text>
            </View>
            <Ionicons name="arrow-forward" size={20} color={COLORS.white} />
          </TouchableOpacity>
        </View>

        {/* ── TODAY ── */}
        <SectionHeader
          title={
            urgent > 0
              ? t(`${tasks.length} things need you today`, `${tasks.length} zimafunika lero`)
              : t("Today's queue", "Mulingo wa lero")
          }
        />

        <View style={{ paddingHorizontal: SIZES.lg, gap: SIZES.sm }}>
          {tasks.length === 0 ? (
            <Card tone="success">
              <View style={s.allClear}>
                <Ionicons name="checkmark-circle" size={22} color={COLORS.success} />
                <Text style={s.allClearText}>
                  {t("All clear — nothing needs you right now.", "Zonse bwino — palibe chilichonse chikudikira.")}
                </Text>
              </View>
            </Card>
          ) : (
            <>
              <TaskRow task={tasks[0]} onPress={() => router.push(tasks[0].route as any)} />
              {tasks.length > 1 && (
                <TouchableOpacity
                  style={s.viewMoreRow}
                  activeOpacity={0.75}
                  onPress={() => setShowAllTasks(true)}
                >
                  <View style={s.viewMoreIcon}>
                    <Ionicons name="list-outline" size={15} color={COLORS.primary} />
                  </View>
                  <Text style={s.viewMoreText}>
                    {t(`${tasks.length - 1} more…`, `${tasks.length - 1} zina…`)}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.primary} />
                </TouchableOpacity>
              )}
            </>
          )}
        </View>

        {/* ── STATS ── */}
        <View style={s.statsRow}>
          <View style={s.statCard}>
            <Text style={s.statNum}>{todayCount}</Text>
            <Text style={s.statLabel}>{t("Seen today", "Akaonana lero")}</Text>
          </View>
          <View style={s.statCard}>
            <Text style={s.statNum}>{tasks.filter((x) => x.kind === "referral").length}</Text>
            <Text style={s.statLabel}>{t("Open referrals", "Kutumiza kumene")}</Text>
          </View>
          <View style={s.statCard}>
            <Text style={s.statNum}>{pendingCount}</Text>
            <Text style={s.statLabel}>{t("Unsynced", "Zosatuma")}</Text>
          </View>
        </View>

        {/* ── SYNC STRIP ── */}
        <TouchableOpacity style={s.syncStrip} onPress={handleSync}>
          <Ionicons
            name={isSyncing ? "sync" : pendingCount > 0 ? "cloud-upload-outline" : "checkmark-circle-outline"}
            size={17}
            color={pendingCount > 0 ? COLORS.warning : COLORS.success}
          />
          <Text style={s.syncText}>
            {isSyncing
              ? t("Syncing…", "Kutumiza…")
              : pendingCount > 0
                ? t(`${pendingCount} pending — tap to sync`, `${pendingCount} zikudikira — dikanani`)
                : t(
                    `All synced${lastSyncAt ? " · " + lastSyncAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}`,
                    `Zonse zatuma${lastSyncAt ? " · " + lastSyncAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : ""}`,
                  )}
          </Text>
          {unread > 0 && <Badge label={String(unread)} tone="danger" />}
        </TouchableOpacity>

        {/* ── TOOLS ── */}
        <SectionHeader title={t("Tools", "Zida")} />
        <View style={s.grid}>
          {PRIMARY_TOOLS.map((tool) => (
            <ToolTile key={tool.route} tool={tool} language={language} unread={tool.label === "Notifications" ? unread : 0} />
          ))}
        </View>

        <TouchableOpacity style={s.showMore} onPress={() => setShowAllTools((v) => !v)}>
          <Text style={s.showMoreText}>
            {showAllTools
              ? t("Hide programmes", "Bisani mapulogalamu")
              : t("Programmes & more", "Mapulogalamu ndi zina")}
          </Text>
          <Ionicons
            name={showAllTools ? "chevron-up" : "chevron-down"}
            size={15}
            color={COLORS.primary}
          />
        </TouchableOpacity>

        {showAllTools && (
          <View style={s.grid}>
            {PROGRAMS.map((tool) => (
              <ToolTile key={tool.route} tool={tool} language={language} unread={0} />
            ))}
          </View>
        )}

        <View style={{ height: SIZES.xxxl }} />
      </ScrollView>

      {/* ── ALL TASKS DIALOG ── */}
      <Modal
        visible={showAllTasks}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAllTasks(false)}
      >
        <View style={s.modalBackdrop}>
          <View style={s.modalCard}>
            <View style={s.modalHeader}>
              <Text style={s.modalTitle}>{t("Needs you today", "Zikudikira lero")}</Text>
              <TouchableOpacity
                style={s.modalClose}
                hitSlop={8}
                onPress={() => setShowAllTasks(false)}
              >
                <Ionicons name="close" size={22} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={s.modalList}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: SIZES.sm, paddingBottom: SIZES.sm }}
            >
              {tasks.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  onPress={() => {
                    setShowAllTasks(false);
                    router.push(task.route as any);
                  }}
                />
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function TaskRow({ task, onPress }: { task: Task; onPress: () => void }) {
  return (
    <TouchableOpacity activeOpacity={0.75} onPress={onPress}>
      <View style={[s.taskRow, task.tone === "danger" && s.taskRowDanger]}>
        <View
          style={[
            s.taskDot,
            {
              backgroundColor:
                task.tone === "danger"
                  ? COLORS.danger
                  : task.tone === "warning"
                    ? COLORS.warning
                    : COLORS.borderDark,
            },
          ]}
        />
        <View style={{ flex: 1 }}>
          <Text style={s.taskTitle} numberOfLines={1}>
            {task.title}
          </Text>
          <Text style={s.taskDetail} numberOfLines={1}>
            {task.detail}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
      </View>
    </TouchableOpacity>
  );
}

function ToolTile({
  tool,
  language,
  unread,
}: {
  tool: Tool;
  language: string;
  unread: number;
}) {
  return (
    <TouchableOpacity
      style={s.tool}
      activeOpacity={0.75}
      onPress={() => router.push(tool.route as any)}
    >
      <View style={s.toolIcon}>
        <Ionicons name={tool.icon} size={20} color={COLORS.textSecondary} />
        {unread > 0 && (
          <View style={s.toolBadge}>
            <Text style={s.toolBadgeText}>{unread > 9 ? "9+" : unread}</Text>
          </View>
        )}
      </View>
      <Text style={s.toolLabel} numberOfLines={1}>
        {language === "en" ? tool.label : tool.labelNy}
      </Text>
    </TouchableOpacity>
  );
}

/* ------------------------------------------------------------------ styles */

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },

  header: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingHorizontal: SIZES.lg,
    paddingTop: 56,
    paddingBottom: SIZES.md,
  },
  greeting: { fontSize: SIZES.fontSm, color: COLORS.textSecondary },
  userName: { fontSize: SIZES.fontXl, fontWeight: "800", color: COLORS.text, marginTop: 2 },
  role: {
    fontSize: SIZES.fontXs,
    color: COLORS.textMuted,
    marginTop: 2,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  headerActions: { flexDirection: "row", gap: SIZES.sm, paddingTop: 4 },
  iconBtn: {
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radiusMd,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  iconBtnText: { fontSize: SIZES.fontXs, fontWeight: "800", color: COLORS.textSecondary },

  hero: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.md,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radiusLg,
    padding: SIZES.lg,
    ...SHADOWS.md,
  },
  heroIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroTitle: { fontSize: SIZES.fontLg, fontWeight: "800", color: COLORS.white },
  heroSub: {
    fontSize: SIZES.fontXs,
    color: "rgba(255,255,255,0.85)",
    marginTop: 3,
  },

  allClear: { flexDirection: "row", alignItems: "center", gap: SIZES.sm },
  allClearText: { flex: 1, fontSize: SIZES.fontSm, color: COLORS.text, fontWeight: "600" },

  taskRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.md,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radiusMd,
    padding: SIZES.md,
  },
  taskRowDanger: { borderColor: "#F0CDCD", backgroundColor: COLORS.dangerLight },
  taskDot: { width: 8, height: 8, borderRadius: 4 },
  taskTitle: { fontSize: SIZES.fontSm, fontWeight: "700", color: COLORS.text },
  taskDetail: { fontSize: SIZES.fontXs, color: COLORS.textSecondary, marginTop: 2 },

  viewMoreRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.sm,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: COLORS.border,
    borderRadius: SIZES.radiusMd,
    padding: SIZES.md,
  },
  viewMoreIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  viewMoreText: { flex: 1, fontSize: SIZES.fontSm, fontWeight: "700", color: COLORS.primary },

  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: SIZES.lg,
  },
  modalCard: {
    backgroundColor: COLORS.white,
    borderRadius: SIZES.radiusLg,
    padding: SIZES.lg,
    maxHeight: "80%",
    width: "100%",
    overflow: "hidden",
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: SIZES.md,
  },
  modalTitle: { fontSize: SIZES.fontLg, fontWeight: "800", color: COLORS.text },
  modalClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modalList: { flexGrow: 0, flexShrink: 1 },

  statsRow: {
    flexDirection: "row",
    gap: SIZES.sm,
    paddingHorizontal: SIZES.lg,
    paddingTop: SIZES.lg,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radiusMd,
    paddingVertical: SIZES.md,
    alignItems: "center",
  },
  statNum: { fontSize: SIZES.fontXxl, fontWeight: "800", color: COLORS.text },
  statLabel: { fontSize: SIZES.fontXs, color: COLORS.textMuted, marginTop: 2 },

  syncStrip: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.sm,
    marginHorizontal: SIZES.lg,
    marginTop: SIZES.md,
    padding: SIZES.md,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radiusMd,
  },
  syncText: { flex: 1, fontSize: SIZES.fontSm, color: COLORS.textSecondary },

  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: SIZES.lg,
    gap: SIZES.sm,
  },
  tool: {
    width: "23%",
    minWidth: 76,
    flexGrow: 1,
    alignItems: "center",
    gap: 6,
    paddingVertical: SIZES.md,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radiusMd,
  },
  toolIcon: { position: "relative" },
  toolBadge: {
    position: "absolute",
    top: -6,
    right: -10,
    backgroundColor: COLORS.danger,
    borderRadius: 999,
    minWidth: 16,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  toolBadgeText: { color: COLORS.white, fontSize: 9, fontWeight: "bold" },
  toolLabel: { fontSize: 11, fontWeight: "600", color: COLORS.text, textAlign: "center" },

  showMore: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: SIZES.md,
    marginTop: SIZES.sm,
  },
  showMoreText: { fontSize: SIZES.fontSm, fontWeight: "700", color: COLORS.primary },
});
