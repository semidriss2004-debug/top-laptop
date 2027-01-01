import React, { lazy, Suspense, useState, useMemo, useRef, useEffect } from 'react';
import { CATEGORY_ICONS, accentOf } from './components/categoryVisuals';
import { readAdminViewState, saveAdminViewState, clearAdminViewState } from './utils/adminViewState';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { StoreProvider, useStore } from './context/StoreContext';
import { CartProvider, useCart } from './context/CartContext';
import { Header } from './components/Header';
import { Hero } from './components/Hero';
import { Filters } from './components/Filters';
import { ProductCard } from './components/ProductCard';
import { ProductLandingPage } from './components/ProductLandingPage';
import { CartDrawer } from './components/CartDrawer';
import { CheckoutModal } from './components/CheckoutModal';
import { OrderConfirmationModal } from './components/OrderConfirmationModal';
import { OrderTrackingModal } from './components/OrderTrackingModal';
import { ContactModal } from './components/ContactModal';
import { AdminLoginModal } from './components/admin/AdminLoginModal';
import { Footer } from './components/Footer';
import { Product, Order } from './types';
import { trackPageView } from './utils/metaPixel';
import {
  buildCategoryUrl,
  buildPolicyUrl,
  getCategoryParamFromLocation,
  getPolicyFromLocation,
  getProductParamFromLocation,
  isUnknownLocationPath,
  pushCategoryRoute,
  pushHomeRoute,
  pushProductRoute,
} from './utils/productRouting';
import { getCategoryLabel } from './utils/productRecommendations';
import { markProductPagePending, updateSeoMetadata } from './utils/seo';
import { readInitialProduct } from './utils/initialProduct';
import { getListingState, getProductRouteState, resolveRouteProduct } from './utils/productRouteState';
import { buildSearchIndex, matchesKeywords, splitSearchKeywords } from './utils/searchSuggestions';
import {
  Laptop,
  Frown,
  Eye,
  X,
  Check,
  ArrowUpDown,
  RotateCcw,
} from 'lucide-react';
import { hasRealDiscount } from './utils/pricing';
import { useBackButtonClose } from './utils/backButton';
import { NotFoundPage } from './components/NotFoundPage';
import { CatalogueUnavailable } from './components/CatalogueUnavailable';
import { onCategoriesChange } from './utils/categoryRegistry';
import { isPlainLeftClick } from './utils/linkClick';
import { PolicyPage } from './components/PolicyPage';
import { POLICIES, POLICIES_CONFIRMED, type PolicyId } from './data/policies';
import { categoriesWithProducts } from './utils/storefront';

const ADMIN_RELOAD_KEY = 'top_laptop_admin_reload';

// The admin panel is a large download that customers never need. A tab left open
// across a deploy asks for a file that is gone: reload once to get the new one.
const AdminDashboard = lazy(async () => {
  try {
    const module = await import('./components/admin/AdminDashboard');
    sessionStorage.removeItem(ADMIN_RELOAD_KEY);
    return { default: module.AdminDashboard };
  } catch (error) {
    if (sessionStorage.getItem(ADMIN_RELOAD_KEY)) throw error;
    sessionStorage.setItem(ADMIN_RELOAD_KEY, '1');
    window.location.reload();
    return new Promise<never>(() => {});
  }
});

type SortOption = 'default' | 'newest' | 'price_asc' | 'price_desc' | 'promo';

const NO_PRODUCTS: Product[] = [];

