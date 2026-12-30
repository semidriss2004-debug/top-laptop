import React, { useState, useEffect, useMemo, useRef } from 'react';
import { isOrderable, maxCartQuantity, zeroStockLabel } from '../utils/stockAvailability';
import { Product } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { useStore } from '../context/StoreContext';
import { useTheme } from '../context/ThemeContext';
import { buildWhatsAppUrl } from '../utils/contactLinks';
import { getEffectiveSiteConfig } from '../config/siteConfig';
import { trackViewContent, trackContact } from '../utils/metaPixel';
import {
  getCategoryLabel,
  resolveProductAccessories,
  getRelatedProducts,
} from '../utils/productRecommendations';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  HardDrive,
  Home,
  Key,
  Layers,
  Maximize2,
  MessageCircle,
  Monitor,
  PackageCheck,
  Plus,
  Share2,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Tag,
  Truck,
  X,
  ZoomIn,
  Briefcase,
  Award,
  FileText,
  Sliders,
} from 'lucide-react';
import { brandLabel, needsResolutionNote, statesResolution, warrantyLabel } from '../utils/productClaims';
import { durationLabel, licenseTypeLabel } from '../utils/digitalLabels';
import { useBackButtonClose } from '../utils/backButton';

interface ProductLandingPageProps {
  product: Product;
  onBackToCatalog: () => void;
  onSelectCategory: (category: string) => void;
  onSelectProduct: (product: Product) => void;
  onOrderNow: () => void;
}

type DetailTabId = 'specs' | 'description' | 'delivery';

const FALLBACK_IMAGE =
  'https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=1000&q=80';

