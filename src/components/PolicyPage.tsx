import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import { POLICIES, POLICIES_CONFIRMED, type PolicyId } from '../data/policies';

/** Returns, terms of sale or privacy page. */
export const PolicyPage: React.FC<{ policy: PolicyId }> = ({ policy }) => {
  const { language } = useLanguage();
  const text = POLICIES[policy][language];

  return (
    <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-10 space-y-6">
      {!POLICIES_CONFIRMED && (
        <p className="p-4 rounded-2xl bg-amber-950/40 border border-amber-500/50 text-sm font-bold text-amber-100">
          {language === 'ar'
            ? 'مسودة تحتاج تأكيد صاحب المتجر قبل اعتمادها.'
            : 'Brouillon : à confirmer par le propriétaire de la boutique.'}
        </p>
      )}
      <h1 className="text-2xl sm:text-3xl font-black text-white">{text.title}</h1>
      {text.sections.map((section) => (
        <section key={section.heading} className="space-y-2">
          <h2 className="text-lg font-extrabold text-cyan-300">{section.heading}</h2>
          {section.body.map((paragraph) => (
            <p key={paragraph} className="text-sm sm:text-base leading-relaxed text-slate-200">
              {paragraph}
            </p>
          ))}
        </section>
      ))}
    </main>
  );
};
