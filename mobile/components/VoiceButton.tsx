import { useEffect, useRef, useState } from "react";
import { TouchableOpacity, Text, StyleSheet, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, SIZES } from "../constants/theme";
import { speak, stopVoice, type SpeakLang } from "../src/voice/speech";

type Props = {
  /** The exact words to read aloud. */
  text: string;
  lang: SpeakLang;
  /** Chip label, e.g. "Listen". Defaults to the word "Listen". */
  label?: string;
  style?: object;
};

/**
 * "Hear this step" chip. Tapping reads the prompt aloud; tapping again
 * stops. Voice is best-effort — `speak()` always settles (onDone fires on
 * engine error too), and every screen still works with taps alone if the
 * device has no TTS engine.
 */
export default function VoiceButton({ text, lang, label, style }: Props) {
  const [speaking, setSpeaking] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopVoice();
    };
  }, []);

  const onPress = async () => {
    if (speaking) {
      stopVoice();
      setSpeaking(false);
      return;
    }
    if (!text || !text.trim()) return;
    setSpeaking(true);
    await speak(text, lang, {
      onDone: () => {
        if (mounted.current) setSpeaking(false);
      },
    });
  };

  return (
    <TouchableOpacity
      style={[s.chip, style]}
      onPress={onPress}
      activeOpacity={0.7}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      accessibilityRole="button"
      accessibilityLabel={`Listen: ${label || "prompt"}`}
    >
      {speaking ? (
        <ActivityIndicator size="small" color={COLORS.primary} />
      ) : (
        <Ionicons name="volume-high" size={14} color={COLORS.primary} />
      )}
      <Text style={s.text}>{speaking ? "Stop" : label || "Listen"}</Text>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: SIZES.sm + 2,
    paddingVertical: 5,
    borderRadius: SIZES.radiusFull,
    backgroundColor: COLORS.primaryMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignSelf: "flex-start",
  },
  text: {
    fontSize: SIZES.fontXs,
    fontWeight: "600",
    color: COLORS.primary,
  },
});
