"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import "./settings.css";
import { localizeError } from "./i18n-errors";

type Locale = "zh" | "en";
type Preferences = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (zh: string, en: string) => string;
  openSettings: () => void;
  errorText: (error: unknown, fallback?: string) => string;
};
const LocaleContext = createContext<Preferences | null>(null);
const languageKey = "verbo.ui.language";

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, select] = useState<Locale>("zh");
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useEffect(() => {
    function restore() {
      try {
        select(localStorage.getItem(languageKey) === "en" ? "en" : "zh");
      } catch { /* Keep the session preference when storage is unavailable. */ }
    }
    function onStorage(event: StorageEvent) {
      if (event.key === languageKey || event.key === null) restore();
    }
    restore();
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  useEffect(() => { document.documentElement.lang = locale === "zh" ? "zh-CN" : "en"; }, [locale]);

  const setLocale = useCallback((language: Locale) => {
    select(language);
    try { localStorage.setItem(languageKey, language); } catch { /* The current session still updates. */ }
  }, []);
  const openSettings = useCallback(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  const t = useCallback((zh: string, en: string) => locale === "en" ? en : zh, [locale]);
  const errorText = useCallback((error: unknown, fallback?: string) => localizeError(locale,error,fallback), [locale]);
  const value = useMemo(() => ({ locale, setLocale, openSettings, t, errorText }), [locale, setLocale, openSettings, t, errorText]);

  return <LocaleContext.Provider value={value}>
    {children}
    <dialog ref={dialog} className="studio-settings" aria-labelledby={heading}
      onKeyDown={event => event.stopPropagation()}
      onClick={event => { if (event.target === dialog.current) dialog.current.close(); }}>
      <div className="studio-settings-content">
        <div className="studio-settings-heading">
          <h2 id={heading}>{t("设置", "Settings")}</h2>
          <button type="button" className="studio-settings-close" onClick={() => dialog.current?.close()}
            aria-label={t("关闭设置", "Close settings")}><img src="/flows/close.svg" alt="" width="16" height="16"/></button>
        </div>
        <fieldset className="studio-languages">
          <legend>{t("界面语言", "Interface language")}</legend>
          {([["zh", "简体中文"], ["en", "English"]] as const).map(([key, name]) =>
            <label key={key} lang={key === "zh" ? "zh-CN" : "en"}>
              <input type="radio" name={heading + "-language"} checked={key === locale} onChange={() => setLocale(key)}/>
              <span>{name}</span>
            </label>)}
        </fieldset>
      </div>
    </dialog>
  </LocaleContext.Provider>;
}

export function useLocale() {
  const value = useContext(LocaleContext);
  if (!value) throw Error("LocaleProvider is required");
  return value;
}

export function SettingsButton() {
  const {t, openSettings} = useLocale();
  const title = t("设置", "Settings");
  return <button type="button" className="studio-settings-button" onClick={openSettings}
    aria-haspopup="dialog" aria-label={title} title={title}>
    <img src="/panels/settings.svg" width="17" height="17" alt=""/>
  </button>;
}
