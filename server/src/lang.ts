// The few texts the server writes itself: the assistant, the incidents of the metro, the names of the leagues.
let read: () => unknown = () => "";
/** The language is a setting of the house, that can change while the server runs. */
export function languageFrom(source: () => unknown) { read = source; }
export const language = (): "fr" | "en" => (/^fr/i.test(String(read() ?? "")) ? "fr" : "en");
export const tr = (en: string, fr: string) => (language() === "fr" ? fr : en);
