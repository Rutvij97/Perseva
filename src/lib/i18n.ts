import { productName } from "@/lib/brand";
import { en, type LocaleKey } from "@/locales";

/** The language the app's own words are in. */
export const activeLocale = (): string => "en";

/** The locale dates, times and numbers are formatted in: the system's when it is a kind of English, else plain English. */
export function intlLocale(system: string | undefined = globalThis.navigator?.language): string {
  if (!system) return "en";
  try {
    const canonical = Intl.getCanonicalLocales(system)[0];
    return canonical?.toLowerCase().split("-")[0] === "en" ? canonical : "en";
  } catch {
    return "en";
  }
}

/** The words for a line the server named by its key, or `fallback` when the key is unknown or a `{name}` has no value. */
export function tFromServer(key: string | undefined, fallback: string, params?: Record<string, string | number>): string;
export function tFromServer(key: string | undefined, fallback: string | undefined, params?: Record<string, string | number>): string | undefined;
export function tFromServer(key: string | undefined, fallback: string | undefined, params?: Record<string, string | number>): string | undefined {
  if (!key || !Object.hasOwn(en, key)) return fallback;
  const template = en[key as LocaleKey];
  const unfilled = [...template.matchAll(/\{(\w+)\}/g)].some(([, name]) => !params || !Object.hasOwn(params, name!));
  return unfilled ? fallback : t(key as LocaleKey, params);
}

/** `{app}` is the product's name as a person reads it (productName) unless `params` names it. */
export function t(key: LocaleKey, params?: Record<string, string | number>): string {
  const template = en[key];
  if (!params && !template.includes("{app}")) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    params && name in params ? String(params[name]) : name === "app" ? productName() : match,
  );
}
