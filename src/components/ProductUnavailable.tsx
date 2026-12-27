import React from 'react';
import { RotateCcw } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

/** Shown when the store data could not be loaded; the product may well exist. */
export const ProductUnavailable: React.FC<{ onRetry: () => void }> = ({ onRetry }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  return (
    <div className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-20 flex items-center justify-center">
      <div className="w-full bg-[#091122] rounded-3xl border border-blue-900/40 p-10 text-center space-y-4 shadow-xl">
        <h1 className="text-xl font-black text-white">
          {isAr ? 'تأخّر تحميل المنتج' : 'Le produit tarde à se charger'}
        </h1>
        <p className="text-xs sm:text-sm text-slate-400">
          {isAr
            ? 'تحقق من اتصالك بالإنترنت ثم أعد المحاولة.'
            : 'Vérifiez votre connexion internet, puis réessayez.'}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white font-bold text-xs sm:text-sm transition-all cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          {isAr ? 'إعادة المحاولة' : 'Réessayer'}
        </button>
      </div>
    </div>
  );
};
