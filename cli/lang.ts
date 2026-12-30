type Env = Record<string, string | undefined>;

/** French or English: CADRE_LANGUAGE, else the locale of the terminal (ssh forwards it from the computer). */
export function language(env: Env = process.env): "fr" | "en" {
  return /^fr/i.test(env.CADRE_LANGUAGE || env.LC_ALL || env.LC_MESSAGES || env.LANG || "") ? "fr" : "en";
}

export const tr = (en: string, fr: string) => (language() === "fr" ? fr : en);
