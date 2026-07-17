declare global {
  type TranslatorAvailability = "available" | "downloadable" | "unavailable";

  interface TranslatorInstance {
    translate(text: string): Promise<string>;
  }

  interface TranslatorConstructor {
    availability(options: {
      sourceLanguage: string;
      targetLanguage: string;
    }): Promise<TranslatorAvailability>;
    create(options: {
      sourceLanguage: string;
      targetLanguage: string;
      monitor?: (monitor: EventTarget) => void;
    }): Promise<TranslatorInstance>;
  }

  const Translator: TranslatorConstructor;
}

export {};
