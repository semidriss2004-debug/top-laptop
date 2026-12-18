import React, { useState, useEffect } from 'react';
import { isOrderable } from '../utils/stockAvailability';
import { useLanguage } from '../context/LanguageContext';
import { useStore } from '../context/StoreContext';
import { Product } from '../types';
import { buildWhatsAppUrl } from '../utils/contactLinks';
import { getEffectiveSiteConfig } from '../config/siteConfig';
import { trackContact } from '../utils/metaPixel';
import { 
  Truck, 
  ShieldCheck, 
  Headphones, 
  Flame, 
  MessageCircle, 
  ArrowRight,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  ShoppingBag
} from 'lucide-react';
import { hasRealDiscount } from '../utils/pricing';
import { durationLabel, licenseTypeLabel } from '../utils/digitalLabels';

interface HeroProps {
  onScrollToCatalog: () => void;
  onSelectProduct?: (product: Product) => void;
  onOrderProduct?: (product: Product) => void;
}

export const Hero: React.FC<HeroProps> = ({
  onScrollToCatalog,
  onSelectProduct,
  onOrderProduct,
}) => {
  const { t, language } = useLanguage();
  const { settings, catalogProducts: products } = useStore();

  // Pick featured products dynamically from live catalog (prioritize in-stock promo/hardware items)
  const featuredProducts = React.useMemo(() => {
    const available = products.filter((p) => p.stock > 0);
    const pool = available.length > 0 ? available : products;
    const promos = pool.filter((p) => p.originalPriceDZD && p.originalPriceDZD > p.priceDZD);
    return promos.length > 0 ? [...promos, ...pool.filter((p) => !promos.includes(p))].slice(0, 5) : pool.slice(0, 5);
  }, [products]);

  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (activeIndex >= featuredProducts.length) {
      setActiveIndex(0);
    }
  }, [featuredProducts.length, activeIndex]);

  useEffect(() => {
    if (featuredProducts.length <= 1) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % featuredProducts.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [featuredProducts.length]);

  const featured = featuredProducts[activeIndex] || products[0];

  const handleWhatsAppClick = () => {
    const siteConfig = getEffectiveSiteConfig(settings);
    trackContact('whatsapp', 'Hero WhatsApp Button');
    const message = language === 'ar'
      ? `السلام عليكم، أرغب في الاستفسار عن الأجهزة المتوفرة في ${siteConfig.storeName}.`
      : `Bonjour ${siteConfig.storeName}, je souhaite me renseigner sur les ordinateurs portables disponibles.`;
    window.open(buildWhatsAppUrl(siteConfig.whatsappNumber, message), '_blank');
  };

  const isRtl = language === 'ar';
  // The hero shows the photo full width, so ask Unsplash for a wide version.
  const heroImageUrl = (url: string) =>
    url.includes('images.unsplash.com') ? url.replace(/([?&])w=\d+/, '$1w=1920') : url;
  const fallbackImage = 'https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=1600&q=80';

  return (
    <section className="relative overflow-hidden bg-[#030A14] border-b border-blue-900/30">
      {/* Full-width product image (rotates with the featured products), as in the Instagram posts */}
      <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
        {(featuredProducts.length > 0 ? featuredProducts : featured ? [featured] : []).map((p, i) => (
          <img
            key={p.id ?? i}
            src={heroImageUrl(p.images?.[0] || fallbackImage)}
            alt=""
            loading={i === 0 ? 'eager' : 'lazy'}
            className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-1000 ${
              i === activeIndex ? 'opacity-100' : 'opacity-0'
            }`}
          />
        ))}
        {/* Readability overlays: darker on the text side and at the bottom */}
        <div
          className={`absolute inset-0 ${
            isRtl ? 'bg-gradient-to-l' : 'bg-gradient-to-r'
          } from-[#030A14]/90 via-[#030A14]/55 to-transparent`}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#030A14] via-transparent to-[#030A14]/40" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-8 sm:pt-16 sm:pb-12 lg:min-h-[640px] flex flex-col justify-between gap-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-end">

          {/* Main Hero Copy */}
          <div className="lg:col-span-7 space-y-5 sm:space-y-6 text-center lg:text-start">
            {/* Top Tag */}
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#061321]/80 backdrop-blur border border-blue-800/60">
              <Sparkles className="w-4 h-4 text-cyan-400" />
              <span className="text-xs font-black tracking-widest text-cyan-300 uppercase">
                {settings.storeName || t('brandName')} • {t('slogan')}
              </span>
            </div>

            {/* Bold Headline */}
            <h1 className="text-3xl sm:text-5xl lg:text-6xl font-extrabold text-white tracking-tight leading-[1.15] drop-shadow-[0_2px_12px_rgba(0,0,0,0.6)]">
              <span className="block">{t('heroHeadline')}</span>
              <span className="block mt-2 text-cyan-400">
                {language === 'ar' ? 'أقوى أجهزة الكمبيوتر في الجزائر' : 'Performance Sans Compromis'}
              </span>
            </h1>

            {/* Subtitle */}
            <p className="text-slate-200 text-sm sm:text-lg max-w-2xl leading-relaxed mx-auto lg:mx-0 drop-shadow-[0_1px_8px_rgba(0,0,0,0.7)]">
              {t('heroSubheadline')}
            </p>

            {/* Call to Actions */}
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3 sm:gap-4 pt-1">
              <button
                onClick={onScrollToCatalog}
                className="px-6 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm sm:text-base shadow-lg shadow-black/40 transition-all flex items-center gap-2 transform active:scale-95 cursor-pointer"
              >
                <span>{t('catalogBtn')}</span>
                <ArrowRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
              </button>

              <button
                onClick={handleWhatsAppClick}
                className="px-6 py-3.5 rounded-xl bg-[#061321]/85 backdrop-blur hover:bg-[#0A1E36] border border-green-500/40 hover:border-green-400 text-green-400 hover:text-green-300 font-bold text-sm sm:text-base transition-all flex items-center gap-2 cursor-pointer"
              >
                <MessageCircle className="w-5 h-5 text-green-400" />
                <span>{t('orderWhatsApp')}</span>
              </button>
            </div>
          </div>

          {/* Product price panel, styled like the Instagram product post */}
          {featured && (
            <div className="lg:col-span-5 w-full">
              <div className="mx-auto lg:ms-auto lg:me-0 max-w-md bg-[#061321]/90 backdrop-blur-md rounded-2xl p-4 sm:p-5 border border-blue-800/70 shadow-2xl shadow-black/50">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-cyan-400 truncate">
                    {featured.brand}{featured.isDigital ? '' : featured.processor ? ` • ${featured.processor}` : ''}
                  </span>
                  <span className="flex items-center gap-1 text-[11px] font-bold text-[#030A14] bg-amber-400 px-2.5 py-0.5 rounded-full flex-shrink-0">
                    <Flame className="w-3.5 h-3.5" />
                    {isRtl ? 'عرض مميز' : 'EN VEDETTE'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectProduct && onSelectProduct(featured)}
                  className="block w-full text-start mt-2 text-base sm:text-lg font-extrabold text-white leading-snug line-clamp-2 hover:text-cyan-300 transition-colors cursor-pointer"
                >
                  {featured.name}
                </button>

                <div className="mt-2 flex items-end justify-between gap-3">
                  <div className="flex-shrink-0">
                    {hasRealDiscount(featured) && (
                      <span className="text-xs text-slate-400 line-through block">
                        {(featured.originalPriceDZD ?? 0).toLocaleString('fr-DZ')} {t('dzd')}
                      </span>
                    )}
                    <span className="text-xl sm:text-3xl font-black text-cyan-400 tabular-nums whitespace-nowrap">
                      {featured.priceDZD.toLocaleString('fr-DZ')} {t('dzd')}
                    </span>
                  </div>
                  <div dir="auto" className="min-w-0 text-[11px] text-slate-300 text-end line-clamp-2">
                    {featured.isDigital
                      ? [licenseTypeLabel(featured.digitalDetails?.licenseType, language), durationLabel(featured.digitalDetails?.duration, language)].filter(Boolean).join(' • ')
                      : [featured.ram, featured.storage].filter(Boolean).join(' • ')}
                  </div>
                </div>

                <div className="mt-4 flex items-center gap-2">
                  {onOrderProduct && isOrderable(featured) && (
                    <button
                      type="button"
                      onClick={() => onOrderProduct(featured)}
                      className="flex-1 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                    >
                      <ShoppingBag className="w-4 h-4" />
                      <span>{isRtl ? 'اطلب الآن' : 'Commander'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectProduct && onSelectProduct(featured)}
                    className="px-4 py-2.5 rounded-xl bg-blue-950/70 hover:bg-blue-900 text-cyan-300 border border-blue-800/60 text-sm font-bold cursor-pointer transition-all"
                  >
                    {t('viewDetails')}
                  </button>
                </div>

                {featuredProducts.length > 1 && (
                  <div className="mt-4 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveIndex((prev) => (prev - 1 + featuredProducts.length) % featuredProducts.length)
                      }
                      className="p-1.5 rounded-lg bg-[#030A14]/70 hover:bg-blue-950 text-slate-300 hover:text-cyan-400 border border-blue-900/60 cursor-pointer"
                      title={isRtl ? 'السابق' : 'Précédent'}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div className="flex items-center gap-1.5">
                      {featuredProducts.map((p, i) => (
                        <button
                          key={p.id ?? i}
                          type="button"
                          onClick={() => setActiveIndex(i)}
                          aria-label={`${i + 1}/${featuredProducts.length}`}
                          className={`h-1.5 rounded-full transition-all cursor-pointer ${
                            i === activeIndex ? 'w-6 bg-cyan-400' : 'w-1.5 bg-slate-500/70 hover:bg-slate-300'
                          }`}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveIndex((prev) => (prev + 1) % featuredProducts.length)}
                      className="p-1.5 rounded-lg bg-[#030A14]/70 hover:bg-blue-950 text-slate-300 hover:text-cyan-400 border border-blue-900/60 cursor-pointer"
                      title={isRtl ? 'التالي' : 'Suivant'}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Mini Trust Badges */}
        <div className="pt-4 grid grid-cols-3 gap-3 border-t border-blue-900/50">
          <div className="text-center lg:text-start">
            <div className="flex items-center justify-center lg:justify-start gap-1.5 text-cyan-400 font-black text-sm sm:text-lg">
              <Truck className="w-4 h-4 text-blue-400 flex-shrink-0" />
              <span>{isRtl ? '69 ولاية' : '69 Wilayas'}</span>
            </div>
            <div className="text-slate-300 text-[11px] sm:text-xs mt-0.5">{t('statWilayasDesc')}</div>
          </div>

          <div className="text-center lg:text-start">
            <div className="flex items-center justify-center lg:justify-start gap-1.5 text-cyan-400 font-black text-sm sm:text-lg">
              <ShieldCheck className="w-4 h-4 text-cyan-400 flex-shrink-0" />
              <span>{isRtl ? 'أصلي ومضمون 100%' : '100% Certifié'}</span>
            </div>
            <div className="text-slate-300 text-[11px] sm:text-xs mt-0.5">{t('statOriginalDesc')}</div>
          </div>

          <div className="text-center lg:text-start">
            <div className="flex items-center justify-center lg:justify-start gap-1.5 text-cyan-400 font-black text-sm sm:text-lg">
              <Headphones className="w-4 h-4 text-blue-400 flex-shrink-0" />
              <span>{isRtl ? 'دعم 7/7 أيام' : 'SAV 7j/7'}</span>
            </div>
            <div className="text-slate-300 text-[11px] sm:text-xs mt-0.5">{t('statSupportDesc')}</div>
          </div>
        </div>
      </div>
    </section>
  );
};
