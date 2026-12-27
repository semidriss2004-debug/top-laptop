import React, { useMemo, useState } from 'react';
import { MessageCircle, ShoppingBag } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useStore } from '../context/StoreContext';
import { getEffectiveSiteConfig } from '../config/siteConfig';
import type { Product } from '../types';
import { buildWhatsAppUrl } from '../utils/contactLinks';
import { isPlainLeftClick } from '../utils/linkClick';
import { trackContact } from '../utils/metaPixel';
import { hasRealDiscount } from '../utils/pricing';
import { buildProductUrl } from '../utils/productRouting';
import { isOrderable } from '../utils/stockAvailability';
import { categoriesWithProducts, joinNames, pickStageProducts, warrantyLabel } from '../utils/storefront';

interface HeroProps {
  /** The live catalogue has not arrived yet: show placeholders, not demo products. */
  isLoading: boolean;
  onScrollToCatalog: () => void;
  onSelectProduct: (product: Product) => void;
  onOrderProduct: (product: Product) => void;
}

export const Hero: React.FC<HeroProps> = ({
  isLoading,
  onScrollToCatalog,
  onSelectProduct,
  onOrderProduct,
}) => {
  const { t, language } = useLanguage();
  const { settings, catalogProducts, activeCategories } = useStore();
  const isAr = language === 'ar';

  const categories = useMemo(
    () => categoriesWithProducts(activeCategories, catalogProducts),
    [activeCategories, catalogProducts]
  );
  const stage = useMemo(
    () => pickStageProducts(categories, catalogProducts),
    [categories, catalogProducts]
  );

  // The visitor picks the product; it never changes by itself, so "order now"
  // always orders the product they were looking at.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const product = stage.find((p) => p.id === selectedId) || stage[0];

  const categoryName = (id: string) => {
    const c = categories.find((x) => x.id === id);
    if (!c) return '';
    return isAr ? c.menuNameAr || c.nameAr : c.menuNameFr || c.nameFr;
  };

  // The headline names what the shop sells today. It follows the categories, so
  // laptops appear here as soon as the first one is added.
  const headline =
    joinNames(categories.slice(0, 4).map((c) => categoryName(c.id)), language) || t('heroHeadline');

  const price = (value: number) => `${value.toLocaleString('fr-DZ')} ${t('dzd')}`;

  const whatsappHref = () => {
    const { whatsappNumber, storeName } = getEffectiveSiteConfig(settings);
    const message = isAr
      ? `السلام عليكم، أود طلب أو الاستفسار عن: ${product.name} بسعر ${price(product.priceDZD)}`
      : `Bonjour ${storeName}, je souhaite commander ou avoir des détails sur : ${product.name} - ${price(product.priceDZD)}`;
    return buildWhatsAppUrl(whatsappNumber, message);
  };

  const openProduct = (e: React.MouseEvent) => {
    if (!isPlainLeftClick(e)) return;
    e.preventDefault();
    onSelectProduct(product);
  };

  const warranty = product ? warrantyLabel(product.warrantyMonths, language) : '';
  const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400';

  return (
    <section className="border-b border-blue-900/30">
      <div className="max-w-7xl mx-auto sm:px-6 pt-4 pb-5 lg:py-10 grid grid-cols-1 lg:grid-cols-12 lg:grid-rows-[auto_1fr_auto] gap-x-10 gap-y-4 lg:gap-y-8">
        <div className="px-4 sm:px-0 lg:col-span-5 lg:self-end">
          {isLoading ? (
            <div className="h-16 lg:h-28 rounded-xl bg-[#091122] animate-pulse" />
          ) : (
            <h1 className="text-2xl sm:text-4xl lg:text-[2.75rem] font-extrabold text-white leading-snug lg:leading-tight text-balance">
              {headline}
            </h1>
          )}
          <p className="mt-1.5 lg:mt-4 text-sm lg:text-lg text-slate-300 leading-relaxed">
            {t('heroSubheadline')}
          </p>
        </div>

        {isLoading || !product ? (
          isLoading && (
            <div
              aria-busy="true"
              className="lg:col-span-7 lg:row-span-2 lg:col-start-6 lg:row-start-1 aspect-[16/9] sm:aspect-[16/11] sm:rounded-2xl bg-[#091122] animate-pulse"
            />
          )
        ) : (
          <>
            {/* Stage: the selected product */}
            <div className="lg:col-span-7 lg:row-span-2 lg:col-start-6 lg:row-start-1 min-w-0">
              <a
                href={buildProductUrl(product)}
                onClick={openProduct}
                className={`block aspect-[16/9] sm:aspect-[16/11] overflow-hidden sm:rounded-2xl ${focusRing}`}
              >
                <img
                  key={product.id}
                  src={product.images[0]}
                  alt={product.name}
                  width={1200}
                  height={825}
                  fetchPriority="high"
                  className="w-full h-full object-cover"
                />
              </a>
            </div>

            <div className="px-4 sm:px-0 lg:col-span-5 lg:row-start-2">
              <a
                href={buildProductUrl(product)}
                onClick={openProduct}
                className={`block text-base lg:text-xl font-bold text-white leading-snug line-clamp-2 hover:text-cyan-300 ${focusRing}`}
              >
                <bdi>{product.name}</bdi>
              </a>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
                <span className="text-2xl lg:text-4xl font-extrabold text-cyan-400 tabular-nums whitespace-nowrap">
                  {price(product.priceDZD)}
                </span>
                {hasRealDiscount(product) && (
                  <span className="text-sm text-slate-400 line-through tabular-nums whitespace-nowrap">
                    {price(product.originalPriceDZD ?? 0)}
                  </span>
                )}
                {warranty && <span className="text-sm text-slate-300">{warranty}</span>}
              </div>

              <div className="mt-3 lg:mt-5 flex gap-2.5 lg:max-w-md">
                {isOrderable(product) && (
                  <button
                    type="button"
                    onClick={() => onOrderProduct(product)}
                    className={`flex-1 min-h-12 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-base font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors ${focusRing}`}
                  >
                    <ShoppingBag className="w-5 h-5" />
                    <span>{isAr ? 'اطلب الآن' : 'Commander'}</span>
                  </button>
                )}
                <a
                  href={whatsappHref()}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackContact('whatsapp', product.name)}
                  className={`min-h-12 px-4 rounded-xl border border-green-500/50 hover:border-green-400 text-green-400 text-base font-bold flex items-center justify-center gap-2 transition-colors ${focusRing}`}
                >
                  <MessageCircle className="w-5 h-5" />
                  <span>{isAr ? 'واتساب' : 'WhatsApp'}</span>
                </a>
              </div>

              <button
                type="button"
                onClick={onScrollToCatalog}
                className={`hidden lg:inline-block mt-5 text-sm font-bold text-cyan-400 hover:text-cyan-300 underline underline-offset-4 cursor-pointer ${focusRing}`}
              >
                {t('catalogBtn')} ({catalogProducts.length})
              </button>
            </div>

            {/* One thumbnail per category: tap to put it on the stage */}
            {stage.length > 1 && (
              <div className="px-4 sm:px-0 lg:col-span-7 lg:col-start-6 lg:row-start-3 lg:-mt-5 grid grid-cols-4 gap-2 sm:gap-3">
                {stage.map((p) => {
                  const isActive = p.id === product.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={isActive}
                      aria-label={p.name}
                      onClick={() => setSelectedId(p.id)}
                      className={`min-w-0 text-center cursor-pointer rounded-lg ${focusRing}`}
                    >
                      <img
                        src={p.images[0]}
                        alt=""
                        className={`w-full aspect-[16/10] object-cover rounded-lg border-2 ${
                          isActive ? 'border-cyan-400' : 'border-transparent opacity-70 hover:opacity-100'
                        }`}
                      />
                      <span
                        className={`block mt-1 text-[11px] sm:text-sm font-bold truncate ${
                          isActive ? 'text-white' : 'text-slate-400'
                        }`}
                      >
                        {categoryName(p.category) || p.brand}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
