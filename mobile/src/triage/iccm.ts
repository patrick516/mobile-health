/**
 * iCCM / IMCI sick-child triage engine (children 2 months – 5 years).
 *
 * Deterministic rules only — this is the layer that must be correct and
 * auditable. AI/voice sits ON TOP of this (explaining, never deciding).
 *
 * Sources: WHO/UNICEF Integrated Management of Childhood Illness (IMCI)
 * and Integrated Community Case Management (iCCM) treatment guidelines.
 *
 * NOTE: this is decision SUPPORT for trained community health workers.
 * It never overrides a worker's clinical judgement — the app always offers
 * an override, and every classification shows WHY it was chosen.
 */

export type TriageSeverity = "EMERGENCY" | "URGENT" | "ROUTINE" | "SELF_CARE";

export type ClassificationCode =
  | "NEONATAL_ILLNESS"
  | "GENERAL_DANGER_SIGNS"
  | "SEVERE_PNEUMONIA"
  | "PNEUMONIA"
  | "COUGH_COLD"
  | "SEVERE_DEHYDRATION"
  | "DYSENTERY"
  | "DIARRHOEA_WITH_DEHYDRATION"
  | "DIARRHOEA_NO_DEHYDRATION"
  | "SEVERE_MALNUTRITION"
  | "MODERATE_MALNUTRITION"
  | "SEVERE_MALARIA"
  | "MALARIA"
  | "FEVER_NO_TEST"
  | "SEVERE_ANAEMIA"
  | "NO_ILLNESS_FOUND"
  | "OTHER_ILLNESS";

export interface TriageInput {
  ageMonths: number;
  weightKg?: number | null;
  /** °C */
  temperatureC?: number | null;
  /** breaths per minute, counted over 60s */
  respiratoryRate?: number | null;
  /** mid-upper-arm circumference in mm */
  muacMm?: number | null;
  oedema?: boolean | null;
  symptoms: string[];
  dangerSigns: string[];
  /** days of diarrhoea so far */
  diarrhoeaDays?: number | null;
  bloodInStool?: boolean | null;
  dehydration?: "NONE" | "SOME" | "SEVERE" | null;
  paleConjunctiva?: boolean | null;
  malariaTest?: "POSITIVE" | "NEGATIVE" | "NOT_DONE" | null;
  /** RDT/microscopy available at community level */
  testAvailable?: boolean | null;
}

export interface TreatmentLine {
  code: string;
  labelEn: string;
  labelNy: string;
  doseEn: string;
  doseNy: string;
}

export interface TriageResult {
  code: ClassificationCode;
  labelEn: string;
  labelNy: string;
  severity: TriageSeverity;
  refer: boolean;
  referUrgency: "EMERGENCY" | "URGENT" | null;
  /** short reason shown as the headline */
  reasonEn: string;
  reasonNy: string;
  /** plain-language "Why?" shown behind the info button */
  explainEn: string;
  explainNy: string;
  treatments: TreatmentLine[];
  adviceEn: string;
  adviceNy: string;
  /** raw danger-sign codes that triggered the result */
  dangerSignsFound: string[];
  /** every contributing rule, for audit + "why" detail */
  findings: string[];
}

/* --------------------------------------------------------------- thresholds */

/** Fast-breathing cutoffs by age (IMNCI) */
export function fastBreathingThreshold(ageMonths: number): number {
  if (ageMonths < 2) return 60;
  if (ageMonths < 12) return 50;
  return 40; // 12 months – 5 years
}

export const MUAC_SEVERE = 115;
export const MUAC_MODERATE = 125;
export const FEVER_C = 38;

const GENERAL_DANGER = new Set([
  "UNABLE_DRINK",
  "VOMITS_ALL",
  "CONVULSIONS",
  "LETHARGIC",
]);
const SEVERE_RESPIRATORY_DANGER = new Set(["CHEST_INDRAWING", "STRIDOR"]);

/* ------------------------------------------------------------ weight dosing */

/**
 * Dispersible-tablet guidance by weight band (Malawi essential medicines kit).
 * Bands match the national iCCM job aid.
 */
function amoxicillinDose(weightKg: number | null | undefined): {
  en: string;
  ny: string;
} {
  const w = weightKg ?? null;
  if (!w || w < 5) return { en: "1/2 tablet 3× daily for 5 days", ny: "Chikopa ka1 katatu pa tsiku kwa masiku 5" };
  if (w < 10) return { en: "1/2 tablet 3× daily for 5 days", ny: "Chikopa ka1 katatu pa tsiku kwa masiku 5" };
  if (w < 20) return { en: "1 tablet 3× daily for 5 days", ny: "Chikopa 1 katatu pa tsiku kwa masiku 5" };
  if (w < 40) return { en: "2 tablets 3× daily for 5 days", ny: "Mapilipili 2 katatu pa tsiku kwa masiku 5" };
  return { en: "2 tablets 3× daily for 5 days", ny: "Mapilipili 2 katatu pa tsiku kwa masiku 5" };
}

