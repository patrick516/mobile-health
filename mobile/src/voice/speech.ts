import * as Speech from "expo-speech";

/**
 * Offline text-to-speech for the triage wizard.
 *
 * Why TTS and not speech recognition: the phones this app runs on are
 * sub-$60 Androids, mostly Android 11–12. On-device STT needs Android 13+
 * and a custom dev build, so it cannot be the primary input. Reading the
 * protocol aloud in Chichewa while the CHW taps the answers works on every
 * device in the field, with no network and no extra native module.
 *
 * Chichewa has no guaranteed voice on stock devices, so we probe for one and
 * quietly fall back to an English voice rather than staying silent — a prompt
 * the CHW cannot hear is worse than one read with an accent.
 */

export type SpeakLang = "en" | "ny";

/** Preference order, best match first. */
const CANDIDATES: Record<SpeakLang, string[]> = {
  en: ["en-MW", "en-GB", "en"],
  ny: ["ny-MW", "ny", "mw", "en-MW", "en"],
};

let cachedVoices: Speech.Voice[] | null = null;
let voicesPromise: Promise<Speech.Voice[]> | null = null;

const loadVoices = async (): Promise<Speech.Voice[]> => {
  if (cachedVoices) return cachedVoices;
  if (!voicesPromise) {
    voicesPromise = Speech.getAvailableVoicesAsync()
      .then((v) => {
        cachedVoices = v;
        return v;
      })
      .catch(() => {
        // Engine missing or permissions denied — treat as "no voices"
        cachedVoices = [];
        return cachedVoices;
      });
  }
  return voicesPromise;
};

const sameLanguage = (voiceLang: string, candidate: string) => {
  const a = (voiceLang || "").toLowerCase().replace("_", "-");
  const b = candidate.toLowerCase();
  if (a === b) return true;
  return a.split("-")[0] === b.split("-")[0];
};

/** Best available voice for a language, or undefined to use the device default. */
export const pickVoice = async (
  lang: SpeakLang,
): Promise<Speech.Voice | undefined> => {
  const voices = await loadVoices();
  for (const candidate of CANDIDATES[lang]) {
    const hit = voices.find((v) => sameLanguage(v.language, candidate));
    if (hit) return hit;
  }
  return undefined;
};

export const stopVoice = () => {
  Speech.stop().catch(() => {});
};

export const isSpeaking = async (): Promise<boolean> => {
  try {
    return await Speech.isSpeakingAsync();
  } catch {
    return false;
  }
};

export type SpeakOptions = {
  rate?: number;
  pitch?: number;
  onDone?: () => void;
};

/**
 * Read `text` aloud. Never throws: a device without a TTS engine must still
 * be able to complete a consultation with taps alone.
 */
export const speak = async (
  text: string,
  lang: SpeakLang,
  options: SpeakOptions = {},
): Promise<void> => {
  if (!text || !text.trim()) {
    options.onDone?.();
    return;
  }
  try {
    await Speech.stop();
    const voice = await pickVoice(lang);
    Speech.speak(text, {
      language: voice?.language,
      voice: voice?.identifier,
      // Slightly slower than 1.0 — clinical instructions, not a podcast
      rate: options.rate ?? 0.92,
      pitch: options.pitch ?? 1,
      onDone: options.onDone,
      // If the engine errors mid-chain, release the next item anyway so a
      // queued explanation does not hang forever
      onError: () => options.onDone?.(),
    });
  } catch {
    options.onDone?.();
  }
};

/** Read a list of lines one after another. */
export const speakAll = async (
  lines: { text: string; lang: SpeakLang }[],
  onDone?: () => void,
): Promise<void> => {
  const queue = lines.filter((l) => l.text && l.text.trim());
  const next = (index: number) => {
    if (index >= queue.length) {
      onDone?.();
      return;
    }
    const line = queue[index];
    speak(line.text, line.lang, { onDone: () => next(index + 1) });
  };
  next(0);
};
