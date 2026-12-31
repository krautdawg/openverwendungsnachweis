import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isUiLang, type UiLang } from '../../shared/lang.ts';
import { api } from '../lib/api.ts';
import { agents } from './catalog/agents.ts';
import { core } from './catalog/core.ts';
import { shell } from './catalog/shell.ts';
import { budget } from './catalog/vn/budget.ts';
import { vn } from './catalog/vn/common.ts';
import { grants } from './catalog/vn/grants.ts';
import { importTexts } from './catalog/vn/import.ts';
import { proof } from './catalog/vn/proof.ts';
import { receipts } from './catalog/vn/receipts.ts';
import { webExtension } from '../extensions.ts';

/**
 * Interface language of the whole app (decision D15, docs/decisions.md). Product-neutral
 * (chassis) apart from the list of catalog files. German is the source; English falls back to German per key.
 * Capture screens keep their own seven languages (src/web/i18n, CaptureScope) and are not touched by this.
 */

const DE = { ...core.de, ...shell.de, ...agents.de, ...vn.de, ...grants.de, ...receipts.de, ...importTexts.de, ...proof.de, ...budget.de };
const EN: Record<string, string> = { ...core.en, ...shell.en, ...agents.en, ...vn.en, ...grants.en, ...receipts.en, ...importTexts.en, ...proof.en, ...budget.en, ...webExtension.texts.en };
// A fork's texts (extensions.ts) are looked up but not typed: its keys are cast to TextKey.
const DE_ALL: Record<string, string> = { ...DE, ...webExtension.texts.de };
export type TextKey = keyof typeof DE;
export type Tx = (key: TextKey, vars?: Record<string, string | number>) => string;

/** The text of a key in a language; `{name}` placeholders are filled from vars. */
export function text(lang: UiLang, key: TextKey, vars?: Record<string, string | number>) {
  const t = (lang === 'en' ? EN[key] : undefined) ?? DE_ALL[key] ?? key;
  return vars ? t.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : t;
}

interface LangState { lang: UiLang; setLang: (lang: UiLang) => Promise<void> }
const LangContext = createContext<LangState>({ lang: 'de', setLang: async () => undefined });

/**
 * Provides the language: the account's choice, else the server's answer for this visitor (cookie, host default).
 * Switching stores it through PUT /language (cookie, and the account when signed in) and updates the cached answers.
 */
export function UiLangProvider({ initial, children }: { initial: UiLang | null | undefined; children: ReactNode }) {
  const qc = useQueryClient();
  const [chosen, setChosen] = useState<UiLang | null>(null);
  const lang: UiLang = chosen ?? (isUiLang(initial) ? initial : 'de');
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const setLang = useCallback(async (next: UiLang) => {
    setChosen(next);
    await api('/language', { method: 'PUT', body: { language: next } }).catch(() => undefined);
    qc.setQueryData(['me'], (me: { uiLanguage?: UiLang | null } | null | undefined) => (me ? { ...me, uiLanguage: next } : me));
    qc.setQueryData(['config'], (c: { language?: UiLang } | undefined) => (c ? { ...c, language: next } : c));
    // Server texts in the instance answer (demo accounts, legal links) follow the new cookie.
    void qc.invalidateQueries({ queryKey: ['config'] });
  }, [qc]);
  const value = useMemo(() => ({ lang, setLang }), [lang, setLang]);
  return createElement(LangContext.Provider, { value }, children);
}

/** The current language and the way to change it. */
export const useUiLang = () => useContext(LangContext);

/** `tx(key, vars)` in the current interface language. */
export function useText(): Tx {
  const { lang } = useUiLang();
  return useCallback((key: TextKey, vars?: Record<string, string | number>) => text(lang, key, vars), [lang]);
}