function actDose(weightKg: number | null | undefined): { en: string; ny: string } {
  const w = weightKg ?? 0;
  if (w < 5) return { en: "Refer — weight below ACT dosing range", ny: "Tumiza — kukula kwakutsika" };
  if (w < 15) return { en: "1 tablet twice daily for 3 days", ny: "Chikopa 1 kawiri pa tsiku kwa masiku 3" };
  if (w < 25) return { en: "2 tablets twice daily for 3 days", ny: "Mapilipili 2 kawiri pa tsiku kwa masiku 3" };
  if (w < 35) return { en: "3 tablets twice daily for 3 days", ny: "Mapilipili 3 kawiri pa tsiku kwa masiku 3" };
  return { en: "4 tablets twice daily for 3 days", ny: "Mapilipili 4 kawiri pa tsiku kwa masiku 3" };
}

function zincDose(weightKg: number | null | undefined): { en: string; ny: string } {
  const w = weightKg ?? 0;
  const tab = w >= 14 ? "20 mg" : "10 mg";
  const tabNy = w >= 14 ? "20 mg" : "10 mg";
  return {
    en: `${tab} once daily for 14 days (after diarrhoea stops, continue 10–14 days)`,
    ny: `${tabNy} pa tsiku limodzi kwa masiku 14`,
  };
}

/* ------------------------------------------------------------------ helpers */

const hasAny = (list: string[], set: Set<string>) => list.filter((c) => set.has(c));

function ageBand(ageMonths: number): string {
  if (ageMonths < 2) return "neonate";
  if (ageMonths < 12) return "infant";
  if (ageMonths < 60) return "child";
  return "over5";
}

const SEVERITY_ORDER: Record<TriageSeverity, number> = {
  EMERGENCY: 0,
  URGENT: 1,
  ROUTINE: 2,
  SELF_CARE: 3,
};

/* -------------------------------------------------------------- the engine */

