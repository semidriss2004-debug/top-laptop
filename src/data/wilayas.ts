import type { Wilaya } from '../types';
import { INITIAL_69_WILAYAS } from './wilayas69.ts';

export const ALGERIA_WILAYAS: Wilaya[] = INITIAL_69_WILAYAS;

/** Towns the shop's first list wrongly gave a wilaya number (65, 67 and 69). */
const NOT_A_WILAYA: Record<string, number> = {
  'el eulma': 19,
  debila: 39,
  'khemis miliana': 44,
};

/** "61 - Ksar Chellala" -> "ksar chellala" */
function plainName(name: unknown): string {
  return String(name ?? '')
    .replace(/^\s*\d+\s*-\s*/, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^boussaada$/, 'bou saada')
    .trim();
}

/**
 * The official number of a wilaya picked in an older list. The first list numbered
 * 59 to 69 wrongly, so there the name decides; numbers 1 to 58 never changed.
 */
export function officialWilayaCode(code: number, nameFr?: unknown): number {
  if (code < 59) return code;
  const name = plainName(nameFr);
  if (!name) return code;
  if (NOT_A_WILAYA[name]) return NOT_A_WILAYA[name];
  return INITIAL_69_WILAYAS.find((w) => w.code > 58 && plainName(w.nameFr) === name)?.code ?? code;
}

/**
 * The official list with the on/off choices of a saved one. Browsers and the store
 * may still hold a copy of the first list, with its wrong names and numbers.
 */
export function withOfficialWilayas(saved: unknown): Wilaya[] {
  if (!Array.isArray(saved)) return INITIAL_69_WILAYAS;
  const inactive = new Set<number>();
  for (const w of saved) {
    if (!w || w.isActive !== false || NOT_A_WILAYA[plainName(w.nameFr)]) continue;
    inactive.add(officialWilayaCode(Number(w.code), w.nameFr));
  }
  return INITIAL_69_WILAYAS.map((w) => (inactive.has(w.code) ? { ...w, isActive: false } : w));
}
