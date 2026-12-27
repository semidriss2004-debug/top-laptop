import React, { useMemo, useState } from 'react';
import { MessageCircle } from 'lucide-react';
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
import { groupProducts, joinNames, pickStage, warrantyLabel, type ProductGroup } from '../utils/storefront';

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

  const groups = useMemo(
    () => groupProducts(activeCategories, catalogProducts),
    [activeCategories, catalogProducts]
  );
  const stage = useMemo(() => pickStage(groups), [groups]);

  // The visitor picks the product; it never changes by itself, so "order now"
  // always orders the product they were looking at.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const product = (stage.find((item) => item.product.id === selectedId) || stage[0])?.product;

  const groupName = (g: ProductGroup) => (isAr ? g.nameAr : g.nameFr);

  // The headline names what the shop sells today. It follows the catalogue,
  // so laptops appear here as soon as the first one is added.
  const headline =
    joinNames(groups.slice(0, 4).map(groupName), language) || t('heroHeadline');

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
  const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#D7F274]';
  const facts = isAr
    ? [['69 ولاية', 'التوصيل'], ['12 إلى 72 ساعة', 'حسب الولاية'], ['عند الاستلام', 'الدفع']]
    : [['69 wilayas', 'Livraison'], ['12 à 72 h', 'Selon la wilaya'], ['À la réception', 'Paiement']];

  return (
    <section>
      <div className="relative overflow-hidden bg-[#030A14] lg:min-h-[640px] lg:flex lg:items-center">
        {isLoading || !product ? (
          <div className="aspect-[1200/825] lg:absolute lg:inset-y-0 lg:end-0 lg:w-[68%] lg:aspect-auto" aria-busy={isLoading} />
        ) : (
          <a
            href={buildProductUrl(product)}
            onClick={openProduct}
            className="block lg:absolute lg:inset-y-0 lg:end-0 lg:w-[68%]"
          >
            <img
              key={product.id}
              src={product.images[0]}
              alt={product.name}
              width={1200}
              height={825}
              fetchPriority="high"
              className={`w-full h-auto lg:h-full lg:object-cover [mask-image:linear-gradient(to_bottom,black_72%,transparent)] ${
                isAr
                  ? 'lg:[mask-image:linear-gradient(to_left,transparent,black_38%)]'
                  : 'lg:[mask-image:linear-gradient(to_right,transparent,black_38%)]'
              }`}
            />
          </a>
        )}

        <div className="relative w-full max-w-7xl mx-auto px-5 sm:px-6 -mt-9 lg:mt-0 pb-7 lg:py-16 pointer-events-none">
          <div className="lg:max-w-xl pointer-events-auto">
            {isLoading ? (
              <div className="h-24 rounded-xl bg-[#091122] animate-pulse" />
            ) : (
              <h1 className={`${isAr ? 'text-[2rem]' : 'text-[1.625rem]'} sm:text-5xl lg:text-6xl font-extrabold text-white leading-[1.25] text-balance`}>
                {headline}
              </h1>
            )}
            {!isLoading && product && (
              <>
                <div className="mt-4 lg:mt-7 flex gap-x-4 sm:gap-x-5 overflow-x-auto no-scrollbar">
                  {stage.map(({ product: p, group }) => (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={p.id === product.id}
                      onClick={() => setSelectedId(p.id)}
                      className={`min-h-11 flex-shrink-0 text-sm sm:text-[15px] font-bold border-b-2 cursor-pointer ${focusRing} ${
                        p.id === product.id
                          ? 'text-white border-[#D7F274]'
                          : 'text-slate-400 border-transparent hover:text-white'
                      }`}
                    >
                      {groupName(group)}
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-base lg:text-lg text-slate-200 leading-snug">
                  <bdi>{product.name}</bdi>
                  {warranty && <span className="block mt-0.5 text-sm text-slate-400">{warranty}</span>}
                </p>
                <div className="mt-4 flex gap-2.5 lg:max-w-md">
                  {isOrderable(product) && (
                    <button
                      type="button"
                      onClick={() => onOrderProduct(product)}
                      className={`flex-1 min-h-14 px-5 rounded-sm bg-[#D7F274] hover:bg-[#E4FF9A] text-[#191A17] font-extrabold flex items-center justify-between gap-3 cursor-pointer transition-colors ${focusRing}`}
                    >
                      <span className="text-base">{isAr ? 'اطلب الآن' : 'Commander'}</span>
                      <span className="text-lg tabular-nums whitespace-nowrap">{price(product.priceDZD)}</span>
                    </button>
                  )}
                  <a
                    href={whatsappHref()}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={isAr ? 'اطلب عبر واتساب' : 'Commander via WhatsApp'}
                    onClick={() => trackContact('whatsapp', product.name)}
                    className={`min-h-14 w-14 rounded-sm border border-white/30 hover:border-white text-white flex items-center justify-center transition-colors ${focusRing}`}
                  >
                    <MessageCircle className="w-6 h-6" />
                  </a>
                </div>
                {hasRealDiscount(product) && (
                  <p className="mt-2 text-sm text-slate-400 line-through tabular-nums">{price(product.originalPriceDZD ?? 0)}</p>
                )}
                <button
                  type="button"
                  onClick={onScrollToCatalog}
                  className={`hidden lg:inline-block mt-6 text-sm font-bold text-slate-200 hover:text-white underline underline-offset-4 cursor-pointer ${focusRing}`}
                >
                  {t('catalogBtn')} ({catalogProducts.length})
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Light band: the three facts a new visitor asks about */}
      <div className="bg-[#E9EEF5] text-[#0B1B30]">
        <dl className="max-w-7xl mx-auto px-5 sm:px-6 py-4 lg:py-8 grid grid-cols-3 gap-3 lg:gap-10">
          {facts.map(([value, label]) => (
            <div key={label} className="flex flex-col-reverse justify-end">
              <dd className="text-[15px] lg:text-2xl font-extrabold leading-snug">{value}</dd>
              <dt className="text-xs lg:text-base text-[#4A5D78]">{label}</dt>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
};
