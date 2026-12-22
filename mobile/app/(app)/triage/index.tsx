import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";
import { COLORS, SIZES, TONE } from "../../../constants/theme";
import { Screen, Card, Button, Badge, SectionHeader, EmptyState } from "../../../components/ui";
import { useAppStore } from "../../../src/store";
import { getDb } from "../../../src/db/schema";
import { enqueue } from "../../../src/db/sync-queue";
import { SYMPTOMS, DANGER_SIGNS } from "../../../constants/diseases";
import {
  runTriage,
  fastBreathingThreshold,
  MUAC_SEVERE,
  MUAC_MODERATE,
  type TriageInput,
  type TriageResult,
} from "../../../src/triage/iccm";
import { showSuccess, showError } from "../../../src/utils/toast";
import { captureCoordinates } from "../../../src/utils/gps";
import { speak, stopVoice, type SpeakLang } from "../../../src/voice/speech";
import VoiceButton from "../../../components/VoiceButton";
import api from "../../../src/services/api";

/* ------------------------------------------------------------------ types */

interface Member {
  id: string;
  local_id: string;
  full_name: string;
  sex: string;
  date_of_birth: string | null;
  estimated_age: number | null;
  household_id: string;
}

type Step = 0 | 1 | 2 | 3;

/** POST /api/ai/explain — both languages always present so we can flip
 *  between English and Chichewa without a second round trip. */
type ExplainData = {
  code: string;
  lang: "en" | "ny";
  title: { en: string; ny: string };
  summary: { en: string; ny: string };
  why: { en: string; ny: string };
  action: { en: string; ny: string };
  warning: { en: string; ny: string };
  source: "protocol" | "llm";
  explanation: string | null;
  disclaimer: { en: string; ny: string };
  sources: string[];
};

