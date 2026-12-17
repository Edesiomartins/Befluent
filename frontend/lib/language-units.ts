/**
 * Espelho da contagem oficial em `backend/app/services/language_units.py`.
 * O backend continua sendo a autoridade na correção; esta função só
 * mostra ao aluno a mesma unidade enquanto ele escreve.
 */

const CHARACTER_LANGUAGES = new Set(["ja", "zh-CN", "zh", "zh-TW"]);

const CHARACTER = /[\u3040-\u30ff\u31f0-\u31ff\u3400-\u9fff\uf900-\ufaff]/g;
const WORD =
  /[0-9A-Za-zÀ-ÖØ-öø-ÿĀ-žŒœß]+(?:['’-][0-9A-Za-zÀ-ÖØ-öø-ÿĀ-žŒœß]+)*/g;

export type LanguageUnitCount = {
  count: number;
  unit: "characters" | "words";
  unitLabel: string;
};

export function countLanguageUnits(
  text: string,
  languageCode: string | null | undefined,
): LanguageUnitCount {
  const cleaned = text.trim();
  const code = (languageCode ?? "").trim();
  if (CHARACTER_LANGUAGES.has(code)) {
    return {
      count: cleaned.match(CHARACTER)?.length ?? 0,
      unit: "characters",
      unitLabel: "caracteres",
    };
  }
  return {
    count: cleaned.match(WORD)?.length ?? 0,
    unit: "words",
    unitLabel: "palavras",
  };
}