export function runTriage(input: TriageInput): TriageResult {
  const {
    ageMonths,
    weightKg,
    temperatureC,
    respiratoryRate,
    muacMm,
    oedema,
    symptoms = [],
    dangerSigns = [],
    diarrhoeaDays,
    bloodInStool,
    dehydration,
    paleConjunctiva,
    malariaTest,
    testAvailable,
  } = input;

  const findings: string[] = [];
  const fever =
    temperatureC != null && temperatureC >= FEVER_C ? true : symptoms.includes("FEVER");

  const isNeonate = ageMonths < 2;

  const generalDanger = hasAny(dangerSigns, GENERAL_DANGER);
  const respDanger = hasAny(dangerSigns, SEVERE_RESPIRATORY_DANGER);
  const severeMuac =
    (muacMm != null && muacMm < MUAC_SEVERE) || oedema === true || dangerSigns.includes("SEVERE_MUAC");
  const moderateMuac =
    muacMm != null && muacMm >= MUAC_SEVERE && muacMm < MUAC_MODERATE;

  const hasCough = symptoms.includes("COUGH");
  const hasBreathless = symptoms.includes("BREATHLESS");
  const breathingAssessed = respiratoryRate != null;
  const threshold = fastBreathingThreshold(ageMonths);
  const fastBreathing =
    breathingAssessed && respiratoryRate != null && respiratoryRate >= threshold;

  const hasDiarrhoea = symptoms.includes("DIARRHOEA");
  const days = diarrhoeaDays ?? null;
  const persistent = days != null && days >= 14;

  /* ---- 1. Neonate (any illness in first 2 months) → refer ---- */
  if (isNeonate && (symptoms.length > 0 || dangerSigns.length > 0 || fever)) {
    findings.push(`ageMonths=${ageMonths} (<2 months) with illness signs`);
    return build({
      code: "NEONATAL_ILLNESS",
      labelEn: "Newborn illness — refer now",
      labelNy: "Mwana wamkaka wodwala — tumiza",
      severity: "EMERGENCY",
      refer: true,
      referUrgency: "EMERGENCY",
      reasonEn: "Any illness in a baby under 2 months needs facility care.",
      reasonNy: "Mwana wamkaka wosakwana miyezi 2 ali ndi kuipitsidwa ayenera kukayidwa mankhwala.",
      explainEn:
        "Babies under 2 months can become seriously ill very quickly. IMCI says every sick newborn should be sent to the health facility for assessment, even if the signs look mild.",
      explainNy:
        "Ana amkaka osakwana miyezi 2 amatha kuipa mosachedwa. IMNCI ikuti mwana wodwala onse amtundu wa kusachedwa amtundu wa kusachedwa ayenera kupititsidwa ku mankhwala.",
      treatments: [],
      adviceEn: "Keep the baby warm, continue breastfeeding, and refer immediately.",
      adviceNy: "Sungani mwana kuti azizizira, pitsitsani kumwa mamaso, ndipo tumiza nthawi yomweyo.",
      findings,
    });
  }

  /* ---- 2. General danger signs → emergency ---- */
  if (generalDanger.length > 0) {
    findings.push(`general danger signs: ${generalDanger.join(", ")}`);
    return build({
      code: "GENERAL_DANGER_SIGNS",
      labelEn: "General danger signs — emergency",
      labelNy: "Zizindikiro zoopsa — polumikiza",
      severity: "EMERGENCY",
      refer: true,
      referUrgency: "EMERGENCY",
      reasonEn: `Danger sign(s): ${generalDanger.map(labelOf).join(", ")}.`,
      reasonNy: `Zizindikiro zoopsa: ${generalDanger.map(labelNyOf).join(", ")}.`,
      explainEn:
        "These are the IMCI general danger signs. They mean the child's body is failing to cope — a child who cannot drink, vomits everything, has convulsions or is unusually sleepy can deteriorate within hours, so the child must be sent to a facility today without delay.",
      explainNy:
        "Izi ndi zizindikiro zoopsa za IMNCI. Zikuti thupi la mwana sali kupirira — mwana osamwa, akupsomola zonse, akugwa kapena wakoroma angapite mkaka nthawi yochepa, choncho ayenera kutumizidwa ku mankhwala lero popanda kuchedwa.",
      treatments: [],
      adviceEn: "Send to facility NOW. Do not wait for test results. Keep the child warm and accompany them.",
      adviceNy: "Tumizani ku mankhwala TSOPANO. Musalinde zotsatira. Sungani mwana kuti azizizira.",
      findings,
    });
  }

  /* ---- 3. Severe respiratory disease ---- */
  if (respDanger.length > 0 || (hasBreathless && fastBreathing)) {
    findings.push(`severe respiratory: ${respDanger.join(", ") || "breathless + fast breathing"}`);
    return build({
      code: "SEVERE_PNEUMONIA",
      labelEn: "Severe pneumonia — refer",
      labelNy: "Kuvutika kopanda mpweya kwakukulu — tumiza",
      severity: "EMERGENCY",
      refer: true,
      referUrgency: "EMERGENCY",
      reasonEn: respDanger.length
        ? `${respDanger.map(labelOf).join(", ")} — severe respiratory distress.`
        : "Difficulty breathing with fast breathing.",
      reasonNy: respDanger.length
        ? `${respDanger.map(labelNyOf).join(", ")}.`
        : "Kuvuta mpweya ndi kuthamanga kwa mpweya.",
      explainEn:
        "Chest indrawing or stridor when calm means the child is using muscles to breathe — that is severe pneumonia, not a simple cough. Oxygen and injectable antibiotics are needed at a facility.",
      explainNy:
        "Mkanda ukuingira kapena mawu ozunza akakhala mwana wokhala bwino kuti ali ndi kuvuta kupuma — ndi kutseguka kwakukulu kosiyana na chifuwa chachabe. Ayenera kuwonjezereka oxyge kapena mankhwala ozunza ku mankhwala.",
      treatments: [],
      adviceEn: "Emergency referral. Give no oral antibiotics before transfer — refer first.",
      adviceNy: "Tumiza mwadzidzi. Musapereke mankhwala m'mimba poyamba — tumizani.",
      findings,
    });
  }

  /* ---- 4. Severe malnutrition ---- */
  if (severeMuac) {
    findings.push(`MUAC=${muacMm ?? "n/a"} oedema=${oedema ?? false}`);
    return build({
      code: "SEVERE_MALNUTRITION",
      labelEn: "Severe acute malnutrition — refer",
      labelNy: "Njala yoopsa kwambiri — tumiza",
      severity: "EMERGENCY",
      refer: true,
      referUrgency: "EMERGENCY",
      reasonEn: oedema
        ? "Bilateral pitting oedema present."
        : `MUAC ${muacMm} mm is below the ${MUAC_SEVERE} mm red threshold.`,
      reasonNy: oedema
        ? "Kutupa kumene kuli m'makutu onse."
        : `MUAC ${muacMm} mm yatsika kuposa ${MUAC_SEVERE} mm.`,
      explainEn:
        "A MUAC under 115mm or swelling of both feet means severe acute malnutrition. These children are high risk of death from ordinary infections, so they need therapeutic food (RUTF) and clinical assessment at a facility.",
      explainNy:
        "MUAC yotsika kuposa 115mm kapena kutupa kwa mitu yonse kumene kuli njala yoopsa. Ana awa ali ndi chiopseco chakufa chifukwa ma vutu achabe, choncho ayenera kulandira chakudya cha mankhwala ku mankhwala.",
      treatments: [],
      adviceEn: "Refer for therapeutic feeding. Continue feeding and give vitamin A if available.",
      adviceNy: "Tumiza kuti alandire chakudya cha mankhwala. Pititsani kudya.",
      findings,
    });
  }

  /* ---- 5. Dysentery / persistent diarrhoea → refer ---- */
  if (bloodInStool) {
    findings.push("blood in stool");
    return build({
      code: "DYSENTERY",
      labelEn: "Blood in stool — refer",
      labelNy: "Magazi m'mimba — tumiza",
      severity: "URGENT",
      refer: true,
      referUrgency: "URGENT",
      reasonEn: "Blood in the stool suggests dysentery, which needs facility treatment.",
      reasonNy: "Magazi m'mimba amawoneka kuti ndi dysentery, yomwe imafuna mankhwala ku mankhwala.",
      explainEn:
        "Blood in stool is not ordinary diarrhoea. It means the bowel wall is damaged and the child needs antibiotics at a facility — treating at home risks dehydration and spread.",
      explainNy:
        "Magazi m'mimba si kutsegula kwachabe. Kukuti kusefukira kwakutseka kwamimba ndi kuvulala, mwana ayenera mankhwala ozunza ku mankhwala.",
      treatments: [
        {
          code: "ORS",
          labelEn: "Oral rehydration salts",
          labelNy: "Mankhwala otsitsira madzi",
          doseEn: "After every loose stool",
          doseNy: "Pambuyo pa kutsegula kalikonse",
        },
      ],
      adviceEn: "Refer to facility. Continue fluids on the way.",
      adviceNy: "Tumiza ku mankhwala. Pitsitsani madzi pa njira.",
      findings,
    });
  }

  /* ---- 6. Dehydration ---- */
  if (dehydration === "SEVERE" || (hasDiarrhoea && generalDanger.length > 0)) {
    findings.push(`dehydration=${dehydration ?? "unknown"}`);
    return build({
      code: "SEVERE_DEHYDRATION",
      labelEn: "Severe dehydration — refer",
      labelNy: "Kutsitsira madzi kokakwawira — tumiza",
      severity: "EMERGENCY",
      refer: true,
      referUrgency: "EMERGENCY",
      reasonEn: "Lethargy, sunken eyes or skin pinch going back slowly = severe dehydration.",
      reasonNy: "Kukoroma, maso akuyenda m'mbuyo kapena thupi kusakachira = kutsitsira kwakukulu.",
      explainEn:
        "Severe dehydration is a medical emergency. The child needs intravenous fluids at a facility within hours.",
      explainNy:
        "Kutsitsira madzi kokakwawira ndi vuto loopsa. Mwana akufuna madzi m'magazi ku mankhwala mkaka maola ochepa.",
      treatments: [],
      adviceEn: "Refer immediately. Give ORS on the way if the child can drink.",
      adviceNy: "Tumiza nthawi yomweyo. Pitsitsani ORS pa njira ngati mwana akamwa.",
      findings,
    });
  }

  if (dehydration === "SOME") {
    findings.push("some dehydration");
    return build({
      code: "DIARRHOEA_WITH_DEHYDRATION",
      labelEn: "Diarrhoea with some dehydration",
      labelNy: "Kutsegula ndi kutsitsira madzi",
      severity: "URGENT",
      refer: false,
      referUrgency: null,
      reasonEn: "Some dehydration — treat at home and review in 4 hours.",
      reasonNy: "Kutsitsira madzi kochepa — pezani mankhwala ku nyumba ndipo bwerezani pa maola 4.",
      explainEn:
        "The child has some dehydration but no danger signs. ORS replaces the lost fluid. Reassess after 4 hours — if the child cannot drink or becomes sleepy, refer immediately.",
      explainNy:
        "Mwana ali ndi kutsitsira madzi kochepa koma popanda zizindikiro zoopsa. ORS amabwezera madzi omwe adatayika. Onaninso pa maola 4 — ngati mwana sakamwa kapena akakoroma, tumizani.",
      treatments: orsZinc(weightKg),
      adviceEn: "Give ORS after every loose stool. Continue breastfeeding. Come back in 4 hours.",
      adviceNy: "Pitsitsani ORS pambuyo pa kutsegula. Pititsani kumwa mamaso. Bwerezani pa maola 4.",
      findings,
    });
  }

  if (hasDiarrhoea) {
    findings.push(`diarrhoea days=${days ?? "unknown"} persistent=${persistent}`);
    if (persistent) {
      return build({
        code: "DIARRHOEA_WITH_DEHYDRATION",
        labelEn: "Persistent diarrhoea (14+ days) — refer",
        labelNy: "Kutsegula kwa masiku 14+ — tumiza",
        severity: "URGENT",
        refer: true,
        referUrgency: "URGENT",
        reasonEn: `Diarrhoea for ${days} days (14 or more).`,
        reasonNy: `Kutsegula kwa masiku ${days} (14 kapena kupita).`,
        explainEn:
          "Diarrhoea lasting 14 days or more is persistent diarrhoea. It causes rapid weight loss and needs clinical assessment rather than home treatment alone.",
        explainNy:
          "Kutsegula kwa masiku 14 kapena kupita ndi kochuluka. Kumatulutsa kulemera kwa mwana mwachangu ndipo kufuna kuonana ndi akhadiopala.",
        treatments: orsZinc(weightKg),
        adviceEn: "Give ORS and zinc, continue feeding, and refer to the facility.",
        adviceNy: "Pitsitsani ORS ndi zinc, pititsani kudya, ndipo tumiza ku mankhwala.",
        findings,
      });
    }
    return build({
      code: "DIARRHOEA_NO_DEHYDRATION",
      labelEn: "Diarrhoea — no dehydration",
      labelNy: "Kutsegula — popanda kutsitsira madzi",
      severity: "ROUTINE",
      refer: false,
      referUrgency: null,
      reasonEn: "Loose stools without dehydration or danger signs — treat at home.",
      reasonNy: "Kutsegula popanda kutsitsira madzi kapena zizindikiro zoopsa — pezani ku nyumba.",
      explainEn:
        "There are no danger signs and the child is not dehydrated. ORS replaces fluid, zinc shortens the episode, and continuing feeding prevents malnutrition. Return if the child cannot drink, stools become bloody, or diarrhoea lasts more than 14 days.",
      explainNy:
        "Palibe zizindikiro zoopsa ndipo mwana sali kutsitsira madzi. ORS amabwezera madzi, zinc amafupikitsa nthawi, ndipo kudya kumatha kupanga njala. Bwerezani ngati mwana sakamwa, magazi ali m'mimba, kapena kutsegula kwapita masiku 14.",
      treatments: orsZinc(weightKg),
      adviceEn: "ORS after every loose stool, zinc for 14 days, keep feeding.",
      adviceNy: "ORS pambuyo pa kutsegula, zinc kwa masiku 14, pititsani kudya.",
      findings,
    });
  }

  /* ---- 7. Cough / difficult breathing (non-severe) ---- */
  if (hasCough || hasBreathless) {
    if (fastBreathing || breathingAssessed) {
      findings.push(
        `respiratoryRate=${respiratoryRate ?? "n/a"} threshold=${threshold} fast=${fastBreathing}`,
      );
      if (fastBreathing) {
        const d = amoxicillinDose(weightKg);
        return build({
          code: "PNEUMONIA",
          labelEn: "Pneumonia — give amoxicillin",
          labelNy: "Kutseguka kwamimba — pezani amoxicillin",
          severity: "URGENT",
          refer: false,
          referUrgency: null,
          reasonEn: `Breathing at ${respiratoryRate}/min is at or above ${threshold}/min for this age — fast breathing, no chest indrawing.`,
          reasonNy: `Kupuma kwa ${respiratoryRate}/mphindi kuli ${threshold}/mphindi kwa iyi m'nyengo — kupuma mwachangu popanda kuvunda.`,
          explainEn:
            "Fast breathing without chest indrawing is pneumonia that can be treated at community level. Amoxicillin kills the bacteria causing it. If breathing gets worse, chest pulls in, or the child cannot drink — refer straight away.",
          explainNy:
            "Kupuma mwachangu popanda kuvunda ndi kutseguka kwamimba komwe kungathetsedwe ku gawo la community. Amoxicillin amabisa bakitiya yomwe imapanga izi. Ngati kupuma kwakwera, kapena mwana sakamwa — tumizani.",
          treatments: [
            {
              code: "AMOXICILLIN",
              labelEn: "Amoxicillin",
              labelNy: "Amoxicillin",
              doseEn: d.en,
              doseNy: d.ny,
            },
            {
              code: "PARACETAMOL",
              labelEn: "Paracetamol if fever ≥38°C",
              labelNy: "Paracetamol ngati maliro ≥38°C",
              doseEn: "10–15 mg/kg every 6 hours",
              doseNy: "10–15 mg/kg kwa maola 6",
            },
          ],
          adviceEn: "Finish all 5 days. Return if breathing worsens or child cannot drink.",
          adviceNy: "Malizitsani masiku onse 5. Bwerezani ngati kupuma kwakwera.",
          findings,
        });
      }
      // assessed and not fast
      return build({
        code: "COUGH_COLD",
        labelEn: "Cough/cold — no pneumonia",
        labelNy: "Chifuwa/chisamba — kutseguka kwamimba kulipo",
        severity: "SELF_CARE",
        refer: false,
        referUrgency: null,
        reasonEn: `Breathing ${respiratoryRate}/min is below ${threshold}/min and there is no chest indrawing.`,
        reasonNy: `Kupuma ${respiratoryRate}/mphindi kutsika kuposa ${threshold}/mphindi ndipo palibe kuvunda.`,
        explainEn:
          "The breathing rate is normal for the age and the chest is not pulling in, so this is a simple cough or cold. Antibiotics are NOT needed. Give fluids, keep the child warm, and return if breathing becomes fast or hard.",
        explainNy:
          "Kupuma kwake kuli mwachondwa kwa iyi m'nyengo ndipo mkanda sukuyenda m'mbuyo, choncho ndi chifuwa chachabe. Mankhwala ozunza SAFAFUNIKA. Pitsitsani madzi, sungani mwana kuti azizizira, ndipo bwerezani ngati kupuma kwachita kwambiri.",
        treatments: [
          {
            code: "FLUIDS",
            labelEn: "Fluids + keep warm",
            labelNy: "Madzi + kusunga kuti azizizira",
            doseEn: "Plenty of fluids, continue feeding",
            doseNy: "Madzi ambiri, pititsani kudya",
          },
        ],
        adviceEn: "No antibiotics needed. Return immediately if breathing becomes fast or difficult.",
        adviceNy: "Mankhwala ozunza safunika. Bwerezani nthawi yomweyo ngati kupuma kwachita kwambiri.",
        findings,
      });
    }
    // cough but respiratory rate not measured
    findings.push("cough without respiratory rate measured");
    return build({
      code: "COUGH_COLD",
      labelEn: "Cough — count breathing first",
      labelNy: "Chifuwa — yerekezani kupuma koyamba",
      severity: "ROUTINE",
      refer: false,
      referUrgency: null,
      reasonEn: "A breathing count is needed to tell a cough from pneumonia.",
      reasonNy: "Tikuyenera kuyerekeza kupuma kuti tizindikire chifuwa ndi kutseguka kwamimba.",
      explainEn:
        "Count breaths for a full 60 seconds while the child is calm. Fast breathing is the single most reliable sign of pneumonia in children — without it we cannot decide safely.",
      explainNy:
        "Yerekezani kupuma kwa sekondi 60 zonse pamene mwana akhala bwino. Kupuma mwachangu ndi chizindikiro chachikulu cha kutseguka kwamimba — popanda izi sitingathe kupanga chinsinsi.",
      treatments: [],
      adviceEn: "Count breaths for 60 seconds, then continue the assessment.",
      adviceNy: "Yerekezani kupuma kwa sekondi 60, kenako pititsani kuyesa.",
      findings,
    });
  }

  /* ---- 8. Severe anaemia (before fever treatment) ---- */
  if (paleConjunctiva && fever) {
    findings.push("pale conjunctiva with fever");
    return build({
      code: "SEVERE_ANAEMIA",
      labelEn: "Severe anaemia — refer",
      labelNy: "Magazi ochepa kwambiri — tumiza",
      severity: "EMERGENCY",
      refer: true,
      referUrgency: "EMERGENCY",
      reasonEn: "Very pale palms/eyes together with fever suggests severe anaemia.",
      reasonNy: "Kuwala kwambiri kwa manja/maso ndi maliro kumawoneka kuti ndi magazi ochepa.",
      explainEn:
        "Very pale palms, tongue or eyes with fever can mean severe anaemia from malaria or another infection. The child needs blood and clinical assessment at a facility.",
      explainNy:
        "Kuwala kwambiri kwa manja, lilime kapena maso ndi maliro kungantheko kuti ndi magazi ochepa chifukwa cha malaria. Mwana akufuna magazi ku mankhwala.",
      treatments: [],
      adviceEn: "Refer to facility for blood count and treatment.",
      adviceNy: "Tumiza ku mankhwala kuti azayesedwe magazi.",
      findings,
    });
  }

  /* ---- 9. Fever / malaria ---- */
  if (fever) {
    findings.push(
      `fever temp=${temperatureC ?? "reported"} test=${malariaTest ?? "not_done"} available=${testAvailable ?? false}`,
    );

    if (malariaTest === "POSITIVE") {
      if (hasAny(symptoms, new Set(["UNCONSCIOUS", "CONVULSIONS"])).length > 0) {
        return build({
          code: "SEVERE_MALARIA",
          labelEn: "Severe malaria — refer",
          labelNy: "Malaria yoopsa — tumiza",
          severity: "EMERGENCY",
          refer: true,
          referUrgency: "EMERGENCY",
          reasonEn: "Positive malaria test with unconsciousness or convulsions.",
          reasonNy: "Malaria yowona ndi kugwa kapena kukoroma.",
          explainEn:
            "Positive test plus unconsciousness or convulsions means malaria has reached the brain. This needs injectable treatment at a facility immediately.",
          explainNy:
            "Kuyesa kwabwino ndi kukoroma kumene kumene kumene kumene kumene. Ayenera mankhwala ozunza ku mankhwala.",
          treatments: [],
          adviceEn: "Emergency referral — do not delay.",
          adviceNy: "Tumiza mwadzidzi — musachedwe.",
          findings,
        });
      }
      const act = actDose(weightKg);
      return build({
        code: "MALARIA",
        labelEn: "Malaria — treat with ACT",
        labelNy: "Malaria — pezani ACT",
        severity: "ROUTINE",
        refer: false,
        referUrgency: null,
        reasonEn: "Malaria test positive, no severe signs.",
        reasonNy: "Malaria yowona, popanda zizindikiro zoopsa.",
        explainEn:
          "The test confirms malaria and there are no severe signs, so oral ACT at home is correct. Give the full 3-day course with food, and return if vomiting, convulsions or inability to drink develops.",
        explainNy:
          "Kuyesa kwatsimikizira malaria ndipo palibe zizindikiro zoopsa, choncho ACT m'mimba ndi yocheza. Pezani masiku onse 3 ndi chakudya, ndipo bwerezani ngati kupsomola kapena kupuma kwachita kwambiri.",
        treatments: [
          { code: "ACT", labelEn: "Artemether-lumefantrine (ACT)", labelNy: "ACT", doseEn: act.en, doseNy: act.ny },
          {
            code: "PARACETAMOL",
            labelEn: "Paracetamol for fever",
            labelNy: "Paracetamol kuti maliro azichita",
            doseEn: "10–15 mg/kg every 6 hours",
            doseNy: "10–15 mg/kg kwa maola 6",
          },
        ],
        adviceEn: "Complete all ACT doses even if the child feels better.",
        adviceNy: "Malizitsani ACT onse ngati mwana akukhala bwino.",
        findings,
      });
    }

    if (malariaTest === "NEGATIVE" && !testAvailable) {
      // fall through to presumptive
    }

    if (testAvailable && (malariaTest == null || malariaTest === "NOT_DONE")) {
      return build({
        code: "FEVER_NO_TEST",
        labelEn: "Fever — test for malaria first",
        labelNy: "Maliro — yesetsani malaria koyamba",
        severity: "ROUTINE",
        refer: false,
        referUrgency: null,
        reasonEn: "Fever with no danger signs and a test available but not done.",
        reasonNy: "Maliro popanda zizindikiro zoopsa ndipo kuyesa kuli koma sanachitike.",
        explainEn:
          "Malaria testing is available, so test before giving ACT. Treating every fever as malaria wastes medicine and hides other causes such as pneumonia or a viral illness.",
        explainNy:
          "Kuyesa malaria kuli kotheka, choncho yesetsani musapereke ACT. Kupatsa mankhwala kwa ali ndi maliro onse kumatha kupanga kuti mankhwala azigwiritsidwa ntchito mosafunika.",
        treatments: [
          {
            code: "RDT",
            labelEn: "Malaria RDT",
            labelNy: "Kuyesa malaria",
            doseEn: "Do the test, then treat per result",
            doseNy: "Chitani kuyesa, kenako pezani",
          },
          {
            code: "PARACETAMOL",
            labelEn: "Paracetamol for fever",
            labelNy: "Paracetamol kuti maliro azichita",
            doseEn: "10–15 mg/kg every 6 hours",
            doseNy: "10–15 mg/kg kwa maola 6",
          },
        ],
        adviceEn: "Test first. If the child cannot drink, has convulsions or becomes sleepy, refer.",
        adviceNy: "Yesetsani koyamba. Ngati mwana sakamwa, akugwa kapena akakoroma, tumizani.",
        findings,
      });
    }

    // No test available → presumptive malaria treatment (iCCM)
    const act = actDose(weightKg);
    return build({
      code: "FEVER_NO_TEST",
      labelEn: "Fever — presumptive malaria treatment",
      labelNy: "Maliro — pezani mankhwala a malaria",
      severity: "ROUTINE",
      refer: false,
      referUrgency: null,
      reasonEn: "Fever with no danger signs and no malaria test available.",
      reasonNy: "Maliro popanda zizindikiro zoopsa ndipo kuyesa malaria kulipo.",
      explainEn:
        "There is no test available, so per iCCM the child is treated for malaria presumptively. If the fever continues for more than 3 days, or breathing becomes fast, the child must be referred.",
      explainNy:
        "Palibe kuyesa, choncho pa iCCM mwana amalandira mankhwala a malaria. Ngati maliro akukhala kupita masiku 3, kapena kupuma kwachita kwambiri, ayenera kutumizidwa.",
      treatments: [
        { code: "ACT", labelEn: "Artemether-lumefantrine (ACT)", labelNy: "ACT", doseEn: act.en, doseNy: act.ny },
        {
          code: "PARACETAMOL",
          labelEn: "Paracetamol for fever",
          labelNy: "Paracetamol kuti maliro azichita",
          doseEn: "10–15 mg/kg every 6 hours",
          doseNy: "10–15 mg/kg kwa maola 6",
        },
      ],
      adviceEn: "Give ACT with food. Return if fever lasts past 3 days or breathing becomes fast.",
      adviceNy: "Pezani ACT ndi chakudya. Bwerezani ngati maliro akupita masiku 3.",
      findings,
    });
  }

  /* ---- 10. Malnutrition (moderate) ---- */
  if (moderateMuac) {
    findings.push(`MUAC=${muacMm} (moderate)`);
    return build({
      code: "MODERATE_MALNUTRITION",
      labelEn: "Moderate malnutrition — treat",
      labelNy: "Njala yaying'ono — pezani mankhwala",
      severity: "ROUTINE",
      refer: false,
      referUrgency: null,
      reasonEn: `MUAC ${muacMm} mm is between ${MUAC_SEVERE}–${MUAC_MODERATE} mm (yellow band).`,
      reasonNy: `MUAC ${muacMm} mm ili pakati pa ${MUAC_SEVERE}–${MUAC_MODERATE} mm.`,
      explainEn:
        "The arm circumference is in the yellow band. The child needs extra food (CSB+) and a check-up every 1–2 weeks. Refer if MUAC falls below 115mm, swelling appears, or the child stops eating.",
      explainNy:
        "Chifuwa cha mofananira chili m'thali la mtundu wobiriwira. Mwana akufuna chakudya chowonjezera ndipo azayesedwa masiku 14–28. Tumizani ngati MUAC yatsika kuposa 115mm.",
      treatments: [
        {
          code: "CSB",
          labelEn: "Ready-to-use supplementary food (CSB+)",
          labelNy: "Chakudya chowonjezera (CSB+)",
          doseEn: "1 sachet twice daily for 2 weeks",
          doseNy: "1 sachet kawiri pa tsiku kwa masiku 14",
        },
        {
          code: "VITA_A",
          labelEn: "Vitamin A if due",
          labelNy: "Vitamin A ngati yikuyenera",
          doseEn: "As per immunisation schedule",
          doseNy: "Malinga ndi tshelelo la ulembo",
        },
      ],
      adviceEn: "Weigh/MUAC again in 1–2 weeks. Refer if MUAC drops below 115mm.",
      adviceNy: "Yerekezenso MUAC pa masiku 14–28. Tumizani ngati MUAC yatsika kuposa 115mm.",
      findings,
    });
  }

  /* ---- 11. Nothing found ---- */
  if (symptoms.length === 0 && dangerSigns.length === 0) {
    findings.push("no symptoms or danger signs reported");
    return build({
      code: "NO_ILLNESS_FOUND",
      labelEn: "No illness signs found",
      labelNy: "Palibe zizindikiro zodwala",
      severity: "SELF_CARE",
      refer: false,
      referUrgency: null,
      reasonEn: "No symptoms or danger signs were reported at this visit.",
      reasonNy: "Palibe zizindikiro zodwala zomwe zanenedwa pa ulendo uwu.",
      explainEn:
        "Nothing abnormal was found today. Continue routine growth monitoring, immunisation and household visits. Ask the caregiver to return immediately if the child develops fever, fast breathing, diarrhoea or becomes unusually sleepy.",
      explainNy:
        "Palibe cholakwika chapezeka lero. Pititsani kuwunika kukula, ulembo, ndi ziyero za nyumba. Bwerezani nthawi yomweyo ngati mwana akalandira maliro, kupuma mwachangu, kapena kutsegula.",
      treatments: [],
      adviceEn: "Routine follow-up. Return immediately if any danger sign appears.",
      adviceNy: "Kutsata kwachabe. Bwerezani nthawi yomweyo ngati chizindikiro chilichonse cha zoopsa chikuwoneka.",
      findings,
    });
  }

  /* ---- 12. Other illness ---- */
  findings.push(`unclassified symptoms: ${symptoms.join(", ") || "none"}`);
  const detail = symptoms.map(symptomLabel).filter(Boolean).join(", ");
  return build({
    code: "OTHER_ILLNESS",
    labelEn: "Other illness — assess and treat",
    labelNy: "Njala ina — yesetsani ndipo pezani",
    severity: "ROUTINE",
    refer: generalDanger.length > 0 || severeMuac || respDanger.length > 0,
    referUrgency: generalDanger.length > 0 ? "EMERGENCY" : null,
    reasonEn: detail ? `Reported: ${detail}.` : "Symptoms present that are outside the iCCM branches.",
    reasonNy: detail ? `Ananena: ${detail}.` : "Pali zizindizi zilizonse.",
    explainEn:
      "The reported signs do not match a standard iCCM branch. Examine the child, treat symptomatically (fluids, paracetamol for fever, continue feeding) and refer if any danger sign appears.",
    explainNy:
      "Zizindikiro zomwe zanenedwa sizikugwirizana ndi gawo la iCCM. Yesetsani mwana, pezani mankhwala malinga ndi zizindikiro, ndipo tumizani ngati chizindikiro chilichonse cha zoopsa chiwoneka.",
    treatments: [
      {
        code: "SUPPORTIVE",
        labelEn: "Fluids, paracetamol for fever, continue feeding",
        labelNy: "Madzi, paracetamol kuti maliro azichita, pititsani kudya",
        doseEn: "As needed",
        doseNy: "Mofanana ndi kufunika",
      },
    ],
    adviceEn: "Reassess today. Refer immediately if danger signs develop.",
    adviceNy: "Yesetsanso lero. Tumizani nthawi yomweyo ngati zizindikiro zoopsa zikuwoneka.",
    findings,
  });
}

