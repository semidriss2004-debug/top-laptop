import React, { useState } from 'react';
import { MessageCircle, RotateCcw } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useStore } from '../context/StoreContext';
import { getEffectiveSiteConfig } from '../config/siteConfig';
import { buildWhatsAppUrl } from '../utils/contactLinks';
import { trackContact } from '../utils/metaPixel';

const RETRY_LIMIT_MS = 15000;

interface CatalogueUnavailableProps {
  /** What the visitor was opening: one product, or the shop's product list. */
  kind: 'product' | 'catalogue';
  onRetry: () => Promise<void>;
}

/** Shown when the store data could not be loaded; the products may well exist. */
export const CatalogueUnavailable: React.FC<CatalogueUnavailableProps> = ({ kind, onRetry }) => {
  const { language } = useLanguage();
  const { settings } = useStore();
  const [isRetrying, setIsRetrying] = useState(false);
  const isAr = language === 'ar';

  const title =
    kind === 'product'
      ? isAr ? 'تعذّر تحميل المنتج' : "Le produit n'a pas pu être chargé"
      : isAr ? 'تعذّر تحميل المنتجات' : "Les produits n'ont pas pu être chargés";

  const whatsappHref = buildWhatsAppUrl(
    getEffectiveSiteConfig(settings).whatsappNumber,
    isAr
      ? 'السلام عليكم، لم تظهر لي المنتجات في الموقع. أود الاستفسار عن:'
      : "Bonjour, les produits ne s'affichent pas sur le site. Je souhaite me renseigner sur :"
  );

  const retry = async () => {
    setIsRetrying(true);
    // A request that never answers must not leave the button disabled.
    await Promise.race([
      onRetry().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, RETRY_LIMIT_MS)),
    ]);
    setIsRetrying(false);
  };

  return (
    <div className="flex-1 max-w-xl w-full mx-auto px-5 sm:px-6 py-16 sm:py-24">
      <h1 className="text-[1.75rem] sm:text-4xl font-extrabold text-white leading-[1.3] text-balance">{title}</h1>
      <p className="mt-3 text-base text-slate-300 leading-relaxed">
        {isAr
          ? 'تحقق من اتصالك بالإنترنت ثم أعد المحاولة، أو اسألنا مباشرة عبر واتساب.'
          : 'Vérifiez votre connexion internet puis réessayez, ou écrivez-nous directement sur WhatsApp.'}
      </p>
      <div className="mt-7 flex flex-col sm:flex-row gap-3">
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackContact('whatsapp', title)}
          className="min-h-14 px-6 rounded-sm bg-[#D7F274] hover:bg-[#E4FF9A] text-[#191A17] font-extrabold flex items-center justify-center gap-2.5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D7F274]"
        >
          <MessageCircle className="w-5 h-5" />
          {isAr ? 'اسألنا عبر واتساب' : 'Écrire sur WhatsApp'}
        </a>
        <button
          type="button"
          onClick={retry}
          disabled={isRetrying}
          className="min-h-14 px-6 rounded-sm border border-white/30 hover:border-white disabled:opacity-60 text-white font-bold flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:cursor-default focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D7F274]"
        >
          <RotateCcw className={`w-5 h-5 ${isRetrying ? 'animate-spin' : ''}`} />
          {isRetrying
            ? isAr ? 'جارٍ التحميل…' : 'Chargement…'
            : isAr ? 'إعادة المحاولة' : 'Réessayer'}
        </button>
      </div>
    </div>
  );
};
