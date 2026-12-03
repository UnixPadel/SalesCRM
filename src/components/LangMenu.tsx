import { LANGS, useLang } from "../i18n";
import { ChoiceMenu } from "./ChoiceMenu";

/**
 * Dil seçici: başlıkta kısa kodla ("EN"), giriş sayfasında tam yazıyla ("Language: English"). Listede dil adları
 * kendi dilinde yazılır; kullanıcı bilmediği bir dilde de kendi dilini bulur.
 */
export function LangMenu({ variant }: { variant: "bar" | "standalone" }) {
  const { t, lang, setLang } = useLang();
  const full = t("lang.label", { name: LANGS.find((l) => l.code === lang)!.name });
  const code = lang.toUpperCase();
  const bar = variant === "bar";
  return (
    <ChoiceMenu
      variant={variant}
      icon="globe"
      label={bar ? code : full}
      ariaLabel={bar ? `${full} (${code})` : undefined}
      title={bar ? full : undefined}
      listLabel={t("lang.choose")}
      options={LANGS.map((l) => ({ value: l.code, label: l.name, lang: l.code }))}
      value={lang}
      onChange={setLang}
    />
  );
}
