import type { PronunciationErrorClass } from "@tilawa/core";

/**
 * Pronunciation classes reported by Tilawa's Pronunciation Mode. Kept in one
 * place so the live app and the calibration tool label them identically.
 */
export const PRONUNCIATION_CLASSES = [
  "short_vowel",
  "consonant_h_ha",
  "consonant_ain_hamza",
  "consonant_sad_sin",
  "consonant_dad_dal",
  "consonant_ta_ta",
  "consonant_qaf_kaf",
  "consonant_dhal_zay",
  "consonant_tha_sin",
  "missing_shadda",
  "madd_natural",
  "tafkheem",
  "ghunna",
  "qalqalah",
] as const satisfies readonly PronunciationErrorClass[];

export type PronunciationClass = (typeof PRONUNCIATION_CLASSES)[number];

export const PRONUNCIATION_LABELS: Record<PronunciationClass, string> = {
  short_vowel: "حركة قصيرة",
  consonant_h_ha: "خلط الهاء والحاء",
  consonant_ain_hamza: "خلط العين والهمزة",
  consonant_sad_sin: "خلط الصاد والسين",
  consonant_dad_dal: "خلط الضاد والدال",
  consonant_ta_ta: "خلط الطاء والتاء",
  consonant_qaf_kaf: "خلط القاف والكاف",
  consonant_dhal_zay: "خلط الذال والزاي",
  consonant_tha_sin: "خلط الثاء والسين",
  missing_shadda: "شدة ناقصة",
  madd_natural: "تقصير المد",
  tafkheem: "تفخيم/ترقيق",
  ghunna: "غنة",
  qalqalah: "قلقلة",
};

export const PRONUNCIATION_GROUPS: Array<{
  title: string;
  classes: PronunciationClass[];
}> = [
  {
    title: "المخارج",
    classes: [
      "consonant_h_ha",
      "consonant_ain_hamza",
      "consonant_sad_sin",
      "consonant_dad_dal",
      "consonant_ta_ta",
      "consonant_qaf_kaf",
      "consonant_dhal_zay",
      "consonant_tha_sin",
    ],
  },
  {
    title: "الحركات والشدة",
    classes: ["short_vowel", "missing_shadda"],
  },
  {
    title: "المدود",
    classes: ["madd_natural"],
  },
  {
    title: "أحكام التجويد",
    classes: ["tafkheem", "ghunna", "qalqalah"],
  },
];

export function isPronunciationClass(value: string): value is PronunciationClass {
  return (PRONUNCIATION_CLASSES as readonly string[]).includes(value);
}

const VALUE_LABELS: Record<string, string> = {
  mofakham: "مفخّم",
  moraqaq: "مرقّق",
  kubra: "كبرى",
  sughra: "صغرى",
};

/** Arabic label for the engine's `expected` / `observed` values. */
export function pronunciationValueLabel(value: string | undefined): string {
  if (!value) return "—";
  return VALUE_LABELS[value] ?? value;
}

export type TajweedTone = "makhraj" | "vowel" | "madd" | "tajweed";

/** Visual group used for badges; all tones stay outside the red hifz palette. */
export function tajweedTone(errorClass: PronunciationClass): TajweedTone {
  if (errorClass.startsWith("consonant_")) return "makhraj";
  if (errorClass === "short_vowel" || errorClass === "missing_shadda") return "vowel";
  if (errorClass === "madd_natural") return "madd";
  return "tajweed";
}
