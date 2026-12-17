/**
 * Локализация. Новый язык = новый файл в src/locales (типизирован по ru.ts) + строка в resources.
 */
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "../locales/en";
import ru from "../locales/ru";

export const SUPPORTED_LOCALES = ["ru", "en"] as const;

void i18n.use(initReactI18next).init({
  resources: { ru: { translation: ru }, en: { translation: en } },
  lng: "ru",
  fallbackLng: "ru",
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function setLocale(l: string) {
  const lng = (SUPPORTED_LOCALES as readonly string[]).includes(l) ? l : "ru";
  if (i18n.language !== lng) void i18n.changeLanguage(lng);
  document.documentElement.lang = lng;
}

export default i18n;