export const ProductLandingPage: React.FC<ProductLandingPageProps> = ({
  product,
  onBackToCatalog,
  onSelectCategory,
  onSelectProduct,
  onOrderNow,
}) => {
  const { t, language } = useLanguage();
  const { addToCart, addBundleToCart, items, setIsCartOpen } = useCart();
  const { catalogProducts: products, settings, deliveryCompanies } = useStore();
  const { activeTheme } = useTheme();

  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [isZoomHovering, setIsZoomHovering] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  useBackButtonClose(isLightboxOpen, () => setIsLightboxOpen(false));

  const [quantity, setQuantity] = useState(1);
  const [copiedLink, setCopiedLink] = useState(false);
  const [justAddedMain, setJustAddedMain] = useState(false);

  // Smart / Manual Hybrid Accessories Upsell selection state
  const { accessories: smartAccessories } = useMemo(
    () => resolveProductAccessories(product, products, 4),
    [product, products]
  );
  const [selectedAccessoryIds, setSelectedAccessoryIds] = useState<string[]>([]);
  const [bundleAddedFeedback, setBundleAddedFeedback] = useState(false);

  // Below-the-fold Tabs (desktop) & Accordions (mobile)
  const [activeTab, setActiveTab] = useState<DetailTabId>('specs');
  const [openAccordions, setOpenAccordions] = useState<Record<DetailTabId, boolean>>({
    specs: true,
    description: true,
    delivery: false,
  });

  // Related Products Carousel
  const relatedProducts = useMemo(
    () => getRelatedProducts(product, products, 8),
    [product, products]
  );
  const carouselRef = useRef<HTMLDivElement>(null);

  // Reset UI & fire ViewContent whenever viewed product changes
  useEffect(() => {
    setSelectedImageIndex(0);
    setIsZoomHovering(false);
    setIsLightboxOpen(false);
    setQuantity(1);
    setJustAddedMain(false);
    setBundleAddedFeedback(false);
    setActiveTab('specs');
    // Nothing is added to the customer's total unless they pick it themselves.
    setSelectedAccessoryIds([]);

    window.scrollTo({ top: 0, behavior: 'smooth' });
    trackViewContent(product);
  }, [product.id]);

  // Drop picked accessories that are no longer offered once the live catalogue arrives
  useEffect(() => {
    setSelectedAccessoryIds((prev) =>
      prev.filter((id) => smartAccessories.some((acc) => acc.id === id))
    );
  }, [smartAccessories]);

  const galleryImages = product.images?.length ? product.images : [FALLBACK_IMAGE];
  const currentImage = galleryImages[selectedImageIndex] || galleryImages[0] || FALLBACK_IMAGE;

  const warranty = warrantyLabel(product, language);
  const brand = brandLabel(product);

  const isItemInCart = items.some((i) => i.product.id === product.id);
  const formatPrice = (price: number) => `${price.toLocaleString('fr-DZ')} ${t('dzd')}`;

  const discountAmount =
    product.originalPriceDZD && product.originalPriceDZD > product.priceDZD
      ? product.originalPriceDZD - product.priceDZD
      : 0;
  const discountPercent =
    discountAmount > 0 && product.originalPriceDZD
      ? Math.round((discountAmount / product.originalPriceDZD) * 100)
      : 0;

  const isLowStock =
    product.stock > 0 && product.stock <= Math.max(product.minStockAlert || 3, 3);

  const categoryLabel = getCategoryLabel(product.category, language);

  // Key spec highlights for the above-the-fold Action Panel
  const quickHighlights = useMemo(() => {
    if (product.isDigital && product.digitalDetails) {
      return [
        {
          icon: Key,
          label: language === 'ar' ? 'نوع الترخيص' : 'Type de licence',
          value: licenseTypeLabel(product.digitalDetails.licenseType, language),
        },
        {
          icon: Award,
          label: language === 'ar' ? 'مدة الصلاحية' : 'Validité',
          value: durationLabel(product.digitalDetails.duration, language),
        },
        {
          icon: Monitor,
          label: language === 'ar' ? 'عدد الأجهزة' : 'Postes couverts',
          value: `${product.digitalDetails.devicesCount} ${language === 'ar' ? 'جهاز' : 'Poste(s)'}`,
        },
        {
          icon: Sparkles,
          label: language === 'ar' ? 'التسليم' : 'Livraison',
          value: product.digitalDetails.isAutoDelivery
            ? language === 'ar'
              ? 'فوري (إيميل / واتساب)'
              : 'Instantanée (Email / WhatsApp)'
            : language === 'ar'
            ? 'تفعيل رسمي موثق'
            : 'Activation officielle',
        },
      ];
    }

    if (product.category === 'laptop_bags_cases' && product.bagDetails) {
      return [
        {
          icon: Monitor,
          label: language === 'ar' ? 'المقاسات المتوافقة' : 'Tailles compatibles',
          value: product.bagDetails.compatibleSizes.join(' • '),
        },
        {
          icon: Briefcase,
          label: language === 'ar' ? 'الخامة والتصنيع' : 'Matériau',
          value: product.bagDetails.material,
        },
        {
          icon: Tag,
          label: language === 'ar' ? 'اللون' : 'Couleur',
          value: product.bagDetails.color,
        },
        {
          icon: ShieldCheck,
          label: language === 'ar' ? 'مقاومة الماء' : 'Protection',
          value: product.bagDetails.isWaterResistant
            ? language === 'ar'
              ? 'مقاوم للماء والصدمات'
              : 'Hydrofuge & Antichoc'
            : language === 'ar'
            ? 'مبطن للحماية'
            : 'Rembourrage antichoc',
        },
      ];
    }

    const hw = [
      product.processor && {
        icon: Cpu,
        label: t('processor'),
        value: product.processor,
      },
      product.ram && {
        icon: Layers,
        label: t('ram'),
        value: product.ram,
      },
      product.storage && {
        icon: HardDrive,
        label: t('storage'),
        value: product.storage,
      },
      product.gpu && {
        icon: Monitor,
        label: t('gpu'),
        value: product.gpu,
      },
      product.screenSize && {
        icon: Maximize2,
        label: t('screen'),
        value: product.screenSize,
      },
    ].filter(Boolean) as { icon: React.FC<{ className?: string }>; label: string; value: string }[];

    return hw;
  }, [product, language, t]);

  const selectedAccessories = useMemo(
    () => smartAccessories.filter((acc) => selectedAccessoryIds.includes(acc.id)),
    [smartAccessories, selectedAccessoryIds]
  );

  const accessoriesSubtotal = useMemo(
    () => selectedAccessories.reduce((sum, acc) => sum + acc.priceDZD, 0),
    [selectedAccessories]
  );

  const mainLineTotal = product.priceDZD * quantity;
  const combinedBundleTotal = mainLineTotal + accessoriesSubtotal;

  const combinedBundleSavings = useMemo(() => {
    const mainSav = discountAmount * quantity;
    const accSav = selectedAccessories.reduce(
      (sum, acc) =>
        sum +
        (acc.originalPriceDZD && acc.originalPriceDZD > acc.priceDZD
          ? acc.originalPriceDZD - acc.priceDZD
          : 0),
      0
    );
    return mainSav + accSav;
  }, [discountAmount, quantity, selectedAccessories]);

  const activeCarriers = useMemo(
    () => deliveryCompanies.filter((c) => c.isActive),
    [deliveryCompanies]
  );

  const handleMouseMoveZoom = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setZoomOrigin({
      x: Math.max(0, Math.min(100, x)),
      y: Math.max(0, Math.min(100, y)),
    });
  };

  const handleAddMainToCart = () => {
    if (!isOrderable(product)) return;
    addToCart(product, quantity);
    setJustAddedMain(true);
    setTimeout(() => setJustAddedMain(false), 2200);
  };

  const handleOrderNow = () => {
    if (!isOrderable(product)) return;
    if (!isItemInCart) {
      addToCart(product, quantity, { openDrawer: false });
    }
    onOrderNow();
  };

  const handleWhatsAppOrder = () => {
    const siteConfig = getEffectiveSiteConfig(settings);
    trackContact('whatsapp', product.name);
    const message =
      language === 'ar'
        ? `مرحباً ${siteConfig.storeName}، أود طلب المنتج التالي مباشرة:\n• المنتج: ${product.name} (SKU: ${product.sku})\n• السعر: ${formatPrice(product.priceDZD)}\n• الكمية: ${quantity}\n• الرابط: ${window.location.href}`
        : `Bonjour ${siteConfig.storeName}, je souhaite commander directement cet article :\n• Modèle : ${product.name} (SKU: ${product.sku})\n• Prix : ${formatPrice(product.priceDZD)}\n• Quantité : ${quantity}\n• Lien : ${window.location.href}`;
    window.open(buildWhatsAppUrl(siteConfig.whatsappNumber, message), '_blank');
  };

  const handleShareLink = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    }
  };

  const toggleAccessory = (id: string) => {
    setBundleAddedFeedback(false);
    setSelectedAccessoryIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAddBundleWithoutLeaving = () => {
    const entries: { product: Product; quantity: number }[] = [];
    if (isOrderable(product)) {
      entries.push({ product, quantity });
    }
    selectedAccessories.forEach((acc) => {
      if (isOrderable(acc)) {
        entries.push({ product: acc, quantity: 1 });
      }
    });
    if (entries.length === 0) return;
    addBundleToCart(entries, { openDrawer: false });
    setBundleAddedFeedback(true);
    setTimeout(() => setBundleAddedFeedback(false), 4000);
  };

  const toggleMobileAccordion = (tabId: DetailTabId) => {
    setOpenAccordions((prev) => ({ ...prev, [tabId]: !prev[tabId] }));
  };

  const scrollCarousel = (direction: 'prev' | 'next') => {
    if (!carouselRef.current) return;
    const isRtl = language === 'ar';
    const delta = 340;
    const sign =
      direction === 'next' ? (isRtl ? -1 : 1) : isRtl ? 1 : -1;
    carouselRef.current.scrollBy({ left: sign * delta, behavior: 'smooth' });
  };

  const BackIcon = language === 'ar' ? ArrowRight : ArrowLeft;
  const BreadcrumbSeparator = language === 'ar' ? ChevronLeft : ChevronRight;

  // Reusable tab/accordion content renderers
  const renderSpecsContent = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs sm:text-sm">
      {brand && (
        <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-blue-900/30">
          <span className="text-slate-400">{language === 'ar' ? 'العلامة التجارية' : 'Marque'}</span>
          <span className="font-bold text-white font-mono">{brand}</span>
        </div>
      )}
      <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-blue-900/30">
        <span className="text-slate-400">{language === 'ar' ? 'الرمز المرجعي (SKU)' : 'Référence SKU'}</span>
        <span className="font-bold text-cyan-300 font-mono">{product.sku}</span>
      </div>
      <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-blue-900/30">
        <span className="text-slate-400">{t('condition')}</span>
        <span className="font-bold text-white">
          {product.condition === 'new' ? t('condNew') : t('condUsed')}
        </span>
      </div>
      {warranty && (
        <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-blue-900/30">
          <span className="text-slate-400">{t('warranty')}</span>
          <span className="font-bold text-emerald-400">{warranty}</span>
        </div>
      )}

      {product.isDigital && product.digitalDetails ? (
        <>
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-indigo-900/40">
            <span className="text-slate-400">{language === 'ar' ? 'نوع الرخصة' : 'Type de Licence'}</span>
            <span className="font-bold text-indigo-300">{licenseTypeLabel(product.digitalDetails.licenseType, language)}</span>
          </div>
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-indigo-900/40">
            <span className="text-slate-400">{language === 'ar' ? 'مدة الصلاحية' : 'Durée de validité'}</span>
            <span className="font-bold text-white">{durationLabel(product.digitalDetails.duration, language)}</span>
          </div>
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-indigo-900/40">
            <span className="text-slate-400">{language === 'ar' ? 'عدد الأجهزة المسموح بها' : "Nombre d'appareils"}</span>
            <span className="font-bold text-white">{product.digitalDetails.devicesCount} Poste(s)</span>
          </div>
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-indigo-900/40">
            <span className="text-slate-400">{language === 'ar' ? 'طريقة التسليم' : 'Mode de livraison'}</span>
            <span className="font-bold text-emerald-400">
              {product.digitalDetails.isAutoDelivery
                ? language === 'ar'
                  ? 'تسليم رقمي فوري'
                  : 'Livraison numérique instantanée'
                : language === 'ar'
                ? 'تفعيل رسمي عبر البريد'
                : 'Activation officielle par email'}
            </span>
          </div>
        </>
      ) : product.category === 'laptop_bags_cases' && product.bagDetails ? (
        <>
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-amber-900/40">
            <span className="text-slate-400">{language === 'ar' ? 'مقاسات الحواسيب المتوافقة' : 'Tailles compatibles'}</span>
            <span className="font-bold text-amber-300">{product.bagDetails.compatibleSizes.join(', ')}</span>
          </div>
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-amber-900/40">
            <span className="text-slate-400">{language === 'ar' ? 'مادة الصنع' : 'Matériau'}</span>
            <span className="font-bold text-white">{product.bagDetails.material}</span>
          </div>
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-amber-900/40">
            <span className="text-slate-400">{language === 'ar' ? 'اللون' : 'Couleur'}</span>
            <span className="font-bold text-white">{product.bagDetails.color}</span>
          </div>
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#050A14] border border-amber-900/40">
            <span className="text-slate-400">{language === 'ar' ? 'مقاومة الماء' : 'Étanchéité'}</span>
            <span className="font-bold text-emerald-400">
              {product.bagDetails.isWaterResistant
                ? language === 'ar'
                  ? 'نعم — مقاوم للماء'
                  : 'Oui — Tissu hydrofuge'
                : language === 'ar'
                ? 'حماية قياسية'
                : 'Standard'}
            </span>
          </div>
        </>
      ) : (
        <>
          {product.processor && (
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#050A14] border border-blue-900/30">
              <span className="flex items-center gap-2 text-slate-400">
                <Cpu className="w-4 h-4 text-blue-400 flex-shrink-0" />
                <span>{t('processor')}</span>
              </span>
              <span className="font-bold text-white text-end">{product.processor}</span>
            </div>
          )}
          {product.ram && (
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#050A14] border border-blue-900/30">
              <span className="flex items-center gap-2 text-slate-400">
                <Layers className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                <span>{t('ram')}</span>
              </span>
              <span className="font-bold text-white text-end">{product.ram}</span>
            </div>
          )}
          {product.storage && (
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#050A14] border border-blue-900/30">
              <span className="flex items-center gap-2 text-slate-400">
                <HardDrive className="w-4 h-4 text-indigo-400 flex-shrink-0" />
                <span>{t('storage')}</span>
              </span>
              <span className="font-bold text-white text-end">{product.storage}</span>
            </div>
          )}
          {product.gpu && (
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#050A14] border border-blue-900/30">
              <span className="flex items-center gap-2 text-slate-400">
                <Monitor className="w-4 h-4 text-teal-400 flex-shrink-0" />
                <span>{t('gpu')}</span>
              </span>
              <span className="font-bold text-white text-end">{product.gpu}</span>
            </div>
          )}
          {product.screenSize && (
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#050A14] border border-blue-900/30 md:col-span-2">
              <span className="flex items-center gap-2 text-slate-400">
                <Maximize2 className="w-4 h-4 text-cyan-300 flex-shrink-0" />
                <span>{t('screen')}</span>
              </span>
              <span className="font-bold text-white text-end">{product.screenSize}</span>
            </div>
          )}
        </>
      )}
    </div>
  );

  const renderDescriptionContent = () => (
    <div className="space-y-4 text-sm text-slate-200 leading-relaxed">
      <div className="p-5 rounded-2xl bg-[#050A14] border border-blue-900/30">
        <p className="text-sm sm:text-base text-slate-200 leading-relaxed whitespace-pre-line">
          {language === 'ar'
            ? product.description?.ar || product.description?.fr
            : product.description?.fr || product.description?.ar}
        </p>
      </div>

      {needsResolutionNote(product) && (
        <p className="p-4 rounded-2xl bg-amber-950/30 border border-amber-500/40 text-xs sm:text-sm text-amber-100">
          {language === 'ar'
            ? 'توضيح: دعم 4K أو 8K يعني أن الجهاز يقرأ هذه الملفات، ولا يعني أن الصورة المعروضة بهذه الدقة.'
            : "À savoir : « compatible 4K / 8K » signifie que l'appareil lit ces fichiers, pas que l'image projetée a cette définition."}
          {!statesResolution(product) &&
            (language === 'ar'
              ? ' اسألنا عن الدقة الأصلية (Native) قبل الطلب.'
              : ' Demandez-nous la résolution native avant de commander.')}
        </p>
      )}

      {product.isDigital && product.digitalDetails?.activationInstructions && (
        <div className="p-4 rounded-2xl bg-indigo-950/30 border border-indigo-500/30 space-y-1.5">
          <div className="text-xs font-black uppercase tracking-wider text-indigo-300 flex items-center gap-2">
            <Key className="w-4 h-4" />
            <span>
              {language === 'ar' ? 'خطوات التفعيل الرسمية' : "Instructions d'activation"}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-300">
            {language === 'ar'
              ? product.digitalDetails.activationInstructions.ar
              : product.digitalDetails.activationInstructions.fr}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs">
        <div className="p-3.5 rounded-xl bg-[#050A14]/80 border border-blue-900/30 flex items-start gap-2.5">
          <PackageCheck className="w-4 h-4 text-cyan-400 flex-shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-white">
              {language === 'ar' ? 'فحص شامل قبل الإرسال' : 'Contrôle qualité strict'}
            </div>
            <div className="text-slate-400 mt-0.5">
              {language === 'ar'
                ? 'يتم التأكد من سلامة كل قطعة قبل تغليفها.'
                : 'Chaque article est vérifié et soigneusement emballé avant expédition.'}
            </div>
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#050A14]/80 border border-blue-900/30 flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-white">
              {language === 'ar' ? 'فاتورة ووصل تسليم رسمي' : 'Facture & Bon de livraison'}
            </div>
            <div className="text-slate-400 mt-0.5">
              {language === 'ar'
                ? 'يرفق وصل تسليم مع كل طلب.'
                : 'Un bon de livraison accompagne chaque commande.'}
            </div>
          </div>
        </div>
        <div className="p-3.5 rounded-xl bg-[#050A14]/80 border border-blue-900/30 flex items-start gap-2.5">
          <MessageCircle className="w-4 h-4 text-green-400 flex-shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-white">
              {language === 'ar' ? 'مرافقة تقنية 7/7' : 'Assistance technique 7j/7'}
            </div>
            <div className="text-slate-400 mt-0.5">
              {language === 'ar'
                ? 'فريقنا متاح عبر الهاتف وواتساب لأي استفسار تقني.'
                : 'Conseillers disponibles par téléphone et WhatsApp.'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const renderDeliveryContent = () => (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs sm:text-sm">
      <div className="p-4 rounded-2xl bg-[#050A14] border border-blue-900/40 space-y-2">
        <div className="flex items-center gap-2 font-extrabold text-cyan-300">
          <Truck className="w-4 h-4 text-cyan-400" />
          <span>
            {language === 'ar'
              ? 'توصيل سريع نحو 69 ولاية'
              : 'Livraison Express 69 Wilayas'}
          </span>
        </div>
        <p className="text-slate-300 text-xs leading-relaxed">
          {language === 'ar'
            ? 'نوفر التوصيل إلى باب المنزل أو المكتب (Stop-Desk) عبر شركات الشحن المعتمدة خلال 12 إلى 72 ساعة حسب الولاية.'
            : 'Expédition sécurisée à domicile ou en point relais (Stop-Desk) sous 12h à 72h vers toutes les wilayas.'}
        </p>
        {activeCarriers.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {activeCarriers.map((c) => (
              <span
                key={c.id}
                className="px-2 py-0.5 rounded-md bg-blue-950/70 border border-blue-800/50 text-[11px] font-semibold text-slate-200"
              >
                {c.name}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="p-4 rounded-2xl bg-[#050A14] border border-blue-900/40 space-y-2">
        <div className="flex items-center gap-2 font-extrabold text-emerald-300">
          <PackageCheck className="w-4 h-4 text-emerald-400" />
          <span>
            {language === 'ar'
              ? 'الدفع عند الاستلام (COD)'
              : 'Paiement à la Livraison (COD)'}
          </span>
        </div>
        <p className="text-slate-300 text-xs leading-relaxed">
          {language === 'ar'
            ? 'لا تدفع شيئاً مسبقاً! استلم طردك، تحقق من مطابقة الجهاز وحالته، ثم ادفع نقداً لمندوب التوصيل بكل أمان.'
            : 'Aucun prépaiement requis : vérifiez votre colis à la réception avant de régler en espèces au livreur.'}
        </p>
      </div>

      <div className="p-4 rounded-2xl bg-[#050A14] border border-blue-900/40 space-y-2">
        <div className="flex items-center gap-2 font-extrabold text-amber-300">
          <ShieldCheck className="w-4 h-4 text-amber-400" />
          <span>
            {language === 'ar' ? 'الضمان وخدمة ما بعد البيع' : 'Garantie & SAV'}
          </span>
        </div>
        <p className="text-slate-300 text-xs leading-relaxed">
          {language === 'ar'
            ? warranty
              ? `مدة ضمان هذا المنتج: ${warranty}، مع متابعة مباشرة من متجر ${settings.storeName || 'TOP LAPTOP'}.`
              : 'مدة ضمان هذا المنتج غير مذكورة. اسألنا عنها عبر الهاتف أو واتساب قبل الطلب.'
            : warranty
            ? `Garantie ${warranty}, avec un suivi assuré par ${settings.storeName || 'TOP LAPTOP'}.`
            : "La durée de garantie de ce produit n'est pas indiquée. Demandez-la par téléphone ou WhatsApp avant de commander."}
        </p>
      </div>
    </div>
  );

  const tabDefinitions: {
    id: DetailTabId;
    labelFr: string;
    labelAr: string;
    icon: React.FC<{ className?: string }>;
    render: () => React.ReactNode;
  }[] = [
    {
      id: 'specs',
      labelFr: 'Spécifications Techniques',
      labelAr: 'المواصفات التقنية',
      icon: Sliders,
      render: renderSpecsContent,
    },
    {
      id: 'description',
      labelFr: 'Description Complète',
      labelAr: 'الوصف التفصيلي',
      icon: FileText,
      render: renderDescriptionContent,
    },
    {
      id: 'delivery',
      labelFr: 'Livraison & Garantie',
      labelAr: 'التوصيل والضمان',
      icon: Truck,
      render: renderDeliveryContent,
    },
  ];

  return (
    <main className="flex-1 w-full pb-44 md:pb-14">
      {/* Subtle Hero Ambient Glow */}
      <div className="relative overflow-hidden border-b border-blue-900/30 bg-gradient-to-b from-[#081020] via-[#060B15] to-[#030A14]">
        <div
          className="absolute -top-24 start-1/4 w-[480px] h-[240px] rounded-full blur-[130px] opacity-20 pointer-events-none"
          style={{ backgroundColor: activeTheme.accentColor }}
        />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-8 sm:pb-12 relative z-10">
          {/* Top Bar: Back Button + Breadcrumb + Share */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-5 mb-6 border-b border-blue-900/30">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={onBackToCatalog}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B1528] hover:bg-blue-950/80 text-slate-200 hover:text-cyan-300 border border-blue-900/50 text-xs font-bold transition-all cursor-pointer flex-shrink-0"
              >
                <BackIcon className="w-3.5 h-3.5" />
                <span>{language === 'ar' ? 'العودة' : 'Retour'}</span>
              </button>

              {/* Breadcrumbs: Home / Category / Product Name */}
              <nav
                aria-label="Breadcrumb"
                className="flex items-center gap-1.5 text-xs text-slate-400 min-w-0 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={onBackToCatalog}
                  className="inline-flex items-center gap-1 hover:text-cyan-300 transition-colors cursor-pointer flex-shrink-0"
                >
                  <Home className="w-3.5 h-3.5" />
                  <span>{t('navHome')}</span>
                </button>
                <BreadcrumbSeparator className="w-3.5 h-3.5 text-slate-600 flex-shrink-0" />
                <button
                  type="button"
                  onClick={() => onSelectCategory(product.category)}
                  className="hover:text-cyan-300 transition-colors font-medium cursor-pointer flex-shrink-0"
                >
                  {categoryLabel}
                </button>
                <BreadcrumbSeparator className="w-3.5 h-3.5 text-slate-600 flex-shrink-0" />
                <span className="text-slate-200 font-semibold truncate max-w-[160px] sm:max-w-xs md:max-w-md">
                  {product.name}
                </span>
              </nav>
            </div>

            <button
              type="button"
              onClick={handleShareLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B1528] hover:bg-blue-950/80 text-slate-300 hover:text-cyan-300 border border-blue-900/50 text-xs font-semibold transition-all cursor-pointer"
              title={language === 'ar' ? 'نسخ رابط المنتج' : 'Copier le lien du produit'}
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400 font-bold">
                    {language === 'ar' ? 'تم نسخ الرابط!' : 'Lien copié !'}
                  </span>
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {language === 'ar' ? 'مشاركة' : 'Partager'}
                  </span>
                </>
              )}
            </button>
          </div>

          {/* ABOVE THE FOLD: 2-Column Hero Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            {/* LEFT COLUMN: Visual Gallery */}
            <div className="lg:col-span-6 space-y-3.5 lg:sticky lg:top-28">
              <div
                onMouseEnter={() => setIsZoomHovering(true)}
                onMouseLeave={() => setIsZoomHovering(false)}
                onMouseMove={handleMouseMoveZoom}
                onClick={() => setIsLightboxOpen(true)}
                className="relative aspect-[16/11] rounded-3xl overflow-hidden bg-[#050A14] border border-blue-900/50 shadow-[0_20px_50px_rgba(0,0,0,0.65)] group cursor-zoom-in select-none"
              >
                <img
                  key={currentImage}
                  src={currentImage}
                  alt={product.name}
                  style={{
                    transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                    transform: isZoomHovering ? 'scale(1.85)' : 'scale(1)',
                  }}
                  className="w-full h-full object-cover object-center transition-transform duration-200 ease-out"
                />

                {/* Subtle top gradient for badge legibility */}
                <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/60 to-transparent pointer-events-none" />

                {/* Top-start Badges */}
                <div className="absolute top-3.5 start-3.5 flex flex-wrap items-center gap-2 z-10 pointer-events-none">
                  {discountPercent > 0 && (
                    <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-black tracking-wide shadow-lg">
                      -{discountPercent}%
                    </span>
                  )}
                  <span
                    className={`px-3 py-1 rounded-lg text-xs font-bold tracking-wide shadow-md ${
                      product.condition === 'new'
                        ? 'bg-blue-600/95 text-cyan-100 border border-blue-400/40'
                        : 'bg-amber-600/95 text-amber-100 border border-amber-400/40'
                    }`}
                  >
                    {product.condition === 'new' ? t('condNew') : t('condUsed')}
                  </span>
                </div>

                {/* Zoom hint pill */}
                <div className="absolute bottom-3.5 end-3.5 z-10 px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur-md border border-white/10 text-[11px] text-slate-200 flex items-center gap-1.5 pointer-events-none opacity-85 group-hover:opacity-100 transition-opacity">
                  <ZoomIn className="w-3.5 h-3.5 text-cyan-400" />
                  <span>
                    {language === 'ar' ? 'مرّر للتكبير • اضغط للعرض الكامل' : 'Survoler / Cliquer pour zoomer'}
                  </span>
                </div>

                {/* Image counter & prev/next arrows */}
                {galleryImages.length > 1 && (
                  <>
                    <div className="absolute bottom-3.5 start-3.5 z-10 px-2.5 py-1 rounded-lg bg-black/70 backdrop-blur-md border border-white/10 text-[11px] font-mono text-cyan-300 pointer-events-none">
                      {selectedImageIndex + 1} / {galleryImages.length}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedImageIndex((prev) =>
                          prev === 0 ? galleryImages.length - 1 : prev - 1
                        );
                      }}
                      className="absolute top-1/2 -translate-y-1/2 start-3 z-10 p-2.5 rounded-full bg-black/70 hover:bg-blue-600 text-white border border-white/15 transition-all cursor-pointer"
                      aria-label="Previous image"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedImageIndex((prev) =>
                          prev === galleryImages.length - 1 ? 0 : prev + 1
                        );
                      }}
                      className="absolute top-1/2 -translate-y-1/2 end-3 z-10 p-2.5 rounded-full bg-black/70 hover:bg-blue-600 text-white border border-white/15 transition-all cursor-pointer"
                      aria-label="Next image"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
              </div>

              {/* Clickable Thumbnail Strip */}
              {galleryImages.length > 1 && (
                <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                  {galleryImages.map((img, idx) => {
                    const active = selectedImageIndex === idx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedImageIndex(idx)}
                        className={`relative w-20 h-14 sm:w-24 sm:h-16 rounded-xl overflow-hidden border-2 transition-all flex-shrink-0 cursor-pointer ${
                          active
                            ? 'border-cyan-400 shadow-[0_0_15px_rgba(0,212,255,0.35)] scale-[1.03]'
                            : 'border-blue-900/50 opacity-60 hover:opacity-100'
                        }`}
                      >
                        <img src={img} alt="" className="w-full h-full object-cover" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* RIGHT COLUMN: Product Action Panel */}
            <div className="lg:col-span-6 space-y-5">
              {/* Category, Brand & SKU Badges */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSelectCategory(product.category)}
                  className="px-3 py-1 rounded-full text-xs font-bold bg-blue-950/80 hover:bg-blue-900/80 text-cyan-300 border border-cyan-500/30 transition-colors cursor-pointer"
                >
                  {categoryLabel}
                </button>
                {brand && (
                  <span className="px-2.5 py-1 rounded-full bg-[#0B1528] text-slate-200 border border-blue-900/50 text-xs font-mono font-bold">
                    {brand}
                  </span>
                )}
                <span className="text-[11px] text-slate-400 font-mono">
                  SKU: {product.sku}
                </span>
              </div>

              {product.discontinued && (
                <div className="p-3.5 rounded-xl bg-blue-950/60 border border-cyan-500/40 text-slate-200 text-xs sm:text-sm space-y-1">
                  <p className="font-bold text-cyan-300">
                    {language === 'ar'
                      ? 'هذا المنتج لم يعد معروضاً للبيع.'
                      : "Ce produit n'est plus commercialisé."}
                  </p>
                  <p className="text-slate-400">
                    {language === 'ar'
                      ? 'اكتشف المنتجات المشابهة المتوفرة أدناه.'
                      : 'Découvrez ci-dessous des produits similaires disponibles.'}
                  </p>
                </div>
              )}

              {/* Product Title */}
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white leading-tight tracking-tight">
                {product.name}
              </h1>

              {/* Stock Availability & Warranty Row */}
              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                {product.stock > 0 ? (
                  <span
                    className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border ${
                      isLowStock
                        ? 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                        : 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full animate-pulse ${
                        isLowStock ? 'bg-amber-400' : 'bg-emerald-400'
                      }`}
                    />
                    <span>
                      {isLowStock
                        ? language === 'ar'
                          ? 'كمية محدودة'
                          : 'Stock limité'
                        : t('inStock')}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-950/60 border border-rose-500/40 text-rose-300">
                    <span className="w-2 h-2 rounded-full bg-rose-400" />
                    <span>{zeroStockLabel(language)}</span>
                  </span>
                )}

                {warranty && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#0B1528] border border-blue-900/50 text-cyan-300">
                    <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                    <span>
                      {t('warranty')} {warranty}
                    </span>
                  </span>
                )}
              </div>

              {/* Price Block */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[#091122]/90 border border-blue-900/50 space-y-1.5">
                <div className="flex flex-wrap items-baseline gap-3">
                  <span
                    className="text-3xl sm:text-4xl font-black font-mono tracking-tight"
                    style={{ color: activeTheme.accentColor }}
                  >
                    {formatPrice(product.priceDZD)}
                  </span>

                  {discountAmount > 0 && product.originalPriceDZD && (
                    <span className="text-base sm:text-lg text-slate-500 line-through font-mono">
                      {formatPrice(product.originalPriceDZD)}
                    </span>
                  )}
                </div>

                {discountAmount > 0 && (
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-400">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {language === 'ar'
                        ? `وفّر ${formatPrice(discountAmount)} (${discountPercent}%)`
                        : `Économisez ${formatPrice(discountAmount)} (-${discountPercent}%)`}
                    </span>
                  </div>
                )}
              </div>

              {/* Quick Highlight Spec Bullets */}
              {quickHighlights.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {quickHighlights.map((hl, idx) => {
                    const Icon = hl.icon;
                    return (
                      <div
                        key={idx}
                        className="flex items-start gap-2.5 p-3 rounded-xl bg-[#070E1C] border border-blue-900/40"
                      >
                        <div className="w-7 h-7 rounded-lg bg-blue-950/80 border border-blue-800/40 flex items-center justify-center flex-shrink-0 mt-0.5">
                          <Icon className="w-3.5 h-3.5 text-cyan-400" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                            {hl.label}
                          </div>
                          <div className="text-xs font-bold text-white leading-snug break-words">
                            {hl.value}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Quantity Selector & Primary CTA Buttons */}
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-3">
                  {/* Quantity Selector */}
                  <div className="flex items-center bg-[#070E1C] border border-blue-900/60 rounded-xl p-1">
                    <button
                      type="button"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      disabled={!isOrderable(product)}
                      className="w-9 h-9 flex items-center justify-center text-slate-300 hover:text-white rounded-lg hover:bg-blue-900/40 font-bold text-base cursor-pointer disabled:opacity-40"
                      aria-label="Decrease quantity"
                    >
                      -
                    </button>
                    <span className="w-11 text-center font-black font-mono text-white text-sm">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setQuantity((q) => Math.min(maxCartQuantity(product), q + 1))
                      }
                      disabled={!isOrderable(product)}
                      className="w-9 h-9 flex items-center justify-center text-slate-300 hover:text-white rounded-lg hover:bg-blue-900/40 font-bold text-base cursor-pointer disabled:opacity-40"
                      aria-label="Increase quantity"
                    >
                      +
                    </button>
                  </div>

                  {/* Add to Cart Button */}
                  <button
                    type="button"
                    disabled={!isOrderable(product)}
                    onClick={handleAddMainToCart}
                    className={`flex-1 min-w-[180px] py-3 px-5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all cursor-pointer ${
                      !isOrderable(product)
                        ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        : justAddedMain || isItemInCart
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-md'
                        : 'bg-[#0E1C36] hover:bg-[#14274A] text-white border border-cyan-500/40'
                    }`}
                  >
                    {justAddedMain ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>
                          {language === 'ar' ? 'تمت الإضافة إلى السلة!' : 'Ajouté au panier !'}
                        </span>
                      </>
                    ) : isItemInCart ? (
                      <>
                        <ShoppingCart className="w-4 h-4" />
                        <span>
                          {language === 'ar' ? 'في السلة — أضف المزيد' : 'Déjà au panier (+ Ajouter)'}
                        </span>
                      </>
                    ) : (
                      <>
                        <ShoppingCart className="w-4 h-4" />
                        <span>{t('addToCart')}</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Primary Order Now CTA */}
                <button
                  type="button"
                  disabled={!isOrderable(product)}
                  onClick={handleOrderNow}
                  className={`w-full py-4 px-5 rounded-2xl font-black text-sm sm:text-base flex items-center justify-center gap-2.5 transition-all transform active:scale-[0.99] cursor-pointer ${
                    !isOrderable(product)
                      ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                      : 'text-white shadow-[0_0_28px_rgba(0,212,255,0.35)] hover:brightness-110'
                  }`}
                  style={
                    isOrderable(product)
                      ? {
                          background: `linear-gradient(135deg, ${activeTheme.primaryColor}, ${activeTheme.accentColor})`,
                        }
                      : undefined
                  }
                >
                  <Truck className="w-5 h-5" />
                  <span>
                    {language === 'ar'
                      ? `اطلب الآن — توصيل 69 ولاية (${formatPrice(mainLineTotal)})`
                      : `Commander maintenant — 69 Wilayas (${formatPrice(mainLineTotal)})`}
                  </span>
                </button>

                {/* WhatsApp Direct Order */}
                <button
                  type="button"
                  onClick={handleWhatsAppOrder}
                  className="w-full py-3 px-4 rounded-xl bg-[#0B2516] hover:bg-[#0E321E] border border-green-500/50 text-green-300 hover:text-green-200 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4 text-green-400" />
                  <span>{t('orderWhatsApp')}</span>
                </button>
              </div>

              {/* Compact Trust Badges */}
              <div className="grid grid-cols-3 gap-2.5 pt-2">
                <div className="p-2.5 sm:p-3 rounded-xl bg-[#070E1C] border border-blue-900/40 text-center space-y-1">
                  <Truck className="w-4 h-4 text-cyan-400 mx-auto" />
                  <div className="text-[11px] font-extrabold text-white">
                    {language === 'ar' ? 'توصيل 69 ولاية' : 'Livraison 69 Wilayas'}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {language === 'ar' ? 'الدفع عند الاستلام' : 'Paiement à la livraison'}
                  </div>
                </div>
                <div className="p-2.5 sm:p-3 rounded-xl bg-[#070E1C] border border-blue-900/40 text-center space-y-1">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 mx-auto" />
                  <div className="text-[11px] font-extrabold text-white">
                    {warranty
                      ? language === 'ar' ? 'ضمان' : 'Garantie'
                      : language === 'ar' ? 'خدمة ما بعد البيع' : 'Service après-vente'}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {warranty || (language === 'ar' ? 'هاتف وواتساب' : 'Téléphone & WhatsApp')}
                  </div>
                </div>
                <div className="p-2.5 sm:p-3 rounded-xl bg-[#070E1C] border border-blue-900/40 text-center space-y-1">
                  <PackageCheck className="w-4 h-4 text-amber-400 mx-auto" />
                  <div className="text-[11px] font-extrabold text-white">
                    {language === 'ar' ? 'مفحوص قبل الإرسال' : 'Vérifié avant envoi'}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {language === 'ar' ? 'معاينة الطرد متاحة' : 'Vérification colis'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MAIN CONTENT CONTAINER BELOW HERO */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-10 space-y-12">
        {/* SECTION 3: SMART ACCESSORY RECOMMENDATIONS (FREQUENTLY BOUGHT TOGETHER) */}
        {smartAccessories.length > 0 && isOrderable(product) && (
          <section className="rounded-3xl bg-gradient-to-br from-[#091224] via-[#070E1C] to-[#060A14] border border-cyan-500/30 p-5 sm:p-7 shadow-[0_12px_40px_rgba(0,0,0,0.45)] space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-blue-900/40 pb-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-cyan-400 mb-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {language === 'ar'
                      ? 'ملحقات مقترحة'
                      : 'Suggestions'}
                  </span>
                </div>
                <h2 className="text-lg sm:text-2xl font-black text-white">
                  {language === 'ar'
                    ? 'أكمل تجهيزك — إكسسوارات وبرامج مقترحة'
                    : 'Complétez votre configuration — Accessoires recommandés'}
                </h2>
              </div>
              <p className="text-xs text-slate-400">
                {language === 'ar'
                  ? 'اختر الملحقات المناسبة وأضفها مع جهازك بضغطة واحدة'
                  : 'Sélectionnez vos accessoires et ajoutez tout au panier en un clic'}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Accessory Cards List */}
              <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {smartAccessories.map((acc) => {
                  const isChecked = selectedAccessoryIds.includes(acc.id);
                  return (
                    <div
                      key={acc.id}
                      onClick={() => toggleAccessory(acc.id)}
                      className={`group relative rounded-2xl p-3.5 border transition-all cursor-pointer flex items-center gap-3.5 ${
                        isChecked
                          ? 'bg-blue-950/50 border-cyan-400 shadow-[0_0_20px_rgba(0,212,255,0.15)]'
                          : 'bg-[#050A14]/90 border-blue-900/40 hover:border-blue-500/50'
                      }`}
                    >
                      {/* Interactive Checkbox */}
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleAccessory(acc.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="sr-only"
                        aria-label={acc.name}
                      />
                      <div
                        className={`w-5 h-5 rounded-md border flex items-center justify-center flex-shrink-0 transition-colors ${
                          isChecked
                            ? 'bg-cyan-400 border-cyan-400 text-black'
                            : 'bg-[#091122] border-slate-600 group-hover:border-cyan-400'
                        }`}
                      >
                        {isChecked && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>

                      {/* Thumbnail */}
                      <div className="w-16 h-14 rounded-xl overflow-hidden bg-black/60 border border-blue-900/40 flex-shrink-0">
                        <img
                          src={acc.images?.[0] || FALLBACK_IMAGE}
                          alt={acc.name}
                          className="w-full h-full object-cover"
                        />
                      </div>

                      {/* Info */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-mono text-cyan-400 block truncate">
                            {getCategoryLabel(acc.category, language)}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectProduct(acc);
                            }}
                            className="text-[10px] text-slate-400 hover:text-cyan-300 underline flex-shrink-0 cursor-pointer"
                          >
                            {language === 'ar' ? 'التفاصيل' : 'Détails'}
                          </button>
                        </div>
                        <div
                          className="text-xs sm:text-sm font-bold text-white group-hover:text-cyan-300 text-start line-clamp-1 transition-colors"
                          title={acc.name}
                        >
                          {acc.name}
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-1">
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-xs sm:text-sm font-black font-mono text-cyan-300">
                              {formatPrice(acc.priceDZD)}
                            </span>
                            {acc.originalPriceDZD && acc.originalPriceDZD > acc.priceDZD && (
                              <span className="text-[10px] text-slate-500 line-through font-mono">
                                {acc.originalPriceDZD.toLocaleString('fr-DZ')}
                              </span>
                            )}
                          </div>

                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold transition-colors ${
                              isChecked
                                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                                : 'bg-blue-950/80 text-slate-300 border border-blue-800/40 group-hover:text-white'
                            }`}
                          >
                            {isChecked ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>{language === 'ar' ? 'مضاف' : 'Sélectionné'}</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3 h-3" />
                                <span>{language === 'ar' ? 'أضف' : 'Ajouter'}</span>
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Dynamic Bundle Summary Box */}
              <div className="lg:col-span-4 rounded-2xl bg-[#050A14] border border-blue-900/60 p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="text-xs font-black uppercase tracking-wider text-slate-300 border-b border-blue-900/40 pb-2.5 flex items-center justify-between">
                    <span>{language === 'ar' ? 'ملخص الباقة المختارة' : 'Résumé du Pack'}</span>
                    <span className="px-2 py-0.5 rounded-full bg-blue-950 text-cyan-300 font-mono text-[11px]">
                      {1 + selectedAccessories.length}{' '}
                      {language === 'ar' ? 'عناصر' : 'article(s)'}
                    </span>
                  </div>

                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2 text-slate-300">
                      <span className="truncate">
                        {product.name} {quantity > 1 ? `(×${quantity})` : ''}
                      </span>
                      <span className="font-mono font-bold text-white flex-shrink-0">
                        {formatPrice(mainLineTotal)}
                      </span>
                    </div>

                    {selectedAccessories.length > 0 ? (
                      selectedAccessories.map((acc) => (
                        <div
                          key={acc.id}
                          className="flex items-center justify-between gap-2 text-cyan-200/90"
                        >
                          <span className="truncate">+ {acc.name}</span>
                          <span className="font-mono font-semibold flex-shrink-0">
                            {formatPrice(acc.priceDZD)}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="text-[11px] text-slate-500 italic">
                        {language === 'ar'
                          ? 'لم يتم تحديد أي إكسسوار إضافي بعد.'
                          : 'Aucun accessoire supplémentaire sélectionné.'}
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-blue-900/50 space-y-3">
                  <div>
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs text-slate-400 font-semibold">
                        {language === 'ar' ? 'الإجمالي الكلي:' : 'Total combiné :'}
                      </span>
                      <span
                        className="text-xl sm:text-2xl font-black font-mono"
                        style={{ color: activeTheme.accentColor }}
                      >
                        {formatPrice(combinedBundleTotal)}
                      </span>
                    </div>
                    {combinedBundleSavings > 0 && (
                      <div className="text-[11px] text-emerald-400 font-semibold text-end mt-0.5">
                        {language === 'ar'
                          ? `إجمالي التوفير: ${formatPrice(combinedBundleSavings)}`
                          : `Économie totale : ${formatPrice(combinedBundleSavings)}`}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={handleAddBundleWithoutLeaving}
                    className="w-full py-3.5 px-4 rounded-xl font-black text-xs sm:text-sm text-black bg-cyan-400 hover:bg-cyan-300 transition-all flex items-center justify-center gap-2 shadow-[0_0_20px_rgba(0,212,255,0.3)] cursor-pointer"
                  >
                    <ShoppingCart className="w-4 h-4" />
                    <span>
                      {selectedAccessories.length > 0
                        ? language === 'ar'
                          ? `إضافة الكل للسلة (${1 + selectedAccessories.length})`
                          : `Ajouter les ${1 + selectedAccessories.length} articles au panier`
                        : t('addToCart')}
                    </span>
                  </button>

                  {bundleAddedFeedback && (
                    <div className="p-2.5 rounded-xl bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 text-xs flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-bold">
                        <Check className="w-4 h-4 flex-shrink-0" />
                        <span>
                          {language === 'ar'
                            ? 'تمت إضافة الباقة إلى السلة!'
                            : 'Sélection ajoutée au panier !'}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsCartOpen(true)}
                        className="underline font-extrabold text-white hover:text-cyan-300 cursor-pointer flex-shrink-0"
                      >
                        {language === 'ar' ? 'عرض السلة' : 'Voir le panier'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* SECTION 2B: BELOW-THE-FOLD TABS (DESKTOP) & ACCORDIONS (MOBILE) */}
        <section className="rounded-3xl bg-[#091122] border border-blue-900/40 overflow-hidden shadow-xl">
          {/* Desktop Interactive Tabs Header */}
          <div className="hidden md:flex items-center border-b border-blue-900/40 bg-[#060C18] px-4 pt-3 gap-2">
            {tabDefinitions.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-5 py-3 rounded-t-2xl font-bold text-sm flex items-center gap-2 border-t border-x transition-all cursor-pointer ${
                    isActive
                      ? 'bg-[#091122] text-cyan-300 border-blue-800/60 -mb-px'
                      : 'bg-transparent text-slate-400 hover:text-white border-transparent'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{language === 'ar' ? tab.labelAr : tab.labelFr}</span>
                </button>
              );
            })}
          </div>

          {/* Desktop Active Tab Body */}
          <div className="hidden md:block p-6 lg:p-8">
            {tabDefinitions.find((tDef) => tDef.id === activeTab)?.render()}
          </div>

          {/* Mobile Collapsible Accordions */}
          <div className="md:hidden divide-y divide-blue-900/40">
            {tabDefinitions.map((tab) => {
              const Icon = tab.icon;
              const isOpen = openAccordions[tab.id];
              return (
                <div key={tab.id}>
                  <button
                    type="button"
                    onClick={() => toggleMobileAccordion(tab.id)}
                    className="w-full px-5 py-4 flex items-center justify-between text-start font-bold text-sm text-white bg-[#070E1C] cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 text-cyan-400" />
                      <span>{language === 'ar' ? tab.labelAr : tab.labelFr}</span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-cyan-400' : ''
                      }`}
                    />
                  </button>
                  {isOpen && <div className="p-4 bg-[#091122]">{tab.render()}</div>}
                </div>
              );
            })}
          </div>
        </section>

        {/* SECTION 4: RELATED PRODUCTS HORIZONTAL CAROUSEL STRIP */}
        {relatedProducts.length > 0 && (
          <section className="space-y-5">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-[11px] font-mono font-bold uppercase tracking-widest text-cyan-400 mb-1">
                  {language === 'ar' ? 'منتجات قد تعجبك' : 'Sélection Similaire'}
                </div>
                <h2 className="text-xl sm:text-2xl font-black text-white">
                  {language === 'ar' ? 'منتجات مشابهة في نفس الفئة' : 'Produits Similaires & Alternatives'}
                </h2>
              </div>

              {/* Desktop Left / Right Carousel Arrows */}
              <div className="hidden sm:flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => scrollCarousel('prev')}
                  className="p-2.5 rounded-xl bg-[#091122] hover:bg-blue-950 text-slate-200 hover:text-cyan-300 border border-blue-900/50 transition-colors cursor-pointer"
                  aria-label="Scroll previous"
                >
                  {language === 'ar' ? (
                    <ChevronRight className="w-4 h-4" />
                  ) : (
                    <ChevronLeft className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => scrollCarousel('next')}
                  className="p-2.5 rounded-xl bg-[#091122] hover:bg-blue-950 text-slate-200 hover:text-cyan-300 border border-blue-900/50 transition-colors cursor-pointer"
                  aria-label="Scroll next"
                >
                  {language === 'ar' ? (
                    <ChevronLeft className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div
              ref={carouselRef}
              className="flex gap-4 overflow-x-auto snap-x snap-mandatory scroll-smooth pb-3 -mx-1 px-1"
            >
              {relatedProducts.map((rel) => (
                <div
                  key={rel.id}
                  onClick={() => onSelectProduct(rel)}
                  className="snap-start flex-shrink-0 w-[265px] sm:w-[290px] rounded-2xl bg-[#091122] border border-blue-900/40 hover:border-cyan-400/60 transition-all duration-300 overflow-hidden cursor-pointer group flex flex-col justify-between shadow-lg"
                >
                  <div>
                    <div className="relative aspect-[16/10] bg-black/50 overflow-hidden">
                      <img
                        src={rel.images?.[0] || FALLBACK_IMAGE}
                        alt={rel.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                      <div className="absolute top-2.5 start-2.5 flex items-center gap-1.5">
                        {rel.originalPriceDZD && rel.originalPriceDZD > rel.priceDZD && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-600 text-[10px] font-black text-white">
                            {t('promoBadge')}
                          </span>
                        )}
                        {brandLabel(rel) && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-900/85 text-[10px] font-mono font-bold text-cyan-300 border border-blue-500/30">
                            {brandLabel(rel)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-4 space-y-2">
                      <div className="text-[10px] font-mono text-slate-400 uppercase">
                        {getCategoryLabel(rel.category, language)}
                      </div>
                      <h3 className="text-sm font-bold text-white group-hover:text-cyan-300 transition-colors line-clamp-2 leading-snug min-h-[2.5rem]">
                        {rel.name}
                      </h3>
                      {(rel.processor || rel.digitalDetails?.licenseType || rel.bagDetails?.material) && (
                        <div className="text-[11px] text-slate-400 truncate font-mono">
                          {rel.processor ||
                            rel.digitalDetails?.licenseType ||
                            rel.bagDetails?.material}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="px-4 pb-4 pt-2 border-t border-blue-900/30 flex items-end justify-between gap-2">
                    <div>
                      {rel.originalPriceDZD && rel.originalPriceDZD > rel.priceDZD && (
                        <span className="text-[10px] text-slate-500 line-through block font-mono">
                          {rel.originalPriceDZD.toLocaleString('fr-DZ')} {t('dzd')}
                        </span>
                      )}
                      <span
                        className="text-sm sm:text-base font-black font-mono"
                        style={{ color: activeTheme.accentColor }}
                      >
                        {formatPrice(rel.priceDZD)}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-cyan-400 group-hover:translate-x-0.5 transition-transform">
                      {language === 'ar' ? 'عرض المنتج ←' : 'Voir →'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* MOBILE STICKY BOTTOM PURCHASE BAR */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#070E1C]/95 backdrop-blur-lg border-t border-cyan-500/30 px-3.5 py-2.5 shadow-[0_-10px_30px_rgba(0,0,0,0.7)] nf-badge-safe-pad">
        <div className="flex items-center justify-between gap-3 max-w-lg mx-auto">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={currentImage}
              alt=""
              className="w-10 h-10 rounded-lg object-cover border border-blue-900/50 flex-shrink-0"
            />
            <div className="min-w-0">
              <div className="text-[11px] text-slate-300 font-semibold truncate">
                {product.name}
              </div>
              <div
                className="text-sm font-black font-mono leading-tight"
                style={{ color: activeTheme.accentColor }}
              >
                {formatPrice(product.priceDZD * quantity)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              disabled={!isOrderable(product)}
              onClick={handleAddMainToCart}
              className="p-2.5 rounded-xl bg-[#0F1E38] border border-cyan-500/40 text-cyan-300 disabled:opacity-40 cursor-pointer"
              aria-label={t('addToCart')}
            >
              {justAddedMain ? <Check className="w-4 h-4 text-emerald-400" /> : <ShoppingCart className="w-4 h-4" />}
            </button>
            <button
              type="button"
              disabled={!isOrderable(product)}
              onClick={handleOrderNow}
              className="px-4 py-2.5 rounded-xl font-black text-xs text-white shadow-lg disabled:bg-slate-800 disabled:text-slate-500 cursor-pointer"
              style={
                isOrderable(product)
                  ? {
                      background: `linear-gradient(135deg, ${activeTheme.primaryColor}, ${activeTheme.accentColor})`,
                    }
                  : undefined
              }
            >
              {isOrderable(product)
                ? language === 'ar'
                  ? 'اطلب الآن'
                  : 'Commander'
                : language === 'ar'
                ? 'غير متوفر للبيع'
                : 'Plus commercialisé'}
            </button>
          </div>
        </div>
      </div>

      {/* FULLSCREEN IMAGE LIGHTBOX FOR TAP/CLICK ZOOM */}
      {isLightboxOpen && (
        <div
          onClick={() => setIsLightboxOpen(false)}
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setIsLightboxOpen(false)}
            className="absolute top-5 end-5 p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label="Close zoom preview"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={currentImage}
            alt={product.name}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] object-contain rounded-2xl shadow-2xl"
          />
        </div>
      )}
    </main>
  );
};
