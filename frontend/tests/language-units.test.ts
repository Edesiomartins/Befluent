import { describe, expect, it } from "vitest";
import { countLanguageUnits } from "@/lib/language-units";

describe("contagem oficial de texto", () => {
  it("reproduz os mesmos exemplos do backend", () => {
    expect(countLanguageUnits("don't stop", "en").count).toBe(2);
    expect(countLanguageUnits("well-known writer", "en").count).toBe(2);
    expect(countLanguageUnits("l'école", "fr").count).toBe(1);
    expect(countLanguageUnits("d'accordo", "it").count).toBe(1);
    expect(countLanguageUnits("Donaudampfschifffahrt", "de").count).toBe(1);
    expect(countLanguageUnits("私は学生です", "ja")).toEqual({
      count: 6,
      unit: "characters",
      unitLabel: "caracteres",
    });
    expect(countLanguageUnits("我是学生", "zh-CN").count).toBe(4);
    expect(countLanguageUnits("hello", "ja").count).toBe(0);
    expect(countLanguageUnits("Dominus vobiscum", "la")).toMatchObject({
      count: 2,
      unit: "words",
      unitLabel: "palavras",
    });
  });
});
