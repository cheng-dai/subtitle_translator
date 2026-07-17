interface Language {
  code: string;
  name: string;
  flag: string;
}

export const LANGUAGES: Language[] = [
  { code: "ar", name: "Arabic", flag: "🇸🇦" },
  { code: "bn", name: "Bengali", flag: "🇧🇩" },
  { code: "bg", name: "Bulgarian", flag: "🇧🇬" },
  { code: "zh-cn", name: "Chinese (Simplified)", flag: "🇨🇳" },
  { code: "hr", name: "Croatian", flag: "🇭🇷" },
  { code: "cs", name: "Czech", flag: "🇨🇿" },
  { code: "da", name: "Danish", flag: "🇩🇰" },
  { code: "nl", name: "Dutch", flag: "🇳🇱" },
  { code: "en", name: "English", flag: "🇺🇸" },
  { code: "fi", name: "Finnish", flag: "🇫🇮" },
  { code: "fr", name: "French", flag: "🇫🇷" },
  { code: "de", name: "German", flag: "🇩🇪" },
  { code: "el", name: "Greek", flag: "🇬🇷" },
  { code: "he", name: "Hebrew", flag: "🇮🇱" },
  { code: "hi", name: "Hindi", flag: "🇮🇳" },
  { code: "hu", name: "Hungarian", flag: "🇭🇺" },
  { code: "id", name: "Indonesian", flag: "🇮🇩" },
  { code: "it", name: "Italian", flag: "🇮🇹" },
  { code: "ja", name: "Japanese", flag: "🇯🇵" },
  { code: "kn", name: "Kannada", flag: "🇮🇳" },
  { code: "ko", name: "Korean", flag: "🇰🇷" },
  { code: "lt", name: "Lithuanian", flag: "🇱🇹" },
  { code: "mr", name: "Marathi", flag: "🇮🇳" },
  { code: "no", name: "Norwegian", flag: "🇳🇴" },
  { code: "pl", name: "Polish", flag: "🇵🇱" },
  { code: "pt", name: "Portuguese", flag: "🇵🇹" },
  { code: "ro", name: "Romanian", flag: "🇷🇴" },
  { code: "ru", name: "Russian", flag: "🇷🇺" },
  { code: "sk", name: "Slovak", flag: "🇸🇰" },
  { code: "sl", name: "Slovenian", flag: "🇸🇮" },
  { code: "es", name: "Spanish", flag: "🇪🇸" },
  { code: "ta", name: "Tamil", flag: "🇮🇳" },
  { code: "te", name: "Telugu", flag: "🇮🇳" },
  { code: "th", name: "Thai", flag: "🇹🇭" },
  { code: "tr", name: "Turkish", flag: "🇹🇷" },
  { code: "uk", name: "Ukrainian", flag: "🇺🇦" },
  { code: "vi", name: "Vietnamese", flag: "🇻🇳" },
];

export const getLanguageName = (code: string) =>
  LANGUAGES.find((language) => language.code === code)?.name ?? code;

const LanguageSelector = ({
  selectedLanguage,
  recentTargetLanguages,
  handleLanguageChange,
  isLanguageLoading,
}: {
  selectedLanguage: string;
  recentTargetLanguages: string[];
  handleLanguageChange: (langCode: string) => void;
  isLanguageLoading: boolean;
}) => {
  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor="languageSelect"
        className="text-xs font-medium text-slate-600"
      >
        Translate to
      </label>
      <div className="relative">
        <select
          id="languageSelect"
          className="w-full cursor-pointer appearance-none rounded-md border border-stone-300 bg-white bg-[url('data:image/svg+xml;charset=UTF-8,%3csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%2024%2024%27%20fill=%27none%27%20stroke=%27%23334155%27%20stroke-width=%272%27%20stroke-linecap=%27round%27%20stroke-linejoin=%27round%27%3e%3cpolyline%20points=%276,9%2012,15%2018,9%27%3e%3c/polyline%3e%3c/svg%3e')] bg-position-[right_10px_center] bg-size-[14px] bg-no-repeat py-2 pl-3 pr-8 text-xs text-slate-900 transition-colors hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300 disabled:cursor-not-allowed disabled:bg-stone-100 disabled:text-slate-500"
          value={selectedLanguage}
          onChange={(e) => handleLanguageChange(e.target.value)}
          disabled={isLanguageLoading}
        >
          {recentTargetLanguages.length > 0 && (
            <optgroup label="Recent Languages">
              {LANGUAGES.filter((lang) =>
                recentTargetLanguages.includes(lang.code)
              ).map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.flag} {lang.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="All Languages">
            {LANGUAGES.filter(
              (lang) => !recentTargetLanguages.includes(lang.code)
            ).map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.flag} {lang.name}
              </option>
            ))}
          </optgroup>
        </select>
        {isLanguageLoading && (
          <div className="absolute top-1/2 right-3 -translate-y-1/2">
            <div className="w-4 h-4 border-2 border-stone-200 border-t-slate-700 rounded-full animate-spin"></div>
          </div>
        )}
      </div>
    </div>
  );
};

export default LanguageSelector;
