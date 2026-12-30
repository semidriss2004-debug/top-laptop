import React from 'react';
import { availabilityLabel, isOrderable } from '../utils/stockAvailability';
import { Product } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { useTheme } from '../context/ThemeContext';
import { useStore } from '../context/StoreContext';
import { buildWhatsAppUrl } from '../utils/contactLinks';
import { getEffectiveSiteConfig } from '../config/siteConfig';
import { trackContact } from '../utils/metaPixel';
import { buildProductUrl } from '../utils/productRouting';
import { 
  Cpu, 
  HardDrive, 
  Layers, 
  Monitor, 
  ShoppingCart, 
  Check, 
  Shield, 
  Eye, 
  MessageCircle,
  Key,
  Briefcase,
  Zap,
  Truck
} from 'lucide-react';
import { hasRealDiscount } from '../utils/pricing';
import { getFilledComputerSpecs, type ComputerSpecKey } from '../utils/computerProducts';
import { brandLabel, warrantyLabel } from '../utils/productClaims';
import { durationLabel, licenseTypeLabel, devicesLabel } from '../utils/digitalLabels';

interface ProductCardProps {
  product: Product;
  onSelect: (product: Product) => void;
  onOrderNow?: (product: Product) => void;
}

const SPEC_ICONS: Record<ComputerSpecKey, { Icon: typeof Cpu; color: string }> = {
  processor: { Icon: Cpu, color: 'text-blue-400' },
  ram: { Icon: Layers, color: 'text-cyan-400' },
  storage: { Icon: HardDrive, color: 'text-indigo-400' },
  gpu: { Icon: Monitor, color: 'text-teal-400' },
};

