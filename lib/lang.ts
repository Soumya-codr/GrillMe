export const LANGS = ["english", "hinglish"] as const;
export type Lang = (typeof LANGS)[number];

/** Extra instruction for the interviewer's spoken lines. JSON keys stay in English. */
export function langRule(lang: unknown): string {
  return lang === "hinglish"
    ? `\nLANGUAGE: Speak in natural Hinglish like an Indian tech interviewer: mostly English technical words,
with casual Hindi in Roman script (e.g. "Achha, toh yeh batao, tumne caching kahan lagayi thi?").
Never use Devanagari. Keep technical terms in English. JSON keys and enum values stay in English.`
    : "";
}