export default function TriageScreen() {
  const language = useAppStore((s) => s.language);
  const voiceEnabled = useAppStore((s) => s.voiceEnabled);
  const setVoiceEnabled = useAppStore((s) => s.setVoiceEnabled);
  const selectedHouseholdId = useAppStore((s) => s.selectedHouseholdId);
  const t = (en: string, ny: string) => (language === "en" ? en : ny);

  /* ------------------------------------------------------------- patient */
  const [query, setQuery] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [patient, setPatient] = useState<Member | null>(null);

  /* ------------------------------------------------------------- findings */
  const [dangerSigns, setDangerSigns] = useState<string[]>([]);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [temperature, setTemperature] = useState("");
  const [respRate, setRespRate] = useState("");
  const [muac, setMuac] = useState("");
  const [weight, setWeight] = useState("");
  const [oedema, setOedema] = useState(false);
  const [pale, setPale] = useState(false);
  const [diarrhoeaDays, setDiarrhoeaDays] = useState("");
  const [bloodInStool, setBloodInStool] = useState(false);
  const [dehydration, setDehydration] = useState<"NONE" | "SOME" | "SEVERE">("NONE");
  const [malariaTest, setMalariaTest] = useState<"POSITIVE" | "NEGATIVE" | "NOT_DONE">("NOT_DONE");

  const [step, setStep] = useState<Step>(0);
  const [saving, setSaving] = useState(false);
  const [showWhy, setShowWhy] = useState(false);
  const [whyData, setWhyData] = useState<ExplainData | null>(null);
  const whyInFlight = useRef(false);

  /* ------------------------------------------------------- member loading */

  const loadMembers = useCallback(async () => {
    const db = await getDb();
    const q = query.trim();
    let rows: Member[];
    if (selectedHouseholdId) {
      const hh = await db.getFirstAsync<{ id: string }>(
        "SELECT id FROM households WHERE id = ? OR local_id = ?",
        [selectedHouseholdId, selectedHouseholdId],
      );
      rows = await db.getAllAsync<Member>(
        `SELECT id, local_id, full_name, sex, date_of_birth, estimated_age, household_id
         FROM members WHERE (household_id = ? OR household_id = ?) AND status = 'ACTIVE'
         ORDER BY full_name ASC LIMIT 60`,
        hh ? [hh.id, selectedHouseholdId] : [selectedHouseholdId],
      );
    } else {
      rows = await db.getAllAsync<Member>(
        `SELECT id, local_id, full_name, sex, date_of_birth, estimated_age, household_id
         FROM members WHERE status = 'ACTIVE' ORDER BY full_name ASC LIMIT 60`,
      );
    }
    if (q) {
      rows = rows.filter((m) => m.full_name.toLowerCase().includes(q.toLowerCase()));
    }
    setMembers(rows);
  }, [query, selectedHouseholdId]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  useFocusEffect(
    useCallback(() => {
      loadMembers();
    }, [loadMembers]),
  );

  /* ----------------------------------------------------------- age helpers */

  const ageMonths = useMemo(() => {
    if (!patient) return null;
    if (patient.date_of_birth) {
      const d = new Date(patient.date_of_birth).getTime();
      if (!isNaN(d)) return Math.floor((Date.now() - d) / (1000 * 60 * 60 * 24 * 30.44));
    }
    if (patient.estimated_age) return patient.estimated_age * 12;
    return null;
  }, [patient]);

  const ageLabel = useMemo(() => {
    if (ageMonths == null) return t("Age unknown", "Makolo sizidziwika");
    if (ageMonths < 1) return `${ageMonths} ${t("months", "miyezi")}`;
    if (ageMonths < 60) return `${Math.floor(ageMonths / 12)}y ${ageMonths % 12}m`;
    return `${Math.floor(ageMonths / 12)} ${t("years", "zaka")}`;
  }, [ageMonths, t]);

  const underFive = ageMonths != null && ageMonths < 60;

  /* ------------------------------------------------------------- toggles */

  const toggle = (list: string[], set: (v: string[]) => void, code: string) =>
    set(list.includes(code) ? list.filter((c) => c !== code) : [...list, code]);

  /* --------------------------------------------------------- the algorithm */

  const buildInput = (): TriageInput | null => {
    if (!patient || ageMonths == null) return null;
    return {
      ageMonths,
      weightKg: weight ? parseFloat(weight) : null,
      temperatureC: temperature ? parseFloat(temperature) : null,
      respiratoryRate: respRate ? parseInt(respRate, 10) : null,
      muacMm: muac ? parseInt(muac, 10) : null,
      oedema,
      symptoms,
      dangerSigns,
      diarrhoeaDays: diarrhoeaDays ? parseInt(diarrhoeaDays, 10) : null,
      bloodInStool,
      dehydration: bloodInStool ? null : dehydration,
      paleConjunctiva: pale,
      malariaTest,
      testAvailable: true,
    };
  };

  const result: TriageResult | null = useMemo(() => {
    const input = buildInput();
    if (!input) return null;
    try {
      return runTriage(input);
    } catch {
      return null;
    }
  }, [
    patient, ageMonths, weight, temperature, respRate, muac, oedema,
    symptoms, dangerSigns, diarrhoeaDays, bloodInStool, dehydration, pale, malariaTest,
  ]);

  /* ------------------------------------------------------------ validation */

  const canAdvance = (): boolean => {
    if (step === 0) return !!patient && ageMonths != null;
    if (step === 1) return true; // danger signs are optional — "none" is a valid answer
    if (step === 2) {
      // Must have enough signal for the algorithm to say something useful
      return (
        symptoms.length > 0 ||
        dangerSigns.length > 0 ||
        !!muac ||
        !!temperature ||
        !!respRate
      );
    }
    return true;
  };

  /* ----------------------------------------------------------------- voice */

  // What the CHW should hear on each step. Written for the ear: short,
  // imperative, and in the language the app is set to.
  const stepPrompt = useMemo(() => {
    const lines: { en: string; ny: string }[] = [
      {
        en: "Step 1 of 4. Search for the child you are assessing, then tap their name.",
        ny: "Gawo 1 kwa 4. Londa mwana mukumuweruza, kenako dinani dzina lake.",
      },
      {
        en: "Step 2 of 4. Ask the caregiver whether any of these danger signs are present right now. If you see even one, stop and classify immediately.",
        ny: "Gawo 2 kwa 4. Funsa kusamalira mwana ngati zizindikiro zilizonse zili tsopano. Ngati mukuona chimodzi chimenechi, yekhani nthawi yomweyo.",
      },
      {
        en: "Step 3 of 4. Take the measurements: count breathing for one full minute, then temperature, MUAC and weight. Finally tick every symptom you see.",
        ny: "Gawo 3 kwa 4. Tengani kuyerekeza: werengani kupuma kwa mphindi imodzi, kenako kutentha, MUAC ndi kulemera. Pomwepezako yikani zizindikiro zonse mukuona.",
      },
    ];

    if (step < 3) return lines[step];

    if (!result) return { en: "Assessment complete.", ny: "Kuyesa kwamalizidwa." };

    const out: { en: string; ny: string } = {
      en: `Classification: ${result.labelEn}. ${result.reasonEn}`,
      ny: `Chiwirikizo: ${result.labelNy}. ${result.reasonNy}`,
    };
    if (result.refer) {
      const urgency =
        result.referUrgency === "EMERGENCY"
          ? { en: "Refer now. Do not delay.", ny: "Tumiza tsopano. Musachedwe." }
          : { en: "Referral is advised.", ny: "Tumizidwa kwafunika." };
      out.en = `${out.en} ${urgency.en}`;
      out.ny = `${out.ny} ${urgency.ny}`;
    }
    return out;
  }, [step, result]);

  const promptText = language === "en" ? stepPrompt.en : stepPrompt.ny;

  // Announce each step as the CHW reaches it — this is the whole point of
  // voice-first: the protocol is read aloud while they tap the answers.
  useEffect(() => {
    if (!voiceEnabled) {
      stopVoice();
      return;
    }
    speak(promptText, language as SpeakLang, { rate: 0.9 });
    return () => stopVoice();
  }, [promptText, voiceEnabled, language]);

  useEffect(() => () => stopVoice(), []);

  /* ------------------------------------------------------- why explain */

  // The local `result.explainEn/explainNy` renders immediately — that is the
  // offline floor. The server explanation (protocol text, or LLM elaboration
  // when the operator has configured a model) upgrades the panel when it
  // arrives; a failure leaves the local text in place, which is fine.
  const fetchWhy = useCallback(async (code: string, lang: "en" | "ny") => {
    if (whyInFlight.current) return;
    whyInFlight.current = true;
    setWhyData(null);
    try {
      const { data } = await api.post("/ai/explain", { code, lang });
      if (data?.success && data.data) setWhyData(data.data as ExplainData);
    } catch {
      // Offline, rate-limited, or unknown code — keep the local explanation.
    } finally {
      whyInFlight.current = false;
    }
  }, []);

  useEffect(() => {
    if (!showWhy || !result) return;
    void fetchWhy(result.code, language);
  }, [showWhy, result, language, fetchWhy]);

  /* ----------------------------------------------------------------- save */

  const handleSave = async () => {
    if (!patient || !result) return showError(t("Missing", "Palibe"), t("Complete the assessment first.", "Malizitsani kuyesa."));
    setSaving(true);
    try {
      const db = await getDb();
      const visitId = Crypto.randomUUID();
      const now = new Date().toISOString();

      const member = await db.getFirstAsync<{ id: string }>(
        "SELECT id FROM members WHERE local_id = ? OR id = ?",
        [patient.local_id, patient.id],
      );
      if (!member) throw new Error("Member not found");

      const gps = await captureCoordinates();
      const muacNum = muac ? parseInt(muac, 10) : null;
      const muacStatus =
        muacNum == null
          ? null
          : muacNum >= MUAC_MODERATE
            ? "NORMAL"
            : muacNum >= MUAC_SEVERE
              ? "MODERATE_MALNUTRITION"
              : "SEVERE_MALNUTRITION";

      const notes =
        (patient ? `Triage: ${result.labelEn}. ` : "") +
        (result.reasonEn || "");

      await db.runAsync(
        `INSERT INTO visits (
          id, local_id, member_id, household_id, visited_at, visit_type,
          symptoms, temperature, muac_mm, muac_status, danger_signs,
          triage_class, triage_severity, triage_reason,
          referral_needed, gps_lat, gps_lng, notes,
          weight_kg, synced
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0)`,
        [
          visitId,
          visitId,
          member.id,
          patient.household_id,
          now,
          "SICK",
          symptoms.length > 0 ? JSON.stringify(symptoms) : null,
          temperature ? parseFloat(temperature) : null,
          muacNum,
          muacStatus,
          dangerSigns.length > 0 ? JSON.stringify(dangerSigns) : null,
          result.code,
          result.severity,
          result.reasonEn,
          result.refer ? 1 : 0,
          gps?.latitude ?? null,
          gps?.longitude ?? null,
          notes,
          weight ? parseFloat(weight) : null,
        ],
      );

      await enqueue("VISIT", {
        localId: visitId,
        memberId: member.id,
        householdId: patient.household_id,
        visitedAt: now,
        visitType: "SICK",
        symptoms: symptoms.length > 0 ? symptoms : null,
        temperature: temperature ? parseFloat(temperature) : null,
        muacMm: muacNum,
        muacStatus,
        dangerSigns: dangerSigns.length > 0 ? dangerSigns : null,
        triageClass: result.code,
        triageSeverity: result.severity,
        triageReason: result.reasonEn,
        referralNeeded: result.refer,
        gpsLat: gps?.latitude ?? null,
        gpsLng: gps?.longitude ?? null,
        notes,
        weightKg: weight ? parseFloat(weight) : null,
      });

      showSuccess(t("Assessment saved", "Kuyesa kwasungidwa"), result.labelEn);

      if (result.refer) {
        useAppStore.getState().setSelectedVisit(visitId);
        useAppStore.getState().setSelectedMember(member.id);
        Alert.alert(
          t("Referral required", "Tumizidwa kwafunika"),
          `${result.labelEn}\n\n${result.reasonEn}`,
          [
            {
              text: t("Create referral", "Pangani kuitanidwa"),
              style: "destructive",
              onPress: () => router.replace("/(app)/referrals/add" as any),
            },
            { text: t("Later", "Chitsanzo"), onPress: () => router.back() },
          ],
        );
      } else {
        Alert.alert(t("Assessment saved", "Kuyesa kwasungidwa"), result.labelEn, [
          { text: "OK", onPress: () => router.back() },
        ]);
      }
    } catch (err) {
      console.error("Triage save error:", err);
      showError(t("Save failed", "Kusunga kwalepha"), t("Please try again.", "Yesetsani kananso."));
    } finally {
      setSaving(false);
    }
  };

  /* ---------------------------------------------------------------- render */

  const STEPS = [
    t("Patient", "Mmodzi"),
    t("Danger signs", "Zizindikiro zoopsa"),
    t("Assess", "Yezani"),
    t("Result", "Zotsatira"),
  ];

  const footer = (
    <View style={{ gap: SIZES.sm }}>
      {step > 0 && (
        <Button
          label={t("Back", "Bwerera")}
          variant="secondary"
          onPress={() => setStep((s) => (s - 1) as Step)}
        />
      )}
      {step < 3 ? (
        <Button
          label={step === 2 ? t("Classify", "Sinthani") : t("Next", "Tsogolo")}
          icon="arrow-forward"
          disabled={!canAdvance()}
          onPress={() => setStep((s) => (s + 1) as Step)}
        />
      ) : (
        <Button
          label={t("Save assessment", "Sunga kuyesa")}
          icon="checkmark-circle"
          loading={saving}
          onPress={handleSave}
        />
      )}
    </View>
  );

  return (
    <Screen
      title={t("Sick child triage", "Kuwunika mwana wodwala")}
      subtitle={t("IMCI / iCCM decision support", "IMNCI / iCCM thandizo la decision")}
      contentStyle={{ paddingHorizontal: SIZES.lg }}
      headerRight={
        <TouchableOpacity
          onPress={() => setVoiceEnabled(!voiceEnabled)}
          style={s.voiceToggle}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="switch"
          accessibilityState={{ checked: voiceEnabled }}
          accessibilityLabel={
            voiceEnabled ? "Turn voice prompts off" : "Turn voice prompts on"
          }
        >
          <Ionicons
            name={voiceEnabled ? "volume-high" : "volume-mute"}
            size={21}
            color={voiceEnabled ? COLORS.primary : COLORS.textMuted}
          />
        </TouchableOpacity>
      }
      footer={footer}
    >
      {/* progress */}
      <View style={s.progress}>
        {STEPS.map((label, i) => (
          <View key={label} style={s.progressItem}>
            <View
              style={[
                s.progressDot,
                i <= step && { backgroundColor: COLORS.primary },
                i < step && { backgroundColor: COLORS.primaryDark },
              ]}
            >
              {i < step ? (
                <Ionicons name="checkmark" size={12} color={COLORS.white} />
              ) : (
                <Text style={[s.progressNum, i === step && { color: COLORS.white }]}>
                  {i + 1}
                </Text>
              )}
            </View>
            <Text
              style={[
                s.progressLabel,
                i === step && { color: COLORS.primary, fontWeight: "700" },
              ]}
              numberOfLines={1}
            >
              {label}
            </Text>
          </View>
        ))}
      </View>

      {/* ── STEP 0: PATIENT ── */}
      {step === 0 && (
        <View>
          <Card>
            <Text style={s.label}>{t("Search or pick the child", "Londa mwana")}</Text>
            <View style={s.searchRow}>
              <Ionicons name="search" size={17} color={COLORS.textMuted} />
              <TextInput
                style={s.searchInput}
                placeholder={t("Type a name…", "Lembani dzina…")}
                placeholderTextColor={COLORS.placeholder}
                value={query}
                onChangeText={setQuery}
                autoCorrect={false}
              />
              {query ? (
                <TouchableOpacity onPress={() => setQuery("")}>
                  <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
            <VoiceButton
              style={{ marginTop: SIZES.sm }}
              text={promptText}
              lang={language}
              label={t("Hear this step", "Mverani gawo ili")}
            />
          </Card>

          <SectionHeader
            title={
              selectedHouseholdId
                ? t("Household members", "Membala a nyumba")
                : t("Recent members", "Membala aposachedwa")
            }
          />

          {members.length === 0 ? (
            <EmptyState
              icon="people-outline"
              title={t("No members found", "Palibe membala")}
              message={t(
                "Register a household first, or clear the search.",
                "Tanthauzirani nyumba yoyamba, kapena cholondola chosakwanira.",
              )}
              actionLabel={t("Go to Households", "Pitani ku nyumba")}
              onAction={() => router.push("/(app)/households/" as any)}
            />
          ) : (
            <View style={{ gap: SIZES.sm }}>
              {members.slice(0, 30).map((m) => {
                const selected = patient?.local_id === m.local_id;
                const mAge = m.date_of_birth
                  ? Math.floor(
                      (Date.now() - new Date(m.date_of_birth).getTime()) /
                        (1000 * 60 * 60 * 24 * 30.44),
                    )
                  : m.estimated_age
                    ? m.estimated_age * 12
                    : null;
                const isChild = mAge != null && mAge < 60;
                return (
                  <TouchableOpacity
                    key={m.local_id}
                    activeOpacity={0.75}
                    onPress={() => setPatient(selected ? null : m)}
                    style={[s.patientRow, selected && s.patientRowSelected]}
                  >
                    <View style={[s.avatar, selected && s.avatarSelected]}>
                      <Ionicons
                        name={m.sex === "FEMALE" ? "person" : "person-outline"}
                        size={18}
                        color={selected ? COLORS.white : COLORS.textSecondary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.patientName} numberOfLines={1}>
                        {m.full_name}
                      </Text>
                      <Text style={s.patientMeta}>
                        {mAge == null
                          ? t("Age unknown", "Makolo sizidziwika")
                          : mAge < 1
                            ? `${mAge} ${t("mo", "miyezi")}`
                            : mAge < 60
                              ? `${Math.floor(mAge / 12)}y ${mAge % 12}m`
                              : `${Math.floor(mAge / 12)} ${t("yrs", "zaka")}`}
                        {" · "}
                        {m.sex === "FEMALE" ? t("Female", "Mkazi") : t("Male", "Mwamuna")}
                      </Text>
                    </View>
                    {isChild && (
                      <Badge label={t("<5", "<5")} tone="neutral" />
                    )}
                    {selected && (
                      <Ionicons name="checkmark-circle" size={22} color={COLORS.primary} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {patient && (
            <Card tone={underFive ? "accent" : "default"} style={{ marginTop: SIZES.lg }}>
              <Text style={s.selectedLabel}>{t("Selected patient", "Mmodzi wasankhidwa")}</Text>
              <Text style={s.selectedName}>{patient.full_name}</Text>
              <Text style={s.selectedMeta}>
                {ageLabel} · {patient.sex === "FEMALE" ? t("Female", "Mkazi") : t("Male", "Mwamuna")}
              </Text>
              {!underFive && (
                <Text style={s.warnText}>
                  {t(
                    "iCCM triage is designed for children 2 months – 5 years. This patient is outside that range — results will be limited.",
                    "IMNCI ithandiza ana 2 miyezi – 5 zaka. Mmodzi uyu ali kunja kwa mphamvu izi.",
                  )}
                </Text>
              )}
            </Card>
          )}
        </View>
      )}

      {/* ── STEP 1: DANGER SIGNS ── */}
      {step === 1 && (
        <View>
          <Card tone={dangerSigns.length > 0 ? "danger" : "default"}>
            <Text style={s.stepHead}>
              {t("Are any of these present NOW?", "Ali ndi izi TSOPANO?")}
            </Text>
            <Text style={s.stepSub}>
              {t(
                "Ask the caregiver. Tick everything you see. If ANY is present, skip the rest and classify immediately.",
                "Funsa kusamalira. Yikani zonse mukuona. Ngati china chilichonse chilipo, pitani mwachindunji.",
              )}
            </Text>
            <VoiceButton
              style={{ marginTop: SIZES.sm }}
              text={promptText}
              lang={language}
              label={t("Hear this step", "Mverani gawo ili")}
            />
          </Card>

          <View style={{ gap: SIZES.sm, marginTop: SIZES.md }}>
            {DANGER_SIGNS.map((d) => {
              const on = dangerSigns.includes(d.code);
              return (
                <TouchableOpacity
                  key={d.code}
                  activeOpacity={0.8}
                  onPress={() => toggle(dangerSigns, setDangerSigns, d.code)}
                  style={[s.checkRow, on && s.checkRowOn]}
                >
                  <View style={[s.checkbox, on && s.checkboxOn]}>
                    {on ? <Ionicons name="checkmark" size={14} color={COLORS.white} /> : null}
                  </View>
                  <Text style={[s.checkText, on && s.checkTextOn]}>{t(d.labelEn, d.labelNy)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {dangerSigns.length === 0 && (
            <Card style={{ marginTop: SIZES.md }}>
              <Text style={s.hint}>
                {t(
                  "✓ None of the danger signs present — continue to the full assessment.",
                  "✓ Palibe zizindikiro zoopsa — pitani ku kuyesa kwina.",
                )}
              </Text>
            </Card>
          )}
        </View>
      )}

      {/* ── STEP 2: ASSESS ── */}
      {step === 2 && (
        <View>
          <Card>
            <Text style={s.stepHead}>{t("Measurements", "Kuyerekeza")}</Text>
            <VoiceButton
              style={{ marginBottom: SIZES.sm }}
              text={promptText}
              lang={language}
              label={t("Hear this step", "Mverani gawo ili")}
            />

            <Text style={s.label}>
              {t("Breathing rate (60 seconds)", "Kupuma (masiku 60)")}
            </Text>
            <View style={s.inputRow}>
              <TextInput
                style={s.input}
                keyboardType="number-pad"
                placeholder={t("breaths/min", "kupuma/mphindi")}
                placeholderTextColor={COLORS.placeholder}
                value={respRate}
                onChangeText={setRespRate}
              />
              {ageMonths != null && (
                <Text style={s.thresholdHint}>
                  {t("≥", "≥")}
                  {fastBreathingThreshold(ageMonths)} {t("is fast", "ndi mwachangu")}
                </Text>
              )}
            </View>

            <Text style={s.label}>{t("Temperature (°C)", "Kutentha (°C)")}</Text>
            <TextInput
              style={s.input}
              keyboardType="decimal-pad"
              placeholder="37.5"
              placeholderTextColor={COLORS.placeholder}
              value={temperature}
              onChangeText={setTemperature}
            />

            <Text style={s.label}>{t("MUAC (mm)", "MUAC (mm)")}</Text>
            <View style={s.inputRow}>
              <TextInput
                style={s.input}
                keyboardType="number-pad"
                placeholder="125"
                placeholderTextColor={COLORS.placeholder}
                value={muac}
                onChangeText={setMuac}
              />
              <Text style={s.thresholdHint}>
                {t("<", "<")}{MUAC_SEVERE} {t("red", "ofiira")} · {MUAC_SEVERE}–{MUAC_MODERATE} {t("yellow", "yobiriwira")}
              </Text>
            </View>
            <Toggle label={t("Bilateral pitting oedema", "Kutupa m'makutu onse")} value={oedema} onChange={setOedema} />

            <Text style={s.label}>{t("Weight (kg)", "Kulemera (kg)")}</Text>
            <TextInput
              style={s.input}
              keyboardType="decimal-pad"
              placeholder="12.5"
              placeholderTextColor={COLORS.placeholder}
              value={weight}
              onChangeText={setWeight}
            />
          </Card>

          <SectionHeader title={t("Symptoms", "Zizindikiro")} />
          <View style={s.chipWrap}>
            {SYMPTOMS.map((sy) => {
              const on = symptoms.includes(sy.code);
              return (
                <TouchableOpacity
                  key={sy.code}
                  onPress={() => toggle(symptoms, setSymptoms, sy.code)}
                  style={[s.chip, on && s.chipOn]}
                >
                  <Text style={[s.chipText, on && s.chipTextOn]}>
                    {t(sy.labelEn, sy.labelNy)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {symptoms.includes("DIARRHOEA") && (
            <Card style={{ marginTop: SIZES.md }}>
              <Text style={s.label}>{t("Days of diarrhoea", "Masiku otsutsula")}</Text>
              <TextInput
                style={s.input}
                keyboardType="number-pad"
                placeholder="3"
                placeholderTextColor={COLORS.placeholder}
                value={diarrhoeaDays}
                onChangeText={setDiarrhoeaDays}
              />
              <Toggle label={t("Blood in the stool", "Magazi m'mimba")} value={bloodInStool} onChange={setBloodInStool} />
              {!bloodInStool && (
                <View>
                  <Text style={s.label}>{t("Dehydration", "Kutsitsira madzi")}</Text>
                  <View style={s.segRow}>
                    {(["NONE", "SOME", "SEVERE"] as const).map((d) => (
                      <TouchableOpacity
                        key={d}
                        onPress={() => setDehydration(d)}
                        style={[s.seg, dehydration === d && s.segOn]}
                      >
                        <Text style={[s.segText, dehydration === d && s.segTextOn]}>
                          {d === "NONE" ? t("None", "Palibe") : d === "SOME" ? t("Some", "Kochepa") : t("Severe", "Kokakwawira")}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}
            </Card>
          )}

          {(symptoms.includes("FEVER") || temperature) && (
            <Card style={{ marginTop: SIZES.md }}>
              <Text style={s.label}>{t("Malaria test", "Kuyesa malaria")}</Text>
              <View style={s.segRow}>
                {(["POSITIVE", "NEGATIVE", "NOT_DONE"] as const).map((m) => (
                  <TouchableOpacity
                    key={m}
                    onPress={() => setMalariaTest(m)}
                    style={[s.seg, malariaTest === m && s.segOn]}
                  >
                    <Text style={[s.segText, malariaTest === m && s.segTextOn]}>
                      {m === "POSITIVE" ? t("Positive", "Wona") : m === "NEGATIVE" ? t("Negative", "Sawona") : t("Not done", "Sanachitike")}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Toggle label={t("Very pale palms/eyes", "Maso/manja owala kwambiri")} value={pale} onChange={setPale} />
            </Card>
          )}

          {symptoms.length === 0 && dangerSigns.length === 0 && !muac && !temperature && !respRate && (
            <Card style={{ marginTop: SIZES.md }}>
              <Text style={s.hint}>
                {t(
                  "Record at least one finding so the algorithm can classify.",
                  "Lembani chilichonse chapezeka kuti pulogalamu ipereke chiwirikizo.",
                )}
              </Text>
            </Card>
          )}
        </View>
      )}

      {/* ── STEP 3: RESULT ── */}
      {step === 3 && result && (
        <View>
          <Card tone={result.severity === "EMERGENCY" ? "danger" : result.severity === "URGENT" ? "warning" : result.refer ? "warning" : "success"}>
            <View style={s.resultTop}>
              <Badge
                label={t(
                  result.severity === "EMERGENCY" ? "EMERGENCY" : result.severity === "URGENT" ? "URGENT" : result.severity === "ROUTINE" ? "TREAT AT HOME" : "SELF CARE",
                  result.severity === "EMERGENCY" ? "MPWEYA WOOPSA" : result.severity === "URGENT" ? "YOPANDA KUCHEDWA" : result.severity === "ROUTINE" ? "PEZANI KU NYUMBA" : "PEZANI WEKHA",
                )}
                tone={result.severity === "EMERGENCY" ? "danger" : result.severity === "URGENT" ? "warning" : "success"}
              />
              <Text style={s.resultCode}>{result.code.replace(/_/g, " ")}</Text>
            </View>
            <Text style={s.resultTitle}>{t(result.labelEn, result.labelNy)}</Text>
            <Text style={s.resultReason}>{t(result.reasonEn, result.reasonNy)}</Text>

            {result.refer && (
              <View style={s.referBanner}>
                <Ionicons name="medkit" size={20} color={COLORS.white} />
                <Text style={s.referBannerText}>
                  {result.referUrgency === "EMERGENCY"
                    ? t("REFER NOW — do not delay", "TUMIZA TSOPANO — musachedwe")
                    : t("REFERRAL ADVISED", "TUMIZA KWA DHO")}
                </Text>
              </View>
            )}

            <VoiceButton
              style={{ marginTop: SIZES.sm, alignSelf: "flex-start" }}
              text={promptText}
              lang={language}
              label={t("Hear the result", "Mverani zotsatira")}
            />
          </Card>

          {/* Why? */}
          <TouchableOpacity style={s.whyBtn} onPress={() => setShowWhy((v) => !v)}>
            <Ionicons name="help-circle" size={18} color={COLORS.primary} />
            <Text style={s.whyBtnText}>{t("Why this classification?", "Chifukwa chiti?")}</Text>
            <Ionicons name={showWhy ? "chevron-up" : "chevron-down"} size={16} color={COLORS.primary} />
          </TouchableOpacity>
          {showWhy && (
            <Card tone="accent">
              <View style={s.whyHeadRow}>
                <Text style={s.whyHead}>{t("Why this classification", "Chifukwa chiti")}</Text>
                {whyData ? (
                  <View style={s.whySource}>
                    <Text style={s.whySourceText}>
                      {whyData.source === "llm"
                        ? t("Protocol + AI", "Protocol + AI")
                        : t("iCCM protocol", "Mfundo ya iCCM")}
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Local text renders instantly and survives being offline;
                  the server answer replaces it once it lands. */}
              <Text style={s.whyText}>
                {whyData
                  ? t(whyData.why.en, whyData.why.ny)
                  : t(result.explainEn, result.explainNy)}
              </Text>

              {whyData && (
                <>
                  <Text style={s.whyLabel}>{t("What to do now", "Chizani tsopano")}</Text>
                  <Text style={s.whyText}>
                    {t(whyData.action.en, whyData.action.ny)}
                  </Text>
                  {whyData.warning ? (
                    <>
                      <Text style={[s.whyLabel, { color: COLORS.danger }]}>
                        {t("If it gets worse", "Ngati akuvuta kwambiri")}
                      </Text>
                      <Text style={[s.whyText, s.whyWarning]}>
                        {t(whyData.warning.en, whyData.warning.ny)}
                      </Text>
                    </>
                  ) : null}
                  {whyData.explanation ? (
                    <>
                      <Text style={s.whyLabel}>{t("In plain words", "M'mawu osavuta")}</Text>
                      <Text style={[s.whyText, s.whyAi]}>{whyData.explanation}</Text>
                    </>
                  ) : null}
                </>
              )}

              <Text style={s.whyDisclaimer}>
                {whyData
                  ? t(whyData.disclaimer.en, whyData.disclaimer.ny)
                  : t(
                      "Decision support only — it does not replace clinical judgement.",
                      "Thandizo la decision chokha — silisintha kuganiza kwa kaysero.",
                    )}
              </Text>

              <Text style={s.auditLabel}>{t("Rules applied", "Mipangiso yagwiritsidwa")}</Text>
              {result.findings.map((f) => (
                <Text key={f} style={s.auditItem}>• {f}</Text>
              ))}
            </Card>
          )}

          {result.treatments.length > 0 && (
            <>
              <SectionHeader title={t("Treatment", "Mankhwala")} />
              <View style={{ gap: SIZES.sm }}>
                {result.treatments.map((tr) => (
                  <Card key={tr.code}>
                    <View style={s.trRow}>
                      <Ionicons name="medkit-outline" size={18} color={COLORS.primary} />
                      <View style={{ flex: 1 }}>
                        <Text style={s.trName}>{t(tr.labelEn, tr.labelNy)}</Text>
                        <Text style={s.trDose}>{t(tr.doseEn, tr.doseNy)}</Text>
                      </View>
                    </View>
                  </Card>
                ))}
              </View>
            </>
          )}

          <SectionHeader title={t("Advice", "Malangizo")} />
          <Card>
            <Text style={s.adviceText}>{t(result.adviceEn, result.adviceNy)}</Text>
          </Card>

          {!result.refer && result.code !== "NO_ILLNESS_FOUND" && (
            <Card tone="warning" style={{ marginTop: SIZES.md }}>
              <Text style={s.hint}>
                {t(
                  "⚠ If the child gets worse, cannot drink, develops convulsions or breathing becomes fast — refer immediately, even if this said treat at home.",
                  "⚠ Ngati mwana akakwera, sakamwa, akugwa kapena kupuma kwachita kwambiri — tumizani nthawi yomweyo.",
                )}
              </Text>
            </Card>
          )}
        </View>
      )}
    </Screen>
  );
}

/* ------------------------------------------------------------------ pieces */

function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <TouchableOpacity style={s.toggleRow} onPress={() => onChange(!value)} activeOpacity={0.7}>
      <Text style={s.toggleLabel}>{label}</Text>
      <View style={[s.switch, value && s.switchOn]}>
        <View style={[s.knob, value && s.knobOn]} />
      </View>
    </TouchableOpacity>
  );
}

/* ------------------------------------------------------------------ styles */

const s = StyleSheet.create({
  voiceToggle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.primaryMuted,
    marginLeft: SIZES.sm,
  },
  progress: {
    flexDirection: "row",
    gap: SIZES.xs,
    paddingVertical: SIZES.md,
  },
  progressItem: { flex: 1, alignItems: "center", gap: 4 },
  progressDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.border,
    alignItems: "center",
    justifyContent: "center",
  },
  progressNum: { fontSize: 11, fontWeight: "800", color: COLORS.textMuted },
  progressLabel: { fontSize: 10, color: COLORS.textMuted },

  label: {
    fontSize: SIZES.fontSm,
    fontWeight: "700",
    color: COLORS.textSecondary,
    marginTop: SIZES.md,
    marginBottom: SIZES.xs,
  },
  stepHead: { fontSize: SIZES.fontLg, fontWeight: "800", color: COLORS.text },
  stepSub: {
    fontSize: SIZES.fontSm,
    color: COLORS.textSecondary,
    marginTop: SIZES.xs,
    lineHeight: 19,
  },
  hint: { fontSize: SIZES.fontSm, color: COLORS.textSecondary, lineHeight: 19 },

  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.sm,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radiusMd,
    paddingHorizontal: SIZES.md,
    height: 46,
  },
  searchInput: { flex: 1, fontSize: SIZES.fontMd, color: COLORS.text, padding: 0 },

  patientRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.md,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radiusMd,
    padding: SIZES.md,
  },
  patientRowSelected: { borderColor: COLORS.primary, backgroundColor: COLORS.primaryLight },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surface,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  avatarSelected: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  patientName: { fontSize: SIZES.fontMd, fontWeight: "700", color: COLORS.text },
  patientMeta: { fontSize: SIZES.fontXs, color: COLORS.textSecondary, marginTop: 2 },

  selectedLabel: {
    fontSize: SIZES.fontXs,
    fontWeight: "800",
    color: COLORS.textMuted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  selectedName: { fontSize: SIZES.fontXl, fontWeight: "800", color: COLORS.text, marginTop: 4 },
  selectedMeta: { fontSize: SIZES.fontSm, color: COLORS.textSecondary, marginTop: 2 },
  warnText: {
    fontSize: SIZES.fontXs,
    color: COLORS.warning,
    marginTop: SIZES.sm,
    lineHeight: 16,
  },

  checkRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.md,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radiusMd,
    padding: SIZES.md,
    minHeight: 54,
  },
  checkRowOn: { borderColor: COLORS.danger, backgroundColor: COLORS.dangerLight },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: COLORS.borderDark,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxOn: { backgroundColor: COLORS.danger, borderColor: COLORS.danger },
  checkText: { flex: 1, fontSize: SIZES.fontMd, color: COLORS.text, fontWeight: "600" },
  checkTextOn: { color: COLORS.danger },

  inputRow: { flexDirection: "row", alignItems: "center", gap: SIZES.sm },
  input: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radiusMd,
    paddingHorizontal: SIZES.md,
    height: 46,
    fontSize: SIZES.fontMd,
    color: COLORS.text,
  },
  thresholdHint: { fontSize: SIZES.fontXs, color: COLORS.textMuted, flexShrink: 1 },

  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: SIZES.sm },
  chip: {
    paddingHorizontal: SIZES.md,
    paddingVertical: SIZES.sm,
    borderRadius: SIZES.radiusFull,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
  },
  chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontSize: SIZES.fontSm, color: COLORS.textSecondary, fontWeight: "600" },
  chipTextOn: { color: COLORS.white },

  segRow: { flexDirection: "row", gap: SIZES.sm },
  seg: {
    flex: 1,
    paddingVertical: SIZES.sm,
    borderRadius: SIZES.radiusMd,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white,
    alignItems: "center",
  },
  segOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  segText: { fontSize: SIZES.fontSm, fontWeight: "700", color: COLORS.textSecondary },
  segTextOn: { color: COLORS.white },

  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: SIZES.md,
    minHeight: 32,
  },
  toggleLabel: { flex: 1, fontSize: SIZES.fontMd, color: COLORS.text, fontWeight: "600" },
  switch: {
    width: 46,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.borderDark,
    padding: 3,
    justifyContent: "center",
  },
  switchOn: { backgroundColor: COLORS.primary },
  knob: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.white,
  },
  knobOn: { alignSelf: "flex-end" },

  resultTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  resultCode: {
    fontSize: SIZES.fontXs,
    fontWeight: "700",
    color: COLORS.textMuted,
    letterSpacing: 0.5,
  },
  resultTitle: {
    fontSize: SIZES.fontXl,
    fontWeight: "800",
    color: COLORS.text,
    marginTop: SIZES.sm,
    lineHeight: 26,
  },
  resultReason: {
    fontSize: SIZES.fontSm,
    color: COLORS.textSecondary,
    marginTop: SIZES.xs,
    lineHeight: 19,
  },
  referBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: SIZES.sm,
    backgroundColor: COLORS.danger,
    borderRadius: SIZES.radiusMd,
    paddingVertical: SIZES.md,
    marginTop: SIZES.md,
  },
  referBannerText: { color: COLORS.white, fontWeight: "800", fontSize: SIZES.fontMd },

  whyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: SIZES.sm,
    marginTop: SIZES.md,
    paddingVertical: SIZES.sm,
  },
  whyBtnText: { flex: 1, fontSize: SIZES.fontMd, fontWeight: "700", color: COLORS.primary },
  whyHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SIZES.sm,
    marginBottom: SIZES.xs,
  },
  whyHead: { flex: 1, fontSize: SIZES.fontSm, fontWeight: "800", color: COLORS.text },
  whySource: {
    paddingHorizontal: SIZES.sm,
    paddingVertical: 2,
    borderRadius: SIZES.radiusFull,
    backgroundColor: COLORS.primaryMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  whySourceText: { fontSize: SIZES.fontXs, fontWeight: "700", color: COLORS.primary },
  whyLabel: {
    fontSize: SIZES.fontXs,
    fontWeight: "800",
    color: COLORS.textMuted,
    marginTop: SIZES.sm,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  whyText: { fontSize: SIZES.fontSm, color: COLORS.text, lineHeight: 20 },
  whyWarning: { color: COLORS.danger },
  whyAi: { color: COLORS.textSecondary, fontStyle: "italic" },
  whyDisclaimer: {
    fontSize: SIZES.fontXs,
    color: COLORS.textMuted,
    lineHeight: 17,
    marginTop: SIZES.sm,
    paddingTop: SIZES.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  auditLabel: {
    fontSize: SIZES.fontXs,
    fontWeight: "800",
    color: COLORS.textMuted,
    marginTop: SIZES.md,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  auditItem: { fontSize: SIZES.fontXs, color: COLORS.textSecondary, marginTop: 4 },

  trRow: { flexDirection: "row", alignItems: "flex-start", gap: SIZES.md },
  trName: { fontSize: SIZES.fontMd, fontWeight: "700", color: COLORS.text },
  trDose: { fontSize: SIZES.fontSm, color: COLORS.textSecondary, marginTop: 2, lineHeight: 19 },

  adviceText: { fontSize: SIZES.fontSm, color: COLORS.text, lineHeight: 20 },
});
