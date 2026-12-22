import { create } from "zustand";
import AsyncStorage from "@react-native-async-storage/async-storage";

const VOICE_KEY = "voice_enabled";

interface User {
  id: string;
  firstName: string;
  lastName: string;
  fullName?: string;
  phoneNumber: string;
  role: string;
  facility?: {
    id: string;
    name: string;
    facilityType: string | null;
  } | null;
  zoneAllocations: Array<{ zone: { id: string; name: string; taId: string } }>;
  taAllocations: Array<{ ta: { id: string; name: string } }>;
}

interface AppState {
  user: User | null;
  token: string | null;
  setAuth: (user: User, token: string) => void;
  clearAuth: () => void;

  pendingCount: number;
  isSyncing: boolean;
  lastSyncAt: Date | null;
  setPendingCount: (count: number) => void;
  setIsSyncing: (val: boolean) => void;
  setLastSyncAt: (date: Date) => void;

  language: "en" | "ny";
  toggleLanguage: () => void;

  // Voice-first prompts: read the protocol aloud while the CHW taps answers
  voiceEnabled: boolean;
  setVoiceEnabled: (val: boolean) => void;

  selectedHouseholdId: string | null;
  selectedMemberId: string | null;
  selectedVisitId: string | null;
  setSelectedHousehold: (id: string | null) => void;
  setSelectedMember: (id: string | null) => void;
  setSelectedVisit: (id: string | null) => void;
}

export const useAppStore = create<AppState>((set) => ({
  user: null,
  token: null,
  setAuth: (user, token) => set({ user, token }),
  clearAuth: () => set({ user: null, token: null }),

  pendingCount: 0,
  isSyncing: false,
  lastSyncAt: null,
  setPendingCount: (count) => set({ pendingCount: count }),
  setIsSyncing: (val) => set({ isSyncing: val }),
  setLastSyncAt: (date) => set({ lastSyncAt: date }),

  language: "en",
  toggleLanguage: () =>
    set((s) => ({ language: s.language === "en" ? "ny" : "en" })),

  voiceEnabled: true,
  setVoiceEnabled: (val) => {
    set({ voiceEnabled: val });
    AsyncStorage.setItem(VOICE_KEY, val ? "1" : "0").catch(() => {});
  },

  selectedHouseholdId: null,
  selectedMemberId: null,
  selectedVisitId: null,
  setSelectedHousehold: (id) => set({ selectedHouseholdId: id }),
  setSelectedMember: (id) => set({ selectedMemberId: id }),
  setSelectedVisit: (id) => set({ selectedVisitId: id }),
}));

// Restore the voice preference once at startup — voice-first by default
AsyncStorage.getItem(VOICE_KEY)
  .then((value) => {
    if (value !== null) useAppStore.setState({ voiceEnabled: value === "1" });
  })
  .catch(() => {});