export const ProductCard: React.FC<ProductCardProps> = ({ product, onSelect, onOrderNow }) => {
  const { t, language } = useLanguage();
  const computerSpecs = getFilledComputerSpecs(product);
  const { addToCart, items } = useCart();
  const { activeTheme } = useTheme();
  const { settings } = useStore();

  const warranty = warrantyLabel(product, language);
  const brand = brandLabel(product);

  const isItemInCart = items.some(item => item.product.id === product.id);

  const formatPrice = (price: number) => {
    return price.toLocaleString('fr-DZ') + ' ' + t('dzd');
  };

  const handleQuickWhatsApp = (e: React.MouseEvent) => {
    e.stopPropagation();
    const siteConfig = getEffectiveSiteConfig(settings);
    trackContact('whatsapp', product.name);
    const message = language === 'ar'
      ? `السلام عليكم، أود طلب أو الاستفسار عن: ${product.name} (SKU: ${product.sku}) بسعر ${formatPrice(product.priceDZD)}`
      : `Bonjour ${siteConfig.storeName}, je souhaite commander ou avoir des détails sur : ${product.name} (SKU: ${product.sku}) - ${formatPrice(product.priceDZD)}`;
    window.open(buildWhatsAppUrl(siteConfig.whatsappNumber, message), '_blank');
  };

  const handleAddToCart = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isOrderable(product)) {
      if (!isItemInCart) {
        addToCart(product, 1);
      } else if (onOrderNow) {
        onOrderNow(product);
      }
    }
  };

  const handleQuickOrderNow = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isOrderable(product)) {
      if (!isItemInCart) {
        addToCart(product, 1);
      }
      if (onOrderNow) {
        onOrderNow(product);
      }
    }
  };

  return (
    <div
      onClick={() => onSelect(product)}
      className="group relative flex flex-col rounded-2xl border transition-all duration-300 hover:shadow-2xl cursor-pointer overflow-hidden"
      style={{
        backgroundColor: activeTheme.cardBgColor,
        borderColor: `${activeTheme.borderColor}66`
      }}
    >
      {/* Top Image & Badges Container */}
      <div className="relative aspect-[16/11] bg-black/40 overflow-hidden">
        <img
          src={product.images[0] || 'https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=1000&q=80'}
          alt={product.name}
          className="w-full h-full object-cover object-center group-hover:scale-108 transition-transform duration-500 ease-out"
        />

        {/* Gradient shadow overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30 pointer-events-none" />

        {/* Badges in top corners */}
        <div className="absolute top-2.5 start-2.5 flex flex-col gap-1.5 z-10">
          {!isOrderable(product) && (
            <span className="px-2 py-0.5 rounded-md bg-slate-800 text-[10px] font-bold text-slate-200 border border-slate-600 shadow-sm">
              {availabilityLabel(product, language)}
            </span>
          )}
          {hasRealDiscount(product) && (
            <span className="px-2 py-0.5 rounded-md bg-rose-600 text-[10px] font-black tracking-wide text-white shadow-sm flex items-center gap-1">
              {t('promoBadge')}
            </span>
          )}

          {product.isDigital ? (
            <span className="px-2 py-0.5 rounded-md bg-indigo-600/90 text-indigo-100 border border-indigo-400/40 text-[10px] font-bold shadow-sm flex items-center gap-1">
              <Key className="w-3 h-3" />
              <span>{language === 'ar' ? 'ترخيص رقمي' : 'Licence Numérique'}</span>
            </span>
          ) : product.category === 'laptop_bags_cases' ? (
            <span className="px-2 py-0.5 rounded-md bg-amber-600/90 text-amber-100 border border-amber-400/40 text-[10px] font-bold shadow-sm flex items-center gap-1">
              <Briefcase className="w-3 h-3" />
              <span>{language === 'ar' ? 'حقائب الحاسوب' : 'Bagagerie PC'}</span>
            </span>
          ) : (
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wide shadow-sm ${
                product.condition === 'new'
                  ? 'bg-blue-600/90 text-cyan-200 border border-blue-400/30'
                  : 'bg-amber-600/90 text-amber-100 border border-amber-400/30'
              }`}
            >
              {product.condition === 'new' ? t('condNew') : t('condUsed')}
            </span>
          )}
        </div>

        {brand && (
          <div className="absolute top-2.5 end-2.5 z-10">
            <span className="px-2.5 py-0.5 rounded-md bg-slate-900/80 backdrop-blur-md text-xs font-mono font-bold text-cyan-300 border border-blue-500/30">
              {brand}
            </span>
          </div>
        )}

        {/* Full-Page Product Landing Link overlay */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/40 backdrop-blur-xs">
          <a
            href={buildProductUrl(product)}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onSelect(product);
            }}
            className="px-3.5 py-1.5 rounded-xl font-extrabold text-xs flex items-center gap-1.5 shadow-lg transform translate-y-2 group-hover:translate-y-0 transition-all text-black"
            style={{ backgroundColor: activeTheme.accentColor }}
          >
            <Eye className="w-4 h-4" />
            <span>{t('viewDetails')}</span>
          </a>
        </div>
      </div>

      {/* Product Content Details */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-4">
        {/* Title and Category */}
        <div>
          <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono mb-1">
            <span className="uppercase tracking-wider">{product.sku}</span>
            {warranty && (
              <span className="flex items-center gap-1 text-cyan-400">
                <Shield className="w-3 h-3" />
                <span>{warranty}</span>
              </span>
            )}
          </div>

          <h3 className="text-sm sm:text-base font-bold text-white group-hover:text-cyan-300 transition-colors line-clamp-2 leading-snug">
            {product.name}
          </h3>
        </div>

        {/* Specifications Matrix (Hardware vs Digital Software vs Bags) */}
        {product.isDigital && product.digitalDetails ? (
          <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#050A14] p-2.5 rounded-xl border border-indigo-900/40">
            <div className="flex items-center gap-1.5 text-indigo-300">
              <Zap className="w-3.5 h-3.5 flex-shrink-0" />
              <span>{licenseTypeLabel(product.digitalDetails.licenseType, language)}</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-300">
              <span>{language === 'ar' ? 'المدة' : 'Durée'} : {durationLabel(product.digitalDetails.duration, language)}</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-300 col-span-2">
              <span>{devicesLabel(product.digitalDetails.devicesCount, language)}</span>
            </div>
          </div>
        ) : product.category === 'laptop_bags_cases' && product.bagDetails ? (
          <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#050A14] p-2.5 rounded-xl border border-amber-900/40">
            <div className="text-amber-300 truncate">
              {product.bagDetails.compatibleSizes.join(', ')}
            </div>
            <div className="text-slate-300 truncate">
              {product.bagDetails.material}
            </div>
          </div>
        ) : computerSpecs.length > 0 ? (
          <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#050A14] p-2.5 rounded-xl border border-blue-900/30">
            {computerSpecs.map(({ key, value }) => {
              const { Icon, color } = SPEC_ICONS[key];
              return (
                <div key={key} className="flex items-center gap-1.5 text-slate-300 truncate" title={value}>
                  <Icon className={`w-3.5 h-3.5 ${color} flex-shrink-0`} />
                  <span className="truncate font-medium">{value}</span>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* Price & Action Row */}
        <div className="pt-3 border-t border-blue-900/40 space-y-3">
          <div>
            {hasRealDiscount(product) && (
              <span className="text-xs text-slate-500 line-through block font-mono">
                {(product.originalPriceDZD ?? 0).toLocaleString('fr-DZ')} {t('dzd')}
              </span>
            )}
            <div 
              className="text-lg font-black font-mono tracking-tight leading-none whitespace-nowrap"
              style={{ color: activeTheme.accentColor }}
            >
              {formatPrice(product.priceDZD)}
            </div>
          </div>

          <div className="flex items-stretch gap-2">
            <button
              onClick={handleQuickWhatsApp}
              title={language === 'ar' ? 'اطلب عبر واتساب' : 'Commander via WhatsApp'}
              aria-label={language === 'ar' ? 'اطلب عبر واتساب' : 'Commander via WhatsApp'}
              className="p-2.5 rounded-xl bg-[#0F223D] hover:bg-[#152E52] border border-green-500/40 text-green-400 hover:text-green-300 transition-all cursor-pointer"
            >
              <MessageCircle className="w-4 h-4" />
            </button>

            {isOrderable(product) && (
              <button
                onClick={handleQuickOrderNow}
                title={language === 'ar' ? 'اطلب الآن (تأكيد الطلب)' : 'Commander maintenant'}
                className="order-first flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-bold text-sm flex items-center justify-center gap-1.5 transition-all shadow-md cursor-pointer"
              >
                <Truck className="w-4 h-4 flex-shrink-0" />
                <span className="whitespace-nowrap">{language === 'ar' ? 'اطلب الآن' : 'Commander'}</span>
              </button>
            )}

            <button
              disabled={!isOrderable(product)}
              onClick={handleAddToCart}
              title={t('addToCart')}
              aria-label={t('addToCart')}
              className={`p-2.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-md cursor-pointer ${
                !isOrderable(product)
                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  : isItemInCart
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'text-white'
              }`}
              style={
                !isItemInCart && isOrderable(product)
                  ? { backgroundColor: activeTheme.primaryColor }
                  : undefined
              }
            >
              {isItemInCart ? (
                <Check className="w-4 h-4" />
              ) : (
                <ShoppingCart className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
