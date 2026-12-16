interface Language {
  code: string;
  name: string;
}

export const LANGUAGES: Language[] = [
  { code: "ar", name: "Arabic" },
  { code: "bn", name: "Bengali" },
  { code: "bg", name: "Bulgarian" },
  { code: "zh-cn", name: "Chinese (Simplified)" },
  { code: "hr", name: "Croatian" },
  { code: "cs", name: "Czech" },
  { code: "da", name: "Danish" },
  { code: "nl", name: "Dutch" },
  { code: "en", name: "English" },
  { code: "fi", name: "Finnish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "el", name: "Greek" },
  { code: "he", name: "Hebrew" },
  { code: "hi", name: "Hindi" },
  { code: "hu", name: "Hungarian" },
  { code: "id", name: "Indonesian" },
  { code: "it", name: "Italian" },
  { code: "ja", name: "Japanese" },
  { code: "kn", name: "Kannada" },
  { code: "ko", name: "Korean" },
  { code: "lt", name: "Lithuanian" },
  { code: "mr", name: "Marathi" },
  { code: "no", name: "Norwegian" },
  { code: "pl", name: "Polish" },
  { code: "pt", name: "Portuguese" },
  { code: "ro", name: "Romanian" },
  { code: "ru", name: "Russian" },
  { code: "sk", name: "Slovak" },
  { code: "sl", name: "Slovenian" },
  { code: "es", name: "Spanish" },
  { code: "ta", name: "Tamil" },
  { code: "te", name: "Telugu" },
  { code: "th", name: "Thai" },
  { code: "tr", name: "Turkish" },
  { code: "uk", name: "Ukrainian" },
  { code: "vi", name: "Vietnamese" },
];

export const getLanguageName = (code: string) =>
  LANGUAGES.find((language) => language.code === code)?.name ?? code;

// Shared by the popup's selects: square, a visible border (3:1), one chevron.
export const selectClassName =
  "w-full cursor-pointer appearance-none border border-neutral-500 bg-white bg-[url('data:image/svg+xml;charset=UTF-8,%3csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27%23171717%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3e%3cpolyline%20points=%276,9%2012,15%2018,9%27%3e%3c/polyline%3e%3c/svg%3e')] bg-position-[right_10px_center] bg-size-[14px] bg-no-repeat py-2 pl-3 pr-8 text-xs text-neutral-900 transition-colors hover:border-neutral-900 disabled:cursor-wait disabled:bg-neutral-100 disabled:text-neutral-500";

const LanguageSelector = ({
  selectedLanguage,
  recentTargetLanguages,
  handleLanguageChange,
  isLanguageLoading,
  describedBy,
}: {
  selectedLanguage: string;
  recentTargetLanguages: string[];
  handleLanguageChange: (langCode: string) => void;
  isLanguageLoading: boolean;
  describedBy?: string;
}) => {
  const option = (lang: Language) => (
    <option key={lang.code} value={lang.code}>
      {lang.name}
    </option>
  );
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="languageSelect" className="text-xs font-medium text-neutral-600">
        Translate to
      </label>
      <select
        id="languageSelect"
        className={selectClassName}
        value={selectedLanguage}
        onChange={(e) => handleLanguageChange(e.target.value)}
        disabled={isLanguageLoading}
        aria-busy={isLanguageLoading}
        aria-describedby={describedBy}
      >
        {recentTargetLanguages.length > 0 && (
          <optgroup label="Recent">
            {LANGUAGES.filter((lang) => recentTargetLanguages.includes(lang.code)).map(option)}
          </optgroup>
        )}
        <optgroup label="All languages">
          {LANGUAGES.filter((lang) => !recentTargetLanguages.includes(lang.code)).map(option)}
        </optgroup>
      </select>
    </div>
  );
};

export default LanguageSelector;
