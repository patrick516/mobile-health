import test from "node:test";
import assert from "node:assert/strict";
import {
  runTriage,
  fastBreathingThreshold,
  MUAC_SEVERE,
  MUAC_MODERATE,
} from "./iccm.ts";

const base = {
  ageMonths: 24,
  weightKg: 12,
  symptoms: [] as string[],
  dangerSigns: [] as string[],
};

/* ------------------------------------------------------------- thresholds */

test("fast-breathing thresholds follow IMNCI age bands", () => {
  assert.equal(fastBreathingThreshold(1), 60);
  assert.equal(fastBreathingThreshold(5), 50);
  assert.equal(fastBreathingThreshold(11), 50);
  assert.equal(fastBreathingThreshold(12), 40);
  assert.equal(fastBreathingThreshold(59), 40);
});

/* --------------------------------------------------------------- neonates */

test("any illness in a baby under 2 months is an emergency referral", () => {
  const r = runTriage({ ...base, ageMonths: 1, symptoms: ["FEVER"] });
  assert.equal(r.code, "NEONATAL_ILLNESS");
  assert.equal(r.severity, "EMERGENCY");
  assert.equal(r.refer, true);
  assert.equal(r.referUrgency, "EMERGENCY");
});

test("a healthy neonate with no signs is not flagged", () => {
  const r = runTriage({ ...base, ageMonths: 1 });
  assert.equal(r.code, "NO_ILLNESS_FOUND");
  assert.equal(r.refer, false);
});

/* ---------------------------------------------------------- danger signs */

test("any general danger sign triggers emergency referral", () => {
  for (const ds of ["UNABLE_DRINK", "VOMITS_ALL", "CONVULSIONS", "LETHARGIC"]) {
    const r = runTriage({ ...base, dangerSigns: [ds] });
    assert.equal(r.code, "GENERAL_DANGER_SIGNS", `${ds} should be emergency`);
    assert.equal(r.severity, "EMERGENCY");
    assert.equal(r.refer, true);
  }
});

test("chest indrawing is severe pneumonia even without a breath count", () => {
  const r = runTriage({ ...base, symptoms: ["COUGH"], dangerSigns: ["CHEST_INDRAWING"] });
  assert.equal(r.code, "SEVERE_PNEUMONIA");
  assert.equal(r.referUrgency, "EMERGENCY");
});

test("stridor when calm is severe pneumonia", () => {
  const r = runTriage({ ...base, symptoms: ["BREATHLESS"], dangerSigns: ["STRIDOR"] });
  assert.equal(r.code, "SEVERE_PNEUMONIA");
});

/* ------------------------------------------------------------- pneumonia */

test("fast breathing without chest indrawing = pneumonia treated at home", () => {
  const r = runTriage({
    ...base,
    ageMonths: 24,
    symptoms: ["COUGH"],
    respiratoryRate: 48, // >= 40 for a 24-month-old
  });
  assert.equal(r.code, "PNEUMONIA");
  assert.equal(r.refer, false);
  assert.equal(r.severity, "URGENT");
  assert.ok(r.treatments.some((t) => t.code === "AMOXICILLIN"));
});

test("breathing below threshold = cough/cold, explicitly no antibiotics", () => {
  const r = runTriage({
    ...base,
    ageMonths: 24,
    symptoms: ["COUGH"],
    respiratoryRate: 30,
  });
  assert.equal(r.code, "COUGH_COLD");
  assert.equal(r.refer, false);
  assert.equal(r.severity, "SELF_CARE");
  assert.ok(!r.treatments.some((t) => t.code === "AMOXICILLIN"));
});

test("infant threshold is 50, not 40", () => {
  const r = runTriage({
    ...base,
    ageMonths: 6,
    weightKg: 7,
    symptoms: ["COUGH"],
    respiratoryRate: 46, // >= 40 but < 50 → not fast for a 6-month-old
  });
  assert.equal(r.code, "COUGH_COLD");

  const fast = runTriage({
    ...base,
    ageMonths: 6,
    weightKg: 7,
    symptoms: ["COUGH"],
    respiratoryRate: 52,
  });
  assert.equal(fast.code, "PNEUMONIA");
});

test("cough with no breath count asks for a count instead of guessing", () => {
  const r = runTriage({ ...base, symptoms: ["COUGH"] });
  assert.equal(r.code, "COUGH_COLD");
  assert.match(r.reasonEn, /breathing count/i);
});

/* ------------------------------------------------------ malnutrition */