/* ---------------------------------------------------------------- utilities */

function orsZinc(weightKg: number | null | undefined): TreatmentLine[] {
  const z = zincDose(weightKg);
  return [
    {
      code: "ORS",
      labelEn: "Oral rehydration salts (ORS)",
      labelNy: "Mankhwala otsitsira madzi (ORS)",
      doseEn: "After every loose stool — 50ml after each stool",
      doseNy: "Pambuyo pa kutsegula kalikonse — 50ml",
    },
    {
      code: "ZINC",
      labelEn: "Zinc",
      labelNy: "Zinc",
      doseEn: z.en,
      doseNy: z.ny,
    },
  ];
}

interface BuildArgs {
  code: ClassificationCode;
  labelEn: string;
  labelNy: string;
  severity: TriageSeverity;
  refer: boolean;
  referUrgency: "EMERGENCY" | "URGENT" | null;
  reasonEn: string;
  reasonNy: string;
  explainEn: string;
  explainNy?: string;
  treatments: TreatmentLine[];
  adviceEn: string;
  adviceNy: string;
  findings: string[];
  dangerSignsFound?: string[];
}

function build(a: BuildArgs): TriageResult {
  return {
    code: a.code,
    labelEn: a.labelEn,
    labelNy: a.labelNy,
    severity: a.severity,
    refer: a.refer,
    referUrgency: a.referUrgency,
    reasonEn: a.reasonEn,
    reasonNy: a.reasonNy,
    explainEn: a.explainEn,
    explainNy: a.explainNy ?? a.explainEn,
    treatments: a.treatments,
    adviceEn: a.adviceEn,
    adviceNy: a.adviceNy,
    dangerSignsFound: a.dangerSignsFound ?? [],
    findings: a.findings,
  };
}