const StorefrontContent: React.FC = () => {
  // `products` includes discontinued items (their URLs stay live); listings use the catalogue.
  const {
    products: storedProducts,
    catalogProducts,
    isCatalogueMissing,
    catalogStatus,
    refreshFromCloud,
    activeCategories,
    isAdminAuthenticated,
    settings,
    deliveryCompanies,
  } = useStore();
  // The built-in demo products are never shown to visitors.
  const products = isCatalogueMissing ? NO_PRODUCTS : storedProducts;
  const { addToCart, isCartOpen, setIsCartOpen } = useCart();
  const { t, language } = useLanguage();
  const { activeTheme, previewThemeId, stopPreview, setTheme } = useTheme();

  // Dynamic price ceiling so high-value laptops are never hidden by the slider
  const priceCeiling = useMemo(() => {
    const highest = products.reduce((max, p) => Math.max(max, p.priceDZD || 0), 600000);
    return Math.ceil(highest / 50000) * 50000;
  }, [products]);

  // Search, Filter & Sort States
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategoryState] = useState<string>(
    () => getCategoryParamFromLocation() || 'all'
  );
  const [selectedBrand, setSelectedBrand] = useState('all');
  const [selectedCondition, setSelectedCondition] = useState('all');
  const [maxPrice, setMaxPrice] = useState<number>(priceCeiling);
  const [isPriceManuallyFiltered, setIsPriceManuallyFiltered] = useState(false);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('default');

  const setSelectedCategory = (cat: string) => {
    setSelectedCategoryState(cat);
    if (!getProductParamFromLocation()) {
      pushCategoryRoute(cat);
    }
  };

  useEffect(() => {
    if (!isPriceManuallyFiltered) {
      setMaxPrice(priceCeiling);
    }
  }, [priceCeiling, isPriceManuallyFiltered]);

  // Routing & Modal States
  const [routeProductParam, setRouteProductParam] = useState<string | null>(() =>
    getProductParamFromLocation()
  );
  const [policy, setPolicy] = useState<PolicyId | null>(() => getPolicyFromLocation());
  const [isUnknownRoute, setIsUnknownRoute] = useState<boolean>(() => isUnknownLocationPath());
  // An unknown address may be a category that is still loading from the cloud:
  // wait a moment before showing "page not found".
  const [isUnknownSettled, setIsUnknownSettled] = useState(false);
  useEffect(() => {
    if (!isUnknownRoute) {
      setIsUnknownSettled(false);
      return;
    }
    const timer = setTimeout(() => setIsUnknownSettled(true), 1500);
    return () => clearTimeout(timer);
  }, [isUnknownRoute]);
  const [isCatalogSlow, setIsCatalogSlow] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [isTrackingOpen, setIsTrackingOpen] = useState(false);
  const [isContactOpen, setIsContactOpen] = useState(false);
  // After a refresh, return to the admin panel if it was open in this tab. If the
  // session expired meanwhile, ask for the login again, then return to it.
  const [isAdminViewOpen, setIsAdminViewOpenState] = useState(() => readAdminViewState().open);
  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState(false);
  const setIsAdminViewOpen = (open: boolean) => {
    setIsAdminViewOpenState(open);
    if (open) saveAdminViewState({ open: true });
    else clearAdminViewState();
  };
  // The phone's Back button closes the open panel instead of leaving the site.
  useBackButtonClose(isCartOpen, () => setIsCartOpen(false));
  useBackButtonClose(isCheckoutOpen, () => setIsCheckoutOpen(false));
  useBackButtonClose(Boolean(confirmedOrder), () => setConfirmedOrder(null));
  useBackButtonClose(isTrackingOpen, () => setIsTrackingOpen(false));
  useBackButtonClose(isContactOpen, () => setIsContactOpen(false));
  useBackButtonClose(isAdminLoginOpen, () => {
    setIsAdminLoginOpen(false);
    if (!isAdminAuthenticated) setIsAdminViewOpen(false);
  });
  useEffect(() => {
    if (isAdminViewOpen && !isAdminAuthenticated) setIsAdminLoginOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync URL pathname / browser back-forward with React route state
  useEffect(() => {
    const syncRoute = () => {
      const prodParam = getProductParamFromLocation();
      setRouteProductParam(prodParam);
      setIsUnknownRoute(isUnknownLocationPath());
      setPolicy(getPolicyFromLocation());
      if (!prodParam) {
        const catParam = getCategoryParamFromLocation();
        setSelectedCategoryState(catParam || 'all');
      }
    };
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('toplaptop:routechange', syncRoute);
    // Categories made in the admin panel arrive from the cloud after the first
    // render; check the address again so their links open the right page.
    const stopCategoryWatch = onCategoriesChange(syncRoute);
    return () => {
      stopCategoryWatch();
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('toplaptop:routechange', syncRoute);
    };
  }, []);

  const activeProduct = useMemo(
    () =>
      resolveRouteProduct({
        products,
        initialProduct: readInitialProduct(),
        routeParam: routeProductParam,
        catalogStatus,
      }),
    [products, routeProductParam, catalogStatus]
  );
  const productRouteState = getProductRouteState({
    routeParam: routeProductParam,
    hasProduct: Boolean(activeProduct),
    catalogStatus,
    isSlow: isCatalogSlow,
  });

  // On a very slow connection, offer a retry instead of an endless loading screen.
  const isProductPending = productRouteState === 'loading' || productRouteState === 'unavailable';
  const listingState = getListingState({ isCatalogueMissing, catalogStatus, isSlow: isCatalogSlow });
  const isWaitingForCatalogue = isProductPending || isCatalogueMissing;
  useEffect(() => {
    setIsCatalogSlow(false);
    if (!isWaitingForCatalogue) return;
    const timer = setTimeout(() => setIsCatalogSlow(true), 15000);
    return () => clearTimeout(timer);
  }, [routeProductParam, isWaitingForCatalogue]);

  // Synchronize dynamic SEO metadata, Canonical URLs, Open Graph/Twitter cards, and Schema.org JSON-LD
  useEffect(() => {
    // The catalogue has not answered yet: keep the page indexable under its own
    // address. "Not found" is only said once the live catalogue has arrived.
    if (isProductPending && routeProductParam && !isAdminViewOpen) {
      markProductPagePending(routeProductParam);
      return;
    }
    const activeCat: Product['category'] | null =
      !routeProductParam && !isUnknownRoute && selectedCategory !== 'all'
        ? (selectedCategory as Product['category'])
        : null;
    const isNotFound =
      (isUnknownRoute && isUnknownSettled) || productRouteState === 'not-found';
    const isPrivateOverlay = Boolean(
      isAdminLoginOpen || isCheckoutOpen || isCartOpen || isTrackingOpen || confirmedOrder
    );

    updateSeoMetadata({
      product: activeProduct,
      allProducts: catalogProducts,
      category: activeCat,
      categoryLabel: activeCat ? getCategoryLabel(activeCat, language) : '',
      language,
      settings,
      deliveryCompanies,
      page: policy
        ? {
            title: POLICIES[policy][language].title,
            description: POLICIES[policy][language].description,
            path: buildPolicyUrl(policy),
            noindex: !POLICIES_CONFIRMED,
          }
        : null,
      isNotFound,
      isAdminView: Boolean(isAdminViewOpen && isAdminAuthenticated),
      isPrivateOverlay,
    });
  }, [
    activeProduct,
    products,
    selectedCategory,
    routeProductParam,
    policy,
    isUnknownRoute,
    isUnknownSettled,
    isProductPending,
    productRouteState,
    language,
    settings,
    deliveryCompanies,
    isAdminViewOpen,
    isAdminAuthenticated,
    isAdminLoginOpen,
    isCheckoutOpen,
    isCartOpen,
    isTrackingOpen,
    confirmedOrder,
  ]);

  const isFirstRenderRef = useRef(true);
  useEffect(() => {
    if (isFirstRenderRef.current) {
      // If user landed directly on /category/:cat, smoothly scroll to catalog view
      if (getCategoryParamFromLocation()) {
        setTimeout(() => {
          scrollCatalogIntoView();
        }, 120);
      }
      isFirstRenderRef.current = false;
      return;
    }
    trackPageView();
  }, [selectedCategory, selectedCondition, isTrackingOpen, isAdminViewOpen, routeProductParam]);

  const catalogRef = useRef<HTMLDivElement>(null);

  // Scroll so the catalog starts just under the sticky header (scrollIntoView
  // would put its title behind the header).
  const scrollCatalogIntoView = () => {
    const catalog = catalogRef.current;
    if (!catalog) return;
    const header = document.querySelector('header');
    const headerHeight = header ? header.getBoundingClientRect().height : 0;
    const top = catalog.getBoundingClientRect().top + window.scrollY - headerHeight;
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
  };

  const handleOpenProductPage = (product: Product) => {
    pushProductRoute(product, products);
  };

  const handleGoHome = () => {
    setSelectedCategoryState('all');
    pushHomeRoute();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToCatalog = () => {
    if (getProductParamFromLocation()) {
      pushCategoryRoute(selectedCategory);
      setTimeout(() => {
        scrollCatalogIntoView();
      }, 60);
      return;
    }
    scrollCatalogIntoView();
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('all');
    setSelectedBrand('all');
    setSelectedCondition('all');
    setIsPriceManuallyFiltered(false);
    setMaxPrice(priceCeiling);
    setInStockOnly(false);
    setSortBy('default');
  };

  // Searchable text of each product (names, specs, category names and everyday words)
  const searchIndex = useMemo(
    () => buildSearchIndex(catalogProducts, activeCategories),
    [catalogProducts, activeCategories]
  );

  // Filtered & Sorted Products
  const filteredProducts = useMemo(() => {
    // Same matching as the suggestions under the search box (see utils/searchSuggestions).
    const keywords = splitSearchKeywords(searchQuery);

    const matched = catalogProducts.filter(product => {
      let matchesSearch = true;
      if (keywords.length > 0) {
        matchesSearch = matchesKeywords(searchIndex.get(product.id) || '', keywords);
      }

      const matchesCategory = selectedCategory === 'all' || product.category === selectedCategory;
      const matchesBrand = selectedBrand === 'all' || product.brand === selectedBrand;
      const matchesCondition = selectedCondition === 'all' || product.condition === selectedCondition;
      const matchesPrice = !isPriceManuallyFiltered || product.priceDZD <= maxPrice;
      const matchesStock = !inStockOnly || product.stock > 0;

      return matchesSearch && matchesCategory && matchesBrand && matchesCondition && matchesPrice && matchesStock;
    });

    const sorted = [...matched];
    if (sortBy === 'price_asc') {
      sorted.sort((a, b) => a.priceDZD - b.priceDZD);
    } else if (sortBy === 'price_desc') {
      sorted.sort((a, b) => b.priceDZD - a.priceDZD);
    } else if (sortBy === 'newest') {
      sorted.sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
      );
    } else if (sortBy === 'promo') {
      sorted.sort((a, b) => {
        const discA = hasRealDiscount(a) ? (a.originalPriceDZD as number) - a.priceDZD : 0;
        const discB = hasRealDiscount(b) ? (b.originalPriceDZD as number) - b.priceDZD : 0;
        return discB - discA;
      });
    }

    return sorted;
  }, [
    products,
    catalogProducts,
    searchIndex,
    searchQuery,
    selectedCategory,
    selectedBrand,
    selectedCondition,
    maxPrice,
    isPriceManuallyFiltered,
    inStockOnly,
    sortBy
  ]);

  const handleAdminClick = () => {
    if (isAdminAuthenticated) {
      setIsAdminViewOpen(true);
    } else {
      setIsAdminLoginOpen(true);
    }
  };

  if (isAdminViewOpen && isAdminAuthenticated) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-[#030A14]" aria-busy="true" />}>
        <AdminDashboard onBackToStore={() => setIsAdminViewOpen(false)} />
      </Suspense>
    );
  }

  // Quick Department Cards (categories marked "featured" in the admin panel)
  const departmentCards = categoriesWithProducts(activeCategories, catalogProducts)
    .filter(c => c.featured)
    .map(c => ({
      id: c.id,
      titleAr: c.nameAr,
      titleFr: c.nameFr,
      subAr: c.taglineAr || '',
      subFr: c.taglineFr || '',
      icon: CATEGORY_ICONS[c.icon] || CATEGORY_ICONS.tag,
      accent: accentOf(c.accent).card,
      count: catalogProducts.filter(p => p.category === c.id).length
    }));

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    selectedCategory !== 'all' ||
    selectedBrand !== 'all' ||
    selectedCondition !== 'all' ||
    isPriceManuallyFiltered ||
    inStockOnly ||
    sortBy !== 'default';

  return (
    <div className="min-h-screen bg-[#030A14] text-slate-100 flex flex-col selection:bg-cyan-500 selection:text-black">
      {/* Theme Live Preview Alert Banner */}
      {previewThemeId && (
        <div className="bg-gradient-to-r from-amber-600 via-amber-500 to-orange-600 text-black px-4 py-2 font-bold text-xs flex items-center justify-between sticky top-0 z-50 shadow-lg">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 animate-pulse" />
            <span>
              {language === 'ar' ? 'وضع معاينة المظهر:' : 'Mode Prévisualisation du Thème :'}{' '}
              <strong>{language === 'ar' ? activeTheme.nameAr : activeTheme.nameFr}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setTheme(previewThemeId);
                stopPreview();
              }}
              className="bg-black text-white px-3 py-1 rounded-md text-[11px] hover:bg-slate-900 transition flex items-center gap-1 font-semibold cursor-pointer"
            >
              <Check className="w-3 h-3" />
              <span>{language === 'ar' ? 'تفعيل هذا المظهر' : 'Activer ce thème'}</span>
            </button>
            <button
              onClick={stopPreview}
              className="bg-black/20 hover:bg-black/40 text-black p-1 rounded-md transition cursor-pointer"
              title="Quitter la prévisualisation"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <Header
        isLoading={isCatalogueMissing}
        onOpenTracking={() => setIsTrackingOpen(true)}
        onOpenContact={() => setIsContactOpen(true)}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        selectedCategory={selectedCategory}
        setSelectedCategory={setSelectedCategory}
        selectedCondition={selectedCondition}
        setSelectedCondition={setSelectedCondition}
        onNavigateToCatalog={scrollToCatalog}
        onGoHome={handleGoHome}
        onSelectProduct={handleOpenProductPage}
        searchIndex={searchIndex}
      />

      {routeProductParam ? (
        activeProduct ? (
          <ProductLandingPage
            product={activeProduct}
            onBackToCatalog={handleGoHome}
            onSelectCategory={(cat) => {
              setSelectedCategoryState(cat);
              pushCategoryRoute(cat);
              setTimeout(() => {
                scrollCatalogIntoView();
              }, 60);
            }}
            onSelectProduct={handleOpenProductPage}
            onOrderNow={() => setIsCheckoutOpen(true)}
          />
        ) : productRouteState === 'loading' ? (
          <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 animate-pulse">
              <div className="lg:col-span-6 aspect-[16/11] rounded-3xl bg-[#091122] border border-blue-900/40" />
              <div className="lg:col-span-6 space-y-4">
                <div className="h-6 w-36 rounded-full bg-[#091122]" />
                <div className="h-10 w-4/5 rounded-xl bg-[#091122]" />
                <div className="h-20 w-full rounded-2xl bg-[#091122]" />
                <div className="h-28 w-full rounded-2xl bg-[#091122]" />
                <div className="h-14 w-full rounded-2xl bg-[#091122]" />
              </div>
            </div>
          </div>
        ) : productRouteState === 'unavailable' ? (
          <CatalogueUnavailable kind="product" onRetry={refreshFromCloud} />
        ) : (
          <NotFoundPage kind="product" onGoHome={handleGoHome} />
        )
      ) : policy ? (
        <PolicyPage policy={policy} />
      ) : isUnknownRoute ? (
        isUnknownSettled ? (
          <NotFoundPage kind="page" onGoHome={handleGoHome} />
        ) : (
          <div className="flex-1 min-h-[50vh]" aria-busy="true" />
        )
      ) : listingState === 'unavailable' ? (
        <CatalogueUnavailable kind="catalogue" onRetry={refreshFromCloud} />
      ) : (
        <>
          {/* Entry screen: what the shop sells, one product, order button */}
          {selectedCategory === 'all' && (
            <Hero
              isLoading={isCatalogueMissing}
              onScrollToCatalog={scrollToCatalog}
              onSelectProduct={handleOpenProductPage}
              onOrderProduct={(prod) => {
                addToCart(prod, 1);
                setIsCheckoutOpen(true);
              }}
            />
          )}

          {/* Visual Department Bento Grid */}
          {/* On phones the header ribbon and the entry screen already list the categories. */}
          {departmentCards.length > 0 && (
          <section className="hidden sm:block max-w-7xl w-full mx-auto px-4 sm:px-6 pt-8 pb-2">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {departmentCards.map(dept => {
                const Icon = dept.icon;
                const isSelected = selectedCategory === dept.id;
                return (
                  <a
                    key={dept.id}
                    href={buildCategoryUrl(dept.id)}
                    onClick={(e) => {
                      if (!isPlainLeftClick(e)) return;
                      e.preventDefault();
                      setSelectedCategory(isSelected ? 'all' : dept.id);
                      scrollToCatalog();
                    }}
                    className={`group text-start p-3.5 sm:p-4 rounded-2xl border bg-gradient-to-br transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                      isSelected
                        ? 'border-cyan-400 bg-blue-950/70 shadow-[0_0_20px_rgba(0,212,255,0.25)] scale-[1.01]'
                        : `bg-[#091122]/90 hover:bg-[#0D1830] border-blue-900/40 hover:border-cyan-500/50`
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${dept.accent} border flex items-center justify-center`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#050A14] text-cyan-300 border border-blue-900/40">
                        {dept.count}
                      </span>
                    </div>
                    <div>
                      <div className="text-xs sm:text-sm font-extrabold text-white group-hover:text-cyan-300 transition-colors truncate">
                        {language === 'ar' ? dept.titleAr : dept.titleFr}
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono truncate mt-0.5">
                        {language === 'ar' ? dept.subAr : dept.subFr}
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>
          </section>
          )}

          {/* Main Catalog View */}
          <section ref={catalogRef} className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-8 min-h-screen">
            {/* Catalog Header & Sorting Toolbar */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-blue-900/30">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-cyan-400 uppercase tracking-widest mb-1">
                  <Laptop className="w-3.5 h-3.5" />
                  <span>{settings.storeName || t('brandName')}</span>
                </div>
                <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                  {selectedCategory !== 'all'
                    ? getCategoryLabel(selectedCategory, language)
                    : language === 'ar' ? 'كتالوج المنتجات المتوفرة' : 'Catalogue & Disponibilités'}
                </h2>
              </div>

              {/* Sort & Results Count Toolbar */}
              <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3">
                <div className="text-xs text-slate-400 font-mono">
                  {language === 'ar' ? 'عرض' : 'Affichage de'}{' '}
                  <span className="font-bold text-cyan-300">{filteredProducts.length}</span>{' '}
                  {t('resultsCount')}
                </div>

                <div className="flex items-center gap-2 bg-[#091122] px-3 py-1.5 rounded-xl border border-blue-900/50 text-xs">
                  <ArrowUpDown className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
                  <span className="text-slate-400 hidden sm:inline">
                    {language === 'ar' ? 'الترتيب:' : 'Trier par :'}
                  </span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="bg-transparent text-white font-bold focus:outline-none cursor-pointer"
                  >
                    <option value="default" className="bg-[#091122]">
                      {language === 'ar' ? 'الافتراضي' : 'Recommandés'}
                    </option>
                    <option value="newest" className="bg-[#091122]">
                      {language === 'ar' ? 'الأحدث أولاً' : 'Plus récents'}
                    </option>
                    <option value="price_asc" className="bg-[#091122]">
                      {language === 'ar' ? 'السعر: من الأقل للأعلى' : 'Prix : Croissant'}
                    </option>
                    <option value="price_desc" className="bg-[#091122]">
                      {language === 'ar' ? 'السعر: من الأعلى للأقل' : 'Prix : Décroissant'}
                    </option>
                    <option value="promo" className="bg-[#091122]">
                      {language === 'ar' ? 'العروض والتخفيضات' : 'Promotions'}
                    </option>
                  </select>
                </div>
              </div>
            </div>

            {/* Active Filter Pills Bar */}
            {hasActiveFilters && (
              <div className="flex flex-wrap items-center gap-2 pt-4">
                <span className="text-[11px] text-slate-400 font-semibold">
                  {language === 'ar' ? 'الفلاتر النشطة:' : 'Filtres actifs :'}
                </span>
                {searchQuery.trim() && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="px-2.5 py-1 rounded-full bg-blue-950/80 border border-cyan-500/40 text-cyan-300 text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>"{searchQuery}"</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {selectedCategory !== 'all' && (
                  <button
                    onClick={() => setSelectedCategory('all')}
                    className="px-2.5 py-1 rounded-full bg-blue-950/80 border border-cyan-500/40 text-cyan-300 text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>{getCategoryLabel(selectedCategory, language)}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {selectedBrand !== 'all' && (
                  <button
                    onClick={() => setSelectedBrand('all')}
                    className="px-2.5 py-1 rounded-full bg-blue-950/80 border border-cyan-500/40 text-cyan-300 text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>{selectedBrand}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {selectedCondition !== 'all' && (
                  <button
                    onClick={() => setSelectedCondition('all')}
                    className="px-2.5 py-1 rounded-full bg-amber-950/80 border border-amber-500/40 text-amber-300 text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>{selectedCondition === 'new' ? t('condNew') : t('condUsed')}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                <button
                  onClick={handleResetFilters}
                  className="px-2.5 py-1 rounded-full bg-rose-950/50 hover:bg-rose-900/60 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t('clearFilters')}</span>
                </button>
              </div>
            )}

            {/* 2-Column Catalog Layout: Filters Sidebar + Products Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 mt-6 items-start">
              {/* Filters Sidebar */}
              <div className="lg:col-span-3">
                <Filters
                  selectedCategory={selectedCategory}
                  setSelectedCategory={setSelectedCategory}
                  selectedBrand={selectedBrand}
                  setSelectedBrand={setSelectedBrand}
                  selectedCondition={selectedCondition}
                  setSelectedCondition={setSelectedCondition}
                  maxPrice={maxPrice}
                  setMaxPrice={(val) => {
                    setIsPriceManuallyFiltered(true);
                    setMaxPrice(val);
                  }}
                  priceCeiling={priceCeiling}
                  inStockOnly={inStockOnly}
                  setInStockOnly={setInStockOnly}
                  onReset={handleResetFilters}
                  resultsCount={filteredProducts.length}
                />
              </div>

              {/* Products Grid */}
              <div className="lg:col-span-9">
                {listingState === 'loading' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5" aria-busy="true">
                    {[0, 1, 2].map((i) => (
                      <div key={i} className="h-80 rounded-2xl bg-[#091122] animate-pulse" />
                    ))}
                  </div>
                ) : filteredProducts.length === 0 ? (
                  <div className="bg-[#091122] rounded-3xl border border-blue-900/40 p-12 text-center space-y-4">
                    <div className="w-16 h-16 rounded-2xl bg-blue-950/60 border border-blue-900/50 flex items-center justify-center mx-auto text-slate-500">
                      <Frown className="w-8 h-8" />
                    </div>
                    <h3 className="text-lg font-bold text-white">
                      {language === 'ar'
                        ? 'لا توجد منتجات مطابقة لمعايير البحث الحالية'
                        : 'Aucun produit ne correspond à vos critères'}
                    </h3>
                    <p className="text-xs text-slate-400 max-w-sm mx-auto">
                      {language === 'ar'
                        ? 'جرّب إعادة ضبط الفلاتر أو توسيع نطاق السعر والفئة لعرض جميع الأجهزة المتوفرة.'
                        : "Essayez d'ajuster vos filtres de prix ou de catégorie pour découvrir nos autres ordinateurs disponibles."}
                    </p>
                    <button
                      onClick={handleResetFilters}
                      className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-cyan-500 hover:text-black text-white font-bold text-xs transition-all shadow-md cursor-pointer"
                    >
                      {t('clearFilters')}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
                    {filteredProducts.map(product => (
                      <ProductCard
                        key={product.id}
                        product={product}
                        onSelect={handleOpenProductPage}
                        onOrderNow={() => setIsCheckoutOpen(true)}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </>
      )}

      {/* Cart Drawer */}
      <CartDrawer
        onProceedToCheckout={() => setIsCheckoutOpen(true)}
      />

      {/* Checkout Modal (69 Algerian Wilayas) */}
      <CheckoutModal
        isOpen={isCheckoutOpen}
        onClose={() => setIsCheckoutOpen(false)}
        onOrderSuccess={(order) => setConfirmedOrder(order)}
      />

      {/* Order Confirmation Screen */}
      <OrderConfirmationModal
        order={confirmedOrder}
        onClose={() => setConfirmedOrder(null)}
      />

      {/* Public Order Tracking Modal */}
      <OrderTrackingModal
        isOpen={isTrackingOpen}
        onClose={() => setIsTrackingOpen(false)}
      />

      {/* Contact Us Modal */}
      <ContactModal
        isOpen={isContactOpen}
        onClose={() => setIsContactOpen(false)}
      />

      {/* Admin Login Gateway Modal */}
      <AdminLoginModal
        isOpen={isAdminLoginOpen}
        onClose={() => {
          setIsAdminLoginOpen(false);
          if (!isAdminAuthenticated) setIsAdminViewOpen(false);
        }}
        onSuccess={() => {
          setIsAdminLoginOpen(false);
          setIsAdminViewOpen(true);
        }}
      />

      {/* Footer */}
      <Footer
        onOpenAdmin={handleAdminClick}
        onOpenTracking={() => setIsTrackingOpen(true)}
        onOpenContact={() => setIsContactOpen(true)}
        onSelectCategory={(cat) => {
          setSelectedCategory(cat);
          scrollToCatalog();
        }}
      />
    </div>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <StoreProvider>
          <CartProvider>
            <StorefrontContent />
          </CartProvider>
        </StoreProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}
