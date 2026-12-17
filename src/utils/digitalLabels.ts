import type { DigitalProductDetails } from '../types';

type Lang = string;

const DURATION: Record<DigitalProductDetails['duration'], { fr: string; ar: string }> = {
  Lifetime: { fr: 'À vie', ar: 'مدى الحياة' },
  '1 Year': { fr: '1 an', ar: 'سنة واحدة' },
  '2 Years': { fr: '2 ans', ar: 'سنتان' },
  '3 Years': { fr: '3 ans', ar: '3 سنوات' },
  Monthly: { fr: 'Mensuel', ar: 'شهري' },
};

const LICENSE: Record<DigitalProductDetails['licenseType'], { fr: string; ar: string }> = {
  Retail: { fr: 'Retail', ar: 'ترخيص Retail' },
  OEM: { fr: 'OEM', ar: 'ترخيص OEM' },
  Volume: { fr: 'Volume', ar: 'ترخيص Volume' },
  Subscription: { fr: 'Abonnement', ar: 'اشتراك' },
};

export function durationLabel(value: string | undefined, language: Lang): string {
  if (!value) return '';
  const entry = DURATION[value as DigitalProductDetails['duration']];
  if (!entry) return value;
  return language === 'ar' ? entry.ar : entry.fr;
}

export function licenseTypeLabel(value: string | undefined, language: Lang): string {
  if (!value) return '';
  const entry = LICENSE[value as DigitalProductDetails['licenseType']];
  if (!entry) return value;
  return language === 'ar' ? entry.ar : entry.fr;
}

export function devicesLabel(count: number | undefined, language: Lang): string {
  const n = Number(count) || 1;
  return language === 'ar' ? `الأجهزة: ${n}` : `Appareils : ${n} Poste(s)`;
}
