/**
 * Offline protocol explanations for every iCCM classification the mobile
 * algorithm can produce.
 *
 * This is the "Why this classification?" answer that a CHW asks at the
 * bedside. It is stored locally rather than generated per request so it
 * still works on a district server with no outbound internet, and so the
 * wording cannot drift between users the way an LLM's would.
 *
 * All entries are bilingual (en / ny = Chichewa) and keyed by the exact
 * `code` values emitted by mobile/src/triage/iccm.ts.
 */

const DISCLAIMER = {
  en: "Decision support only. It does not replace clinical judgement or a clinician's order. Confirm the assessment with the caregiver and refer if the child's condition worsens.",
  ny: "Thandizo la decision chokha. Sisintha kuganiza kwa mantha a kaysero kapena lamulo la kaysero. Tsimikizani kuyesedwa ndi kusamalira mwana, tumizani ngati mwana akuvutika kwambiri.",
};

const SOURCES = [
  "WHO/UNICEF iCCM (2022)",
  "Malawi IMNCI guidelines",
  "Malawi Essential Health Package",
];

/** @type {Record<string, Record<string, {en: string, ny: string}>>} */
export const PROTOCOL_EXPLANATIONS = {
  NEONATAL_ILLNESS: {
    title: {
      en: "Possible serious neonatal illness",
      ny: "Kuwala kwa matenda aakulu a mchinde",
    },
    summary: {
      en: "This is a newborn (0–59 days old) with at least one sign of serious illness: not feeding well, convulsions, fast or difficult breathing, fever, low temperature, or a bulging soft spot.",
      ny: "Mwana watsopano (siku 0–59) ali ndi chizindikiro chimodzi chofunika kwambiri: sakumwa bwino, kugogoda, kupuma kapena kuvutika kutentha, kutentha, kutentha kochepa, kapena mtuwo wakula.",
    },
    why: {
      en: "A newborn this young cannot fight infection the way an older child can, so any of these signs can become fatal within hours. The algorithm puts neonates in their own branch because the danger threshold is much lower.",
      ny: "Mwana watsopano ali ndi imbe yochepa kuti athane ndi matenda monga mwana wamkulu, chifukwa chizindikiro chilichonse chingapite m'mawa mwa mantha. Pulogalamuyi ikuyika ana a tsopano m'gawo losiyana chifukwa chizindikiro choyipa ndi chochepa.",
    },
    action: {
      en: "Refer to the district hospital today. Keep the baby warm, encourage breastfeeding every 2 hours, and check the temperature every 4 hours while waiting for transport.",
      ny: "Tumizani ku chipatala cha dziko lino lero. Bwerezani mwana kutentha, akhye maziwa a mkazi nthawi zonse za maola 2, ndipo onani kutentha pa maola 4 mukuyembekezera uswa.",
    },
    warning: {
      en: "If the baby stops feeding, has a seizure, or becomes unresponsive — go now, do not wait for the next visit.",
      ny: "Ngati mwana wasima kumwa, akugogoda, kapena sadziwa kanthu — pitani tsopano, musaminyalire kudzera kwa kachitidwe kenakake.",
    },
  },

  GENERAL_DANGER_SIGNS: {
    title: {
      en: "General danger signs — emergency",
      ny: "Zizindikiro zoyipa — poyamba",
    },
    summary: {
      en: "The child is unable to drink or breastfeed, is vomiting everything, has had a convulsion, or is unusually sleepy or unconscious.",
      ny: "Mwana sakumwa kapena kumwa maziwa, akapanga zonse, akugogoda, kapena ali pansi thanzi kapena sadziwa kanthu.",
    },
    why: {
      en: "The iCCM danger signs are deliberately sensitive: each one alone predicts a high risk of death or severe illness, so the algorithm stops here instead of continuing through the milder branches.",
      ny: "Zizindikiro zoyipa za iCCM zimachitika kuti ziwone bwino: chimodzi chokha chikutsutsa kufa kapena matenda akulu, chifukwa pulogalamuyi imayima pano osapita m'magawo ochepa.",
    },
    action: {
      en: "Refer urgently, same day. If breathing is fast or difficult, give the first dose of antibiotics before transport and start oxygen if available.",
      ny: "Tumizani mosatewa, lero. Ngati kupuma kwakuchepa kapena kukuvuta, pezani mankhwala olimbitsa magazi oyamba musanayende ndipo yambitsani mpweya ngati ulipo.",
    },
    warning: {
      en: "Never send a child with a danger sign home to 'watch and wait'.",
      ny: "Musatume mwana ali ndi chizindikiro choyipa kwanu kuti 'muwone'",
    },
  },

  SEVERE_PNEUMONIA: {
    title: { en: "Severe pneumonia", ny: "Bwalo laakulu" },
    summary: {
      en: "Fast or difficult breathing with chest indrawing, stridor at rest, nasal flaring, or central cyanosis — plus at least one general danger sign or very severe classification.",
      ny: "Kupuma kapena kuvutika kupuma ndi kugwira mkati, kukhala chonchi kwa mkati, kupuma kwa kumwazi, kapena kufala kwa mkati — ndi chizindikiro choyipa chilichonse.",
    },
    why: {
      en: "These are signs that the lungs are failing to exchange oxygen. This is a hospital-level emergency, not something that oral antibiotics at home can fix.",
      ny: "Zizindikirozi zikutanthauza kuti mapapo salowa mpweya bwino. Ndi poyamba kwachipatala, si mankhwala a pakwawa angakwanitse.",
    },
    action: {
      en: "Refer to hospital immediately. Give the first dose of injectable antibiotics now, keep the child upright, give oxygen if available, and do not delay for transport.",
      ny: "Tumizani ku chipatala nthawi yomweyo. Pezani mankhwala olimbitsa magazi oyamba tsopano, kwezani mwana, pezani mpweya ngati ulipo, musaminyalire uswa.",
    },
    warning: {
      en: "If the child stops breathing or becomes unconscious, start bag-and-mask ventilation and continue resuscitation during transport.",
      ny: "Ngati mwana adzima kupuma kapena adzima thanzi, yambitsani kupopera mpweya ndipo pitilizani pa uswa.",
    },
  },

  PNEUMONIA: {
    title: { en: "Pneumonia", ny: "Bwalo" },
    summary: {
      en: "Fast breathing for the child's age with chest indrawing, but no general danger signs.",
      ny: "Kupuma mwachangu pa zaka za mwana ndi kugwira mkati, koma palibe chizindikiro choyipa.",
    },
    why: {
      en: "Counting breaths for a full minute is the single most useful measurement in iCCM: fast breathing with indrawing is how pneumonia is confirmed without a chest X-ray.",
      ny: "Kuwona kupuma pa mphindi imodzi ndi kuyerekeza kofunika kwambiri pa iCCM: kupuma mwachangu ndi kugwira mkati ndi momwe bwalo limaoneka popanda X-ray.",
    },
    action: {
      en: "Give oral amoxicillin for 5 days at weight-based dosing, plus paracetamol for fever. Review in 2 days; refer if not improving or if chest indrawing returns.",
      ny: "Pezani amoxicillin pa m'mimba kwa masiku 5 malinga ndi kulemera, ndipo paracetamol ngati kutentha. Bwererani pa masiku 2; tumizani ngati sikusintha.",
    },
    warning: {
      en: "Refer immediately if breathing becomes difficult, the child stops feeding, or any danger sign appears.",
      ny: "Tumizani nthawi yomweyo ngati kupuma kwakuvuta, mwana akasiya kumwa, kapena chizindikiro choyipa chilipo.",
    },
  },

  COUGH_COLD: {
    title: { en: "Cough or cold", ny: "Kutsokomola kapena kuthekera" },
    summary: {
      en: "Cough or runny nose with normal breathing for age and no danger signs.",
      ny: "Kutsokomola kapena kuthekera ndi kupuma kwapakati pa zaka ndi palibe chizindikiro choyipa.",
    },
    why: {
      en: "Most childhood coughs are viral. With normal breathing and no danger signs, antibiotics would add risk without benefit — the algorithm classifies this as a cold rather than pneumonia.",
      ny: "Kutsokomola kwa ana kwambiri ndi kwa virusi. Ndikupuma kwapakati ndi palibe chizindikiro choyipa, mankhwala olimbitsa magazi sangathandize — pulogalamuyi imatcha ichi kuthekera osati bwalo.",
    },
    action: {
      en: "No antibiotics. Supportive care: keep the child warm, offer fluids often, breastfeed more frequently, and use saline nose drops if blocked.",
      ny: "Palibe mankhwala olimbitsa magazi. Thandizo: bwerezani mwana kutentha, pezani madzi nthawi zonse, amwetseni pang'ono pang'ono, ndipo gwiritsitsani madzi a salt ngati akuzikwa.",
    },
    warning: {
      en: "Come back if breathing gets fast or difficult, fever lasts more than 2 days, or the child stops feeding.",
      ny: "Bwererani ngati kupuma kwakuchepa, kutentha kusakatheka masiku 2, kapena mwana akasiya kumwa.",
    },
  },

  SEVERE_MALNUTRITION: {
    title: { en: "Severe acute malnutrition", ny: "Kulemera kochepa kwa akulu" },
    summary: {
      en: "MUAC below 115 mm, visible severe wasting, bilateral pitting oedema, or weight-for-height below −3 Z-score.",
      ny: "MUAC ndiyo kuwira 115 mm, kuwoneka kochepa kwambiri, kuwira kwa magazi mbiri, kapena kulemera osati bwino kwambiri.",
    },
    why: {
      en: "At this level the immune system is already compromised, and any infection — even a simple diarrhoea — can become fatal quickly. The algorithm treats this as an emergency in its own right.",
      ny: "Pamene chigogozero chitetezo chikuchepa, matenda alionse — pochitika kwa chifuwa — angapite m'mawa mwachangu. Pulogalamuyi imaona ichi ngati poyamba.",
    },
    action: {
      en: "Start therapeutic feeding (RUTF / Ready-to-Use Therapeutic Food) and refer to the stabilisation centre. Check blood glucose, give vitamin A, treat malaria and deworm, and screen for TB.",
      ny: "Yambitsani kudya mankhwala (RUTF) ndipo tumizani ku chipatala choyamba. Onani magazi, pezani vitamin A, chizani matenda a malungo ndipo chotsani madzi.",
    },
    warning: {
      en: "If the child is lethargic, unable to drink, or has hypoglycaemia or hypothermia — this is a medical emergency; treat before transport.",
      ny: "Ngati mwana ali pansi thanzi, sakumwa, kapena ali ndi magazi ochepa kapena kutentha kochepa — poyamba; chizani musanayende.",
    },
  },

  MODERATE_MALNUTRITION: {
    title: { en: "Moderate acute malnutrition", ny: "Kulemera kochepa pakati" },
    summary: {
      en: "MUAC between 115 and 125 mm, or weight-for-height between −2 and −3 Z-score, with no complications.",
      ny: "MUAC pakati pa 115 ndi 125 mm, kapena kulemera pakati pa −2 ndi −3 Z-score, popanda mavuto.",
    },
    why: {
      en: "Moderate malnutrition is the stage where the child can still be recovered at community level, but only with a supervised feeding plan — it is the window before severe malnutrition sets in.",
      ny: "Kulemera kochepa pakati ndi mphetso yomwe mwana angathe kubwezeredwa kwanu, koma ndi chidwi cha chakudya — ndi nthawi yotsutsa kulemera kochepa kwambiri.",
    },
    action: {
      en: "Enrol in a supplementary feeding programme (CSB++ twice daily for 2–3 months), give vitamin A and deworm, and review monthly with MUAC re-measured each time.",
      ny: "Yikani mu chidwi cha chakudya (CSB++ masiku onse awiri kwa masiku 2–3), pezani vitamin A ndipo chotsani madzi, ndipo bwererani patsuku ndi MUAC.",
    },
    warning: {
      en: "Refer if MUAC falls below 115 mm, the child develops oedema, or appetite is poor.",
      ny: "Tumizani ngati MUAC yakuwira 115 mm, mwana akugwira magazi, kapena sakudya bwino.",
    },
  },

  DYSENTERY: {
    title: { en: "Dysentery (blood in stool)", ny: "Mkodzo ndi magazi" },
    summary: {
      en: "Bloody stools with or without fever, without signs of severe dehydration.",
      ny: "Mkodzo ndi magazi ndi kapena popanda kutentha, popanda chizindikiro chakukhota kwambiri.",
    },
    why: {
      en: "Blood in the stool means the gut lining is invaded — this is not ordinary diarrhoea and it needs antibiotics, unlike watery diarrhoea.",
      ny: "Magazi m'mkodzo kutanthauza kuti matumbo ali ndi matenda — ichi si mkodzo wamba ndipo ikufuna mankhwala olimbitsa magazi, osati mkodzo wamadzi.",
    },
    action: {
      en: "Give the first dose of antibiotics (ciprofloxacin or azithromycin per protocol) plus zinc for 10–14 days and continued feeding. ORS for any dehydration.",
      ny: "Pezani mankhwala olimbitsa magazi oyamba (ciprofloxacin kapena azithromycin) ndi zinc kwa masiku 10–14 ndipo pitilizani kudya. ORS ngati ali ndi kuchepa kwamadzi.",
    },
    warning: {
      en: "Refer if the child is unable to drink, has blood in stool with danger signs, or does not improve after 2 days of antibiotics.",
      ny: "Tumizani ngati mwana sakumwa, akudya magazi ndi zizindikiro zoyipa, kapena sakusintha masiku 2.",
    },
  },

  SEVERE_DEHYDRATION: {
    title: { en: "Severe dehydration", ny: "Kuchepa kwamadzi kwaakulu" },
    summary: {
      en: "Lethargic or unconscious, sunken eyes, skin pinch goes back very slowly, unable to drink or drinking poorly.",
      ny: "Ali pansi thanzi kapena sadziwa, maso akugwa, thupi likadzaza pang'ono, sakumwa kapena akumwa pang'ono.",
    },
    why: {
      en: "These are the signs of circulatory failure from fluid loss. Oral rehydration is not enough at this stage — the child needs intravenous fluids in a facility.",
      ny: "Zizindikirozi ndi za kugwa magazi chifukwa cha kuchepa kwamadzi. Kumwa madzi kwa m'mimba sikukwanira — mwana akufuna madzi a m'magazi mu chipatala.",
    },
    action: {
      en: "Refer urgently for IV fluids. Give ORS by slow sips every few minutes on the way if the child can swallow, and continue breastfeeding.",
      ny: "Tumizani mosatewa kuti apatsidwe madzi a m'magazi. Pezani ORS pang'ono pang'ono pa nthawi zonse ngati mwana angamwe, ndipo pitilizani kumwa maziwa.",
    },
    warning: {
      en: "Do not give large volumes of plain water — it worsens electrolyte imbalance.",
      ny: "Musapatseni madzi ochulukirapo — amavulaza madzi a thupi.",
    },
  },

  DIARRHOEA_WITH_DEHYDRATION: {
    title: { en: "Diarrhoea with some dehydration", ny: "Mkodzo ndi kuchepa kwamadzi" },
    summary: {
      en: "Three or more loose stools a day with restlessness, sunken eyes, thirsty but drinking, or skin pinch going back slowly.",
      ny: "Mkodzo wochulukira masiku atatu ndi kudzuka, maso akugwa, akudya madzi, kapena thupi likadzaza pang'ono.",
    },
    why: {
      en: "The child has lost fluid but can still rehydrate by mouth. The classification determines how much oral solution to give over the next 4 hours.",
      ny: "Mwana wataya madzi koma akhoza kubwezera madzi m'mimba. Chiwirikizo chimatsitsa kuti madzi ambiri azipatsidwe mumaola anayi akubvomereka.",
    },
    action: {
      en: "Plan A/B oral rehydration: 50–100 ml ORS per kg over 4 hours for some dehydration, plus zinc for 10–14 days. Continue feeding and breastfeeding.",
      ny: "Gwiritsani ntchito ORS: 50–100 ml pa kg mumaola anayi, ndi zinc kwa masiku 10–14. Pitilizani kudya ndi kumwa maziwa.",
    },
    warning: {
      en: "Refer if vomiting prevents ORS intake, the child cannot drink, or there is no improvement after 4 hours.",
      ny: "Tumizani ngati kuchoka kukuletsa kumwa ORS, mwana sakumwa, kapena palibe kusintha mumaola anayi.",
    },
  },

  DIARRHOEA_NO_DEHYDRATION: {
    title: { en: "Diarrhoea without dehydration", ny: "Mkodzo popanda kuchepa kwamadzi" },
    summary: {
      en: "Loose stools without the signs of dehydration.",
      ny: "Mkodzo wosadetsa popanda chizindikiro cha kuchepa kwamadzi.",
    },
    why: {
      en: "Most childhood diarrhoea resolves on its own; the danger is dehydration, not the infection itself. Treatment therefore focuses on replacing fluid, not on antibiotics.",
      ny: "Mkodzo wambiri wa ana umatha wokha, choyipa ndi kuchepa kwamadzi osati matendayo. Chifukwa chake chizindikiro ndi kubwezera madzi osati mankhwala olimbitsa magazi.",
    },
    action: {
      en: "ORS after every loose stool, zinc for 10–14 days, continue feeding, and avoid anti-diarrhoeal drugs and unnecessary antibiotics.",
      ny: "ORS pambuyo pa mkodzo uliwonse, zinc kwa masiku 10–14, pitilizani kudya, ndipo tsitsani mankhwala a mkodzo osafunika.",
    },
    warning: {
      en: "Come back immediately if stools become bloody, the child becomes lethargic, or drinking stops.",
      ny: "Bwererani nthawi yomweyo ngati mkodzo ukakhala ndi magazi, mwana akadzima, kapena akasiya kumwa.",
    },
  },

  SEVERE_ANAEMIA: {
    title: { en: "Severe anaemia", ny: "Magazi ochepa kwaakulu" },
    summary: {
      en: "Pallor of the palms, soles or conjunctiva with a danger sign, or severe pallor with respiratory distress.",
      ny: "Kuwoneka koyera kwa manja, magulu kapena maso ndi chizindikiro choyipa, kapena koyera kwambiri ndi kuvutika kupuma.",
    },
    why: {
      en: "Severe anaemia means the blood can no longer carry enough oxygen. This is a transfusion-level emergency and also a marker of malaria or chronic parasitism.",
      ny: "Magazi ochepa kwaakulu kutanthauza kuti magazi salowa mpweya okwanira. Ndi poyamba yofuna magazi ndipo imasonyeza malungo kapena madzi.",
    },
    action: {
      en: "Refer for blood transfusion. Treat malaria if positive, give iron and folate for 3 months, deworm, and investigate for persistent causes.",
      ny: "Tumizani kuti apatsidwe magazi. Chizani malungo ngati ali positive, pezani iron ndi folate kwa masiku 3, chotsani madzi, ndipo fufuzani chifukwa.",
    },
    warning: {
      en: "If there is heart failure or altered consciousness, refer as an emergency with pre-transfusion measures started.",
      ny: "Ngati moyo wakuvuta kapena ali pansi thanzi, tumizani ngati poyamba ndipo yambitsani magazi.",
    },
  },

  SEVERE_MALARIA: {
    title: { en: "Severe malaria", ny: "Malungo aakulu" },
    summary: {
      en: "Positive RDT or blood slide with impaired consciousness, convulsions, respiratory distress, severe pallor, or repeated vomiting.",
      ny: "RDT positive kapena magazi ndi kugona, kugogoda, kuvutika kupuma, koyera kwambiri, kapena kuchoka kwambiri.",
    },
    why: {
      en: "Cerebral malaria and severe malarial anaemia kill within hours. Oral treatment is not absorbed reliably when a child is this sick — parenteral treatment is required.",
      ny: "Malungo a ubongo ndi magazi ochepa amatha mumaola. Mankhwala a m'mimba sazitheka bwino pamene mwana ali chonchi — mafuta a m'magazi ndi ofunika.",
    },
    action: {
      en: "Refer immediately for injectable artesunate. Give rectal artesunate as pre-referral treatment if IV access is not available, keep warm, and monitor blood glucose.",
      ny: "Tumizani nthawi yomweyo kuti apatsidwe artesunate. Pezani artesunate m'matumbo ngati magazi asapatsidwe, bwerezani kutentha, onani magazi.",
    },
    warning: {
      en: "A child with severe malaria must reach a hospital within 6 hours.",
      ny: "Mwana wokhala ndi malungo aakulu afika ku chipatala mwa maola 6.",
    },
  },

  MALARIA: {
    title: { en: "Malaria (uncomplicated)", ny: "Malungo (osavuta)" },
    summary: {
      en: "Positive RDT or blood slide with fever but no signs of severe disease.",
      ny: "RDT positive kapena magazi ndi kutentha koma popanda zizindikiro zoyipa.",
    },
    why: {
      en: "In Malawi most fever is malaria, so a positive test plus fever is treated as malaria even without a confirmed slide — the algorithm treats both confirmed and probable cases.",
      ny: "Mu Malawi kutentha kwambiri ndi malungo, chifukwa RDT positive ndi kutentha kumachitika ngati malungo — pulogalamuyi imachiza onse.",
    },
    action: {
      en: "ACT (artemether-lumefantrine) weight-based for 3 days, plus paracetamol for fever. Give the first dose under observation and teach the caregiver the remaining doses.",
      ny: "ACT (artemether-lumefantrine) malinga ndi kulemera kwa masiku 3, ndi paracetamol. Pezani oyamba pamaso pa kaysero ndipo phunzitsani kusamalira.",
    },
    warning: {
      en: "Return immediately if fever persists beyond 48 hours, the child refuses food, or any danger sign appears.",
      ny: "Bwererani nthawi yomweyo ngati kutentha kusakatheka maola 48, mwana akakana kudya, kapena chizindikiro choyipa chilipo.",
    },
  },

  FEVER_NO_TEST: {
    title: { en: "Fever without a malaria test", ny: "Kutentha popanda kuyesa malungo" },
    summary: {
      en: "Fever with no RDT available or no test performed, and no signs of severe disease.",
      ny: "Kutentha popanda RDT kapena kuyesa, ndipo popanda zizindikiro zoyipa.",
    },
    why: {
      en: "Without a test the algorithm cannot confirm malaria, so it treats presumptively while also covering other causes of fever (pneumonia, UTI, measles). Giving nothing would miss dangerous cases.",
      ny: "Popanda kuyesa pulogalamuyi sangathe kutsimikiza malungo, chifukwa imachiza malinga ndi zomwe zikuwoneka ndipo imaphatikizira matenda ena (bwalo, UTI, matenda a kudzala).",
    },
    action: {
      en: "Give the first dose of ACT as presumptive malaria treatment, check for other causes (cough, diarrhoea, urinary symptoms), and test at the next opportunity.",
      ny: "Peza ACT monga chizindikiro cha malungo, funsani matenda ena (kutsokomola, mkodzo, matenda a mkodzo), ndipo yesani nthawi yotsatira.",
    },
    warning: {
      en: "Refer if the child cannot drink, has a convulsion, is lethargic, or the fever does not settle with paracetamol.",
      ny: "Tumizani ngati mwana sakumwa, akugogoda, ali pansi thanzi, kapena kutentha kusakatheka.",
    },
  },

  NO_ILLNESS_FOUND: {
    title: { en: "No illness found", ny: "Palibe matenda" },
    summary: {
      en: "The child has none of the symptoms screened for and all danger signs are absent.",
      ny: "Mwana ali ndi zizindikiro zilizonse zoyipa ndipo zizindikiro zoyipa zilizonse palipo.",
    },
    why: {
      en: "A negative screen is a real finding, not an empty one — it is what lets the CHW stop and send the child home safely instead of over-treating.",
      ny: "Kuyesa koyipa ndi chowonadi, sichosavuta — ndi chomwe chimalola CHW kuyima ndi kutuma mwana kwanu mosatewa osachiza zambiri.",
    },
    action: {
      en: "Give routine advice: continue breastfeeding, wash hands, sleep under a mosquito net, and return if fever, cough, diarrhoea or not feeding develops.",
      ny: "Pezani malinga a nthawi zonse: pitilizani kumwa maziwa, tsukulani manja, tsikani mabatani, ndipo bwererani ngati kutentha, kutsokomola, mkodzo kapena kusakumwa zikachitika.",
    },
    warning: {
      en: "Reassess if the caregiver reports any change — do not rely on a single screen if the child looks unwell.",
      ny: "Bwererani ngati kusamalira kukuwonetsa kusintha — musalole kuyesa kodziwika ngati mwana ali chonchi.",
    },
  },

  OTHER_ILLNESS: {
    title: { en: "Other illness — assess and treat", ny: "Matenda ena — yezani ndipo chizani" },
    summary: {
      en: "The child has symptoms that do not fit any of the iCCM protocol branches, so a clinical assessment is required rather than an algorithmic answer.",
      ny: "Mwana ali ndi zizindikiro zosakwana magawo a iCCM, chifukwa kuyesa kwa kaysero ndi kofunika.",
    },
    why: {
      en: "The algorithm only classifies what it is designed to detect. When nothing matches, it says so explicitly instead of forcing an incorrect label onto the child.",
      ny: "Pulogalamuyi imawunikira chomwe idapangidwa kuwona. Pomwe palibe chosanjikiza, imawuza mosatewa osapanga chizindikiro cholakwika.",
    },
    action: {
      en: "Perform a full head-to-toe assessment, check immunisation and nutrition status, and treat or refer according to what you find.",
      ny: "Yezani thupi lonse, onani upitirizo wa mankhwala ndi chakudya, ndipo chizani kapena tumizani malinga ndi zomwe mwapeza.",
    },
    warning: {
      en: "Refer if you cannot identify the cause, if the child is deteriorating, or if any danger sign appears during assessment.",
      ny: "Tumizani ngati mungasamvetsere chifukwa, mwana akakula, kapena chizindikiro choyipa chilipo.",
    },
  },
};

/** Every classification code the mobile algorithm can emit. */
export const knownCodes = () => Object.keys(PROTOCOL_EXPLANATIONS);

/**
 * @param {string} code
 * @returns {(typeof PROTOCOL_EXPLANATIONS)[string] | null}
 */
export const getProtocolExplanation = (code) => {
  if (!code || typeof code !== "string") return null;
  return PROTOCOL_EXPLANATIONS[code.trim().toUpperCase()] ?? null;
};

export const PROTOCOL_DISCLAIMER = DISCLAIMER;
export const PROTOCOL_SOURCES = SOURCES;