function labelOf(code: string): string {
  return DANGER_LABELS[code] ?? code;
}
function labelNyOf(code: string): string {
  return DANGER_LABELS_NY[code] ?? code;
}
function symptomLabel(code: string): string {
  return SYMPTOM_LABELS[code] ?? code;
}

const DANGER_LABELS: Record<string, string> = {
  UNABLE_DRINK: "unable to drink or breastfeed",
  VOMITS_ALL: "vomits everything",
  CONVULSIONS: "convulsions",
  LETHARGIC: "lethargic or unconscious",
  CHEST_INDRAWING: "chest indrawing",
  STRIDOR: "stridor when calm",
  SEVERE_MUAC: "MUAC below 115mm",
};

const DANGER_LABELS_NY: Record<string, string> = {
  UNABLE_DRINK: "sachimwa kumwa",
  VOMITS_ALL: "kupsomola zonse",
  CONVULSIONS: "kugwa",
  LETHARGIC: "wakoroma",
  CHEST_INDRAWING: "mkanda ukuingira",
  STRIDOR: "mawu ozunza",
  SEVERE_MUAC: "MUAC yofiira",
};

const SYMPTOM_LABELS: Record<string, string> = {
  FEVER: "fever",
  COUGH: "cough",
  DIARRHOEA: "diarrhoea",
  VOMITING: "vomiting",
  RASH: "rash",
  BREATHLESS: "difficulty breathing",
  CONVULSIONS: "convulsions",
  SWELLING: "swollen limbs",
  EYE_DISCHARGE: "eye discharge",
  EARACHE: "ear pain",
  JAUNDICE: "yellow eyes/skin",
  MALNUTRITION: "malnutrition signs",
  HEADACHE: "headache",
  ABDO_PAIN: "abdominal pain",
  UNCONSCIOUS: "unconscious",
};

/** Severity rank — used to merge multiple findings into the worst one. */
export function severityRank(s: TriageSeverity): number {
  return SEVERITY_ORDER[s];
}

export { ageBand };