test("MUAC below 115 = severe, emergency referral", () => {
  const r = runTriage({ ...base, muacMm: MUAC_SEVERE - 1 });
  assert.equal(r.code, "SEVERE_MALNUTRITION");
  assert.equal(r.severity, "EMERGENCY");
  assert.equal(r.refer, true);
});

test("bilateral oedema = severe malnutrition even with normal MUAC", () => {
  const r = runTriage({ ...base, muacMm: 130, oedema: true });
  assert.equal(r.code, "SEVERE_MALNUTRITION");
});

test("MUAC 115-124 = moderate, treated at home", () => {
  const r = runTriage({ ...base, muacMm: MUAC_MODERATE - 1 });
  assert.equal(r.code, "MODERATE_MALNUTRITION");
  assert.equal(r.refer, false);
  assert.ok(r.treatments.some((t) => t.code === "CSB"));
});

test("MUAC >= 125 is normal", () => {
  const r = runTriage({ ...base, muacMm: 130 });
  assert.equal(r.code, "NO_ILLNESS_FOUND");
});

test("the SEVERE_MUAC danger sign alone still forces a referral", () => {
  const r = runTriage({ ...base, dangerSigns: ["SEVERE_MUAC"] });
  assert.equal(r.code, "SEVERE_MALNUTRITION");
  assert.equal(r.refer, true);
});

/* ------------------------------------------------------------ diarrhoea */

test("blood in stool = dysentery, referred", () => {
  const r = runTriage({ ...base, symptoms: ["DIARRHOEA"], bloodInStool: true });
  assert.equal(r.code, "DYSENTERY");
  assert.equal(r.refer, true);
});

test("severe dehydration is an emergency", () => {
  const r = runTriage({ ...base, symptoms: ["DIARRHOEA"], dehydration: "SEVERE" });
  assert.equal(r.code, "SEVERE_DEHYDRATION");
  assert.equal(r.severity, "EMERGENCY");
});

test("some dehydration is treated at home with ORS + zinc", () => {
  const r = runTriage({ ...base, symptoms: ["DIARRHOEA"], dehydration: "SOME" });
  assert.equal(r.code, "DIARRHOEA_WITH_DEHYDRATION");
  assert.equal(r.refer, false);
  const codes = r.treatments.map((t) => t.code);
  assert.ok(codes.includes("ORS"));
  assert.ok(codes.includes("ZINC"));
});

test("plain diarrhoea, no dehydration → home treatment, no referral", () => {
  const r = runTriage({ ...base, symptoms: ["DIARRHOEA"], diarrhoeaDays: 2 });
  assert.equal(r.code, "DIARRHOEA_NO_DEHYDRATION");
  assert.equal(r.refer, false);
  assert.equal(r.severity, "ROUTINE");
});

test("diarrhoea for 14+ days is persistent and referred", () => {
  const r = runTriage({ ...base, symptoms: ["DIARRHOEA"], diarrhoeaDays: 20 });
  assert.equal(r.code, "DIARRHOEA_WITH_DEHYDRATION");
  assert.equal(r.refer, true);
  assert.equal(r.referUrgency, "URGENT");
});

test("zinc dose depends on weight", () => {
  const small = runTriage({ ...base, weightKg: 8, symptoms: ["DIARRHOEA"] });
  const big = runTriage({ ...base, weightKg: 20, symptoms: ["DIARRHOEA"] });
  const zSmall = small.treatments.find((t) => t.code === "ZINC")!;
  const zBig = big.treatments.find((t) => t.code === "ZINC")!;
  assert.match(zSmall.doseEn, /^10 mg/);
  assert.match(zBig.doseEn, /^20 mg/);
});

/* ---------------------------------------------------------------- malaria */

test("positive test without severe signs → ACT at home", () => {
  const r = runTriage({ ...base, symptoms: ["FEVER"], malariaTest: "POSITIVE" });
  assert.equal(r.code, "MALARIA");
  assert.equal(r.refer, false);
  assert.ok(r.treatments.some((t) => t.code === "ACT"));
});

test("positive test with convulsions → severe malaria, emergency", () => {
  const r = runTriage({
    ...base,
    symptoms: ["FEVER", "CONVULSIONS"],
    malariaTest: "POSITIVE",
  });
  assert.equal(r.code, "SEVERE_MALARIA");
  assert.equal(r.refer, true);
  assert.equal(r.severity, "EMERGENCY");
});

test("fever with a test available but not done → test first, no ACT yet", () => {
  const r = runTriage({
    ...base,
    symptoms: ["FEVER"],
    testAvailable: true,
    malariaTest: "NOT_DONE",
  });
  assert.equal(r.code, "FEVER_NO_TEST");
  assert.ok(r.treatments.some((t) => t.code === "RDT"));
  assert.ok(!r.treatments.some((t) => t.code === "ACT"));
});

