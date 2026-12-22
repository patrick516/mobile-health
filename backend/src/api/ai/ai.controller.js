import {
  getProtocolExplanation,
  PROTOCOL_DISCLAIMER,
  PROTOCOL_SOURCES,
} from "../../utils/protocolExplain.js";

/**
 * POST /api/ai/explain
 *
 * Answers the CHW's question "why this classification?" for a sick-child
 * triage result.
 *
 * Two sources, in order:
 *   1. `protocol` — the bilingual WHO/UNICEF iCCM + Malawi IMNCI
 *      explanations stored on the server. Always available, always
 *      identical, works with no outbound internet.
 *   2. `llm` — an optional OpenAI-compatible model that only runs when an
 *      operator has configured `LLM_API_KEY`. It is asked to elaborate on
 *      the protocol answer, never to invent one, and any failure silently
 *      falls back to (1).
 *
 * Both languages are returned in every response so the mobile app can flip
 * between English and Chichewa without a second round trip.
 */

const LLM_TIMEOUT_MS = 12000;

const LLM_SYSTEM = `You are a clinical decision-support assistant working alongside the WHO/UNICEF iCCM and Malawi IMNCI protocols for community health workers.

Rules:
- Use the protocol explanation supplied by the caller as your ground truth. Elaborate on it in plain language; never contradict it.
- Write for a community health worker with basic training, not a doctor.
- Be concrete: name the sign, the risk, and the action.
- Never change the classification, never invent a diagnosis, never change a dose.
- Keep the answer under 150 words.
- Answer in the language the caller asks for. For "ny", write Chichewa (Nyanja).`;

const askLlm = async ({ code, protocol, question, findings, lang }) => {
  const base = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);

  try {
    const user = [
      `Triage classification code: ${code}`,
      `Protocol title (en): ${protocol.title.en}`,
      `Protocol explanation (en): ${protocol.summary.en}`,
      `Why the algorithm chose it (en): ${protocol.why.en}`,
      `Recommended action (en): ${protocol.action.en}`,
      findings && findings.length
        ? `Recorded findings: ${Array.isArray(findings) ? findings.join(", ") : String(findings)}`
        : null,
      question ? `Health worker's question: ${question}` : null,
      `Reply in: ${lang === "ny" ? "Chichewa (Nyanja)" : "English"}`,
    ]
      .filter(Boolean)
      .join("\n");

    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.LLM_API_KEY}`,
      },
      body: JSON.stringify({
        model: process.env.LLM_MODEL || "gpt-4o-mini",
        temperature: 0.2,
        max_tokens: 400,
        messages: [
          { role: "system", content: LLM_SYSTEM },
          { role: "user", content: user },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) throw new Error(`LLM responded ${response.status}`);
    const data = await response.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error("LLM returned an empty completion");
    return text;
  } finally {
    clearTimeout(timer);
  }
};

// POST /api/ai/explain
export const explain = async (req, res, next) => {
  try {
    const { code, lang = "en", findings, question } = req.body || {};

    if (!code || typeof code !== "string") {
      return res.status(400).json({
        success: false,
        message: "code is required",
      });
    }

    const protocol = getProtocolExplanation(code);
    if (!protocol) {
      return res.status(404).json({
        success: false,
        message: `Unknown triage classification: ${code}`,
      });
    }

    const normalizedLang = lang === "ny" ? "ny" : "en";

    // Optional LLM elaboration. Protocol data is always returned regardless,
    // so the client has something to render even if this fails.
    let explanation = null;
    let source = "protocol";

    if (process.env.LLM_API_KEY) {
      try {
        explanation = await askLlm({
          code: code.trim().toUpperCase(),
          protocol,
          question: typeof question === "string" ? question.slice(0, 500) : null,
          findings: Array.isArray(findings)
            ? findings.map(String).slice(0, 30)
            : null,
          lang: normalizedLang,
        });
        source = "llm";
      } catch (err) {
        explanation = null;
        source = "protocol";
        console.warn(
          `[ai/explain] LLM unavailable, serving protocol text: ${err?.message || err}`,
        );
      }
    }

    return res.json({
      success: true,
      data: {
        code: code.trim().toUpperCase(),
        lang: normalizedLang,
        title: protocol.title,
        summary: protocol.summary,
        why: protocol.why,
        action: protocol.action,
        warning: protocol.warning,
        source,
        explanation,
        disclaimer: PROTOCOL_DISCLAIMER,
        sources: PROTOCOL_SOURCES,
      },
    });
  } catch (err) {
    return next(err);
  }
};
