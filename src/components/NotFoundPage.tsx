import React from 'react';
import { Frown } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface NotFoundPageProps {
  kind: 'product' | 'page';
  onGoHome: () => void;
}

/** Shown when an address does not match any page or product of the store. */
export const NotFoundPage: React.FC<NotFoundPageProps> = ({ kind, onGoHome }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const title =
    kind === 'product'
      ? isAr ? 'المنتج غير موجود' : 'Produit introuvable'
      : isAr ? 'الصفحة غير موجودة' : 'Page introuvable';
  const message =
    kind === 'product'
      ? isAr
        ? 'ربما تم تحديث رابط هذا المنتج أو لم يعد متوفراً في الكتالوج الحالي.'
        : "Ce produit n'est plus disponible ou son adresse a changé."
      : isAr
        ? 'هذا الرابط غير صحيح أو لم يعد موجودًا في المتجر.'
        : "Cette adresse n'existe pas ou n'est plus disponible sur la boutique.";

  return (
    <div className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-20 flex items-center justify-center">
      <div className="w-full bg-[#091122] rounded-3xl border border-blue-900/40 p-10 text-center space-y-4 shadow-xl">
        <div className="w-16 h-16 rounded-2xl bg-blue-950/60 border border-blue-900/50 flex items-center justify-center mx-auto text-slate-400">
          <Frown className="w-8 h-8" />
        </div>
        <p className="text-4xl font-black text-cyan-400 font-mono" aria-hidden="true">404</p>
        <h1 className="text-xl font-black text-white">{title}</h1>
        <p className="text-xs sm:text-sm text-slate-400">{message}</p>
        <a
          href="/"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            onGoHome();
          }}
          className="inline-block px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white font-bold text-xs sm:text-sm transition-all cursor-pointer"
        >
          {isAr ? 'العودة إلى الصفحة الرئيسية' : "Retour à l'accueil"}
        </a>
      </div>
    </div>
  );
};