test("fever with no test available → presumptive ACT (iCCM)", () => {
  const r = runTriage({
    ...base,
    symptoms: ["FEVER"],
    testAvailable: false,
    malariaTest: null,
  });
  assert.equal(r.code, "FEVER_NO_TEST");
  assert.ok(r.treatments.some((t) => t.code === "ACT"));
});

test("ACT dosing bands follow weight", () => {
  const r = runTriage({
    ...base,
    weightKg: 6,
    symptoms: ["FEVER"],
    testAvailable: false,
  });
  const act = r.treatments.find((t) => t.code === "ACT")!;
  assert.match(act.doseEn, /1 tablet/);
});

/* --------------------------------------------------------------- anaemia */

test("pale conjunctiva with fever → severe anaemia, emergency", () => {
  const r = runTriage({ ...base, symptoms: ["FEVER"], paleConjunctiva: true, temperatureC: 39 });
  assert.equal(r.code, "SEVERE_ANAEMIA");
  assert.equal(r.refer, true);
});

/* ------------------------------------------------------------ precedence */

test("general danger signs outrank everything else", () => {
  const r = runTriage({
    ...base,
    symptoms: ["FEVER", "COUGH", "DIARRHOEA"],
    dangerSigns: ["LETHARGIC"],
    muacMm: 100,
    respiratoryRate: 70,
    bloodInStool: true,
    temperatureC: 40,
  });
  assert.equal(r.code, "GENERAL_DANGER_SIGNS");
});

test("severe malnutrition outranks diarrhoea", () => {
  const r = runTriage({
    ...base,
    symptoms: ["DIARRHOEA"],
    muacMm: 110,
    dehydration: "SOME",
  });
  assert.equal(r.code, "SEVERE_MALNUTRITION");
});

test("dysentery outranks simple diarrhoea classification", () => {
  const r = runTriage({ ...base, symptoms: ["DIARRHOEA"], bloodInStool: true, dehydration: "NONE" });
  assert.equal(r.code, "DYSENTERY");
});

/* ----------------------------------------------------------- empty / other */

test("no symptoms at all → NO_ILLNESS_FOUND, self care", () => {
  const r = runTriage(base);
  assert.equal(r.code, "NO_ILLNESS_FOUND");
  assert.equal(r.refer, false);
  assert.equal(r.severity, "SELF_CARE");
});

test("unrecognised symptoms fall back to OTHER_ILLNESS rather than silence", () => {
  const r = runTriage({ ...base, symptoms: ["EARACHE"] });
  assert.equal(r.code, "OTHER_ILLNESS");
  assert.equal(r.refer, false);
});

/* --------------------------------------------------------- explanations */

test("every classification ships a plain-language explanation in both languages", () => {
  const cases: Record<string, unknown>[] = [
    { dangerSigns: ["LETHARGIC"] },
    { symptoms: ["COUGH"], respiratoryRate: 55 },
    { symptoms: ["COUGH"], respiratoryRate: 20 },
    { symptoms: ["DIARRHOEA"], diarrhoeaDays: 3 },
    { symptoms: ["DIARRHOEA"], dehydration: "SEVERE" },
    { symptoms: ["FEVER"], malariaTest: "POSITIVE" },
    { muacMm: 110 },
    { muacMm: 120 },
    {},
  ];
  for (const c of cases) {
    const r = runTriage({ ...base, ...c } as any);
    assert.ok(r.explainEn.length > 60, `${r.code} missing explainEn`);
    assert.ok(r.explainNy.length > 20, `${r.code} missing explainNy`);
    assert.ok(r.reasonEn.length > 0, `${r.code} missing reasonEn`);
    assert.ok(r.reasonNy.length > 0, `${r.code} missing reasonNy`);
    assert.ok(r.findings.length > 0, `${r.code} produced no audit findings`);
  }
});

test("every referral result carries an urgency", () => {
  const cases = [
    { dangerSigns: ["VOMITS_ALL"] },
    { muacMm: 110 },
    { symptoms: ["DIARRHOEA"], bloodInStool: true },
    { symptoms: ["DIARRHOEA"], diarrhoeaDays: 30 },
    { ageMonths: 1, symptoms: ["FEVER"] },
  ];
  for (const c of cases) {
    const r = runTriage({ ...base, ...c } as any);
    assert.equal(r.refer, true, `${r.code} should refer`);
    assert.ok(r.referUrgency, `${r.code} must set referUrgency`);
  }
});
