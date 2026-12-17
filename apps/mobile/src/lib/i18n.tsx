import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { getLocales } from 'expo-localization';
import { dictionaries, type Strings } from './strings';
import type { Locale } from './format';
import { getPref, setPref } from './storage';

type Ctx = { t: Strings; locale: Locale; setLocale: (l: Locale) => void };
const I18n = createContext<Ctx>({ t: dictionaries.en, locale: 'en', setLocale: () => {} });

export function deviceLocale(): Locale {
  try { return getLocales()[0]?.languageCode === 'es' ? 'es' : 'en'; } catch { return 'en'; }
}

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setL] = useState<Locale>(deviceLocale());
  useEffect(() => { getPref<Locale | null>('locale', null).then(l => { if (l) setL(l); }); }, []);
  const value = useMemo(() => ({ t: dictionaries[locale], locale, setLocale: (l: Locale) => { setL(l); setPref('locale', l); } }), [locale]);
  return <I18n.Provider value={value}>{children}</I18n.Provider>;
}
export const useI18n = () => useContext(I18n);
