import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import mr from './mr.json';
import hi from './hi.json';
import en from './en.json';

const STORAGE_KEY = 'mandimind_lang';

const savedLang =
  typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null;

const initialLang =
  savedLang === 'mr' || savedLang === 'hi' || savedLang === 'en' ? savedLang : 'mr';

void i18n.use(initReactI18next).init({
  resources: {
    mr: { translation: mr },
    hi: { translation: hi },
    en: { translation: en },
  },
  lng: initialLang,
  fallbackLng: 'mr',
  interpolation: {
    escapeValue: false,
  },
});

if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLang;
}

i18n.on('languageChanged', (lng) => {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, lng);
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lng;
  }
});

export default i18n;
