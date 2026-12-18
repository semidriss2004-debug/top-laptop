import React, { useMemo, useRef, useState } from 'react';
import { CategoryIcon, accentOf } from './categoryVisuals';
import { Logo } from './Logo';
import { useLanguage } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { useTheme } from '../context/ThemeContext';
import { useStore } from '../context/StoreContext';
import { buildTelUrl } from '../utils/contactLinks';
import { getEffectiveSiteConfig } from '../config/siteConfig';
import { trackContact } from '../utils/metaPixel';
import { SearchSuggestions, suggestionOptionId } from './SearchSuggestions';
import {
  buildSearchIndex,
  buildSearchSuggestions,
  countMatches,
  MIN_SUGGESTION_CHARS,
  normalizeSearchText,
  type SearchIndex,
  type SearchSuggestion,
} from '../utils/searchSuggestions';
import type { Product } from '../types';
import { 
  ShoppingCart, 
  Search, 
  Languages, 
  ShieldCheck, 
  Menu, 
  X, 
  Sparkles,
  Truck,
  Phone,
  MessageCircle
} from 'lucide-react';
import { useBackButtonClose } from '../utils/backButton';
import { isPlainLeftClick } from '../utils/linkClick';
import { buildCategoryUrl } from '../utils/productRouting';

interface HeaderProps {
  onOpenAdmin: () => void;
  onOpenTracking: () => void;
  onOpenContact?: () => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
  selectedCondition: string;
  setSelectedCondition: (cond: string) => void;
  onNavigateToCatalog?: () => void;
  onGoHome?: () => void;
  onSelectProduct?: (product: Product) => void;
  searchIndex?: SearchIndex;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenAdmin,
  onOpenTracking,
  onOpenContact,
  searchQuery,
  setSearchQuery,
  selectedCategory,
  setSelectedCategory,
  selectedCondition,
  setSelectedCondition,
  onNavigateToCatalog,
  onGoHome,
  onSelectProduct,
  searchIndex: searchIndexProp,
}) => {
  const { language, toggleLanguage, t } = useLanguage();
  const { totalItemsCount, setIsCartOpen } = useCart();
  const { activeTheme } = useTheme();
  const { catalogProducts: products, settings, activeCategories } = useStore();
  const menuCategories = activeCategories.filter((c) => c.showInMenu);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  useBackButtonClose(mobileMenuOpen, () => setMobileMenuOpen(false));

  const siteConfig = getEffectiveSiteConfig(settings);
  const displayPhone = siteConfig.phone;
  const telHref = buildTelUrl(siteConfig.phone);
  const whatsappHref = siteConfig.whatsappUrl;

  const handlePickCategory = (cat: string, cond?: string) => {
    setSelectedCategory(cat);
    if (cond !== undefined) {
      setSelectedCondition(cond);
    }
    setMobileMenuOpen(false);
    if (onNavigateToCatalog) {
      onNavigateToCatalog();
    }
  };

  // Move to the catalog only when a search starts (empty -> first letter),
  // never on every keystroke: repeated scrolls while typing made the page
  // jump up and down, above all on phones.
  const handleSearchChange = (value: string) => {
    const isStarting = searchQuery.trim() === '' && value.trim() !== '';
    setSearchQuery(value);
    if (isStarting && onNavigateToCatalog) {
      onNavigateToCatalog();
    }
  };

  // ---- Search suggestions (shown after 2 letters, like a browser's address bar) ----
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fallbackIndex = useMemo(
    () => (searchIndexProp ? null : buildSearchIndex(products, activeCategories)),
    [searchIndexProp, products, activeCategories]
  );
  const searchIndex = searchIndexProp || fallbackIndex!;

  const queryLongEnough =
    normalizeSearchText(searchQuery).replace(/\s/g, '').length >= MIN_SUGGESTION_CHARS;
  const showSuggestions = suggestOpen && queryLongEnough;

  const suggestions = useMemo<SearchSuggestion[]>(
    () =>
      showSuggestions
        ? buildSearchSuggestions(searchQuery, products, activeCategories, language, searchIndex)
        : [],
    [showSuggestions, searchQuery, products, activeCategories, language, searchIndex]
  );
  const totalMatches = useMemo(
    () => (showSuggestions ? countMatches(products, searchIndex, searchQuery) : 0),
    [showSuggestions, products, searchIndex, searchQuery]
  );
  // The last row ("see all results") exists only when something matches.
  const optionCount = suggestions.length + (totalMatches > 0 || suggestions.length > 0 ? 1 : 0);

  const closeSuggestions = (blurInput = false) => {
    setSuggestOpen(false);
    setActiveIndex(-1);
    if (blurInput && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur(); // also hides the phone keyboard
    }
  };

  const runSearch = () => {
    closeSuggestions(true);
    if (onNavigateToCatalog) onNavigateToCatalog();
  };

  const pickSuggestion = (s: SearchSuggestion) => {
    if (s.kind === 'term') {
      setSearchQuery(s.query);
      runSearch();
    } else if (s.kind === 'category') {
      setSearchQuery('');
      closeSuggestions(true);
      handlePickCategory(s.categoryId, 'all');
    } else {
      setSearchQuery('');
      closeSuggestions(true);
      if (onSelectProduct) onSelectProduct(s.product);
    }
  };

  const searchInputHandlers = {
    onFocus: () => {
      if (blurTimer.current) clearTimeout(blurTimer.current);
      setSuggestOpen(true);
    },
    onBlur: () => {
      // Small delay as a fallback for taps; rows also keep focus with preventDefault.
      blurTimer.current = setTimeout(() => closeSuggestions(), 150);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!queryLongEnough || optionCount === 0) return;
        e.preventDefault();
        setSuggestOpen(true);
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActiveIndex((i) => {
          const next = i + step;
          if (next < -1) return optionCount - 1;
          if (next >= optionCount) return -1;
          return next;
        });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (showSuggestions && activeIndex >= 0 && activeIndex < suggestions.length) {
          pickSuggestion(suggestions[activeIndex]);
        } else {
          runSearch();
        }
      } else if (e.key === 'Escape') {
        closeSuggestions();
      }
    },
  };

  const comboboxProps = (listId: string) => ({
    role: 'combobox' as const,
    'aria-autocomplete': 'list' as const,
    'aria-expanded': showSuggestions,
    'aria-controls': listId,
    'aria-activedescendant': showSuggestions && activeIndex >= 0 ? suggestionOptionId(listId, activeIndex) : undefined,
    autoComplete: 'off',
    enterKeyHint: 'search' as const,
  });

  const renderSuggestions = (listId: string, compact: boolean) =>
    showSuggestions ? (
      <SearchSuggestions
        id={listId}
        query={searchQuery}
        suggestions={suggestions}
        totalCount={totalMatches}
        activeIndex={activeIndex}
        language={language}
        currency={t('dzd')}
        compact={compact}
        onHover={setActiveIndex}
        onPick={pickSuggestion}
        onSubmitSearch={runSearch}
      />
    ) : null;

  const countByCat = (cat: string) =>
    cat === 'all' ? products.length : products.filter((p) => p.category === cat).length;

  return (
    <header className="sticky top-0 z-40 bg-[#080F1C]/95 backdrop-blur-md border-b border-blue-900/40 shadow-lg">
      {/* Top micro banner */}
      <div className="bg-gradient-to-r from-blue-950 via-blue-900/60 to-black px-3 sm:px-6 py-1.5 text-[11px] sm:text-xs text-slate-300 border-b border-blue-900/20">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-shrink-0 sm:flex-shrink">
            <span className="flex h-2 w-2 relative flex-shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-500"></span>
            </span>
            <span className="font-medium text-cyan-300 truncate hidden md:inline">{t('badgeOfficialStore')}</span>
            <span className="font-bold text-blue-400 md:hidden max-sm:leading-tight">
              {language === 'ar' ? (
                <>🇩🇿 توصيل<br className="sm:hidden" /> 69 ولاية</>
              ) : (
                <>🇩🇿 69<br className="sm:hidden" /> Wilayas</>
              )}
            </span>
            <span className="hidden lg:inline text-slate-500">•</span>
            <span className="hidden lg:inline text-slate-400">{t('slogan')}</span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3.5 text-[11px] sm:text-xs font-semibold flex-shrink-0">
            {/* Direct Call Link (tel:) */}
            <a
              href={telHref}
              onClick={() => trackContact('phone', displayPhone)}
              className="flex items-center gap-1 text-emerald-400 hover:text-emerald-300 transition-colors font-mono whitespace-nowrap"
              title={language === 'ar' ? 'اتصل بنا مباشرة' : 'Appelez-nous directement'}
            >
              <Phone className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
              <span dir="ltr">{displayPhone}</span>
            </a>

            <span className="hidden sm:inline text-slate-600">|</span>

            {/* Direct WhatsApp Link */}
            <a
              href={whatsappHref}
              onClick={() => trackContact('whatsapp', displayPhone)}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:flex items-center gap-1 text-green-400 hover:text-green-300 transition-colors"
              title="WhatsApp"
            >
              <MessageCircle className="w-3.5 h-3.5 text-green-400 flex-shrink-0" />
              <span>WhatsApp</span>
            </a>

            {onOpenContact && (
              <>
                <span className="hidden sm:inline text-slate-600">|</span>
                <button
                  onClick={onOpenContact}
                  className="hidden sm:flex items-center gap-1 text-slate-300 hover:text-cyan-300 transition-colors cursor-pointer"
                >
                  <span>{language === 'ar' ? 'اتصل بنا' : 'Contact'}</span>
                </button>
              </>
            )}

            <span className="text-slate-600">|</span>

            {/* Order Tracking Button */}
            <button
              onClick={onOpenTracking}
              className="flex items-center gap-1 text-cyan-400 hover:text-white transition-colors cursor-pointer"
            >
              <Truck className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
              <span className="max-sm:leading-tight max-sm:text-start">
                {language === 'ar' ? (
                  <>تتبع<br className="sm:hidden" /> طلبيتي</>
                ) : (
                  <>Suivre ma<br className="sm:hidden" /> commande</>
                )}
              </span>
            </button>

            <span className="text-slate-600">|</span>

            {/* Admin Portal Shortcut */}
            <button
              onClick={onOpenAdmin}
              aria-label={t('adminPortal')}
              title={t('adminPortal')}
              className="flex items-center gap-1 text-slate-400 hover:text-cyan-400 transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-blue-400 flex-shrink-0" />
              <span className="hidden sm:inline">{t('adminPortal')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main navigation row */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-3 flex items-center justify-between gap-2 sm:gap-4">
        {/* Brand Logo */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            setSelectedCategory('all');
            setSelectedCondition('all');
            setMobileMenuOpen(false);
            if (onGoHome) {
              onGoHome();
            } else {
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }
          }}
          className="flex-shrink-0 cursor-pointer"
        >
          <Logo size="sm" className="sm:hidden" />
          <Logo size="md" className="hidden sm:flex" />
        </a>

        {/* Live Search Bar (Desktop) */}
        <div className="hidden md:flex flex-1 max-w-lg mx-4 relative">
          <div className="absolute inset-y-0 start-0 ps-3.5 flex items-center pointer-events-none">
            <Search className="w-4 h-4 text-slate-400" />
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              handleSearchChange(e.target.value);
              setSuggestOpen(true);
              setActiveIndex(-1);
            }}
            {...searchInputHandlers}
            {...comboboxProps('search-suggestions-desktop')}
            placeholder={t('searchPlaceholder')}
            className="w-full bg-[#030A14]/90 text-sm text-white placeholder-slate-500 rounded-xl ps-10 pe-9 py-2 border border-blue-900/50 focus:outline-none focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 transition-all shadow-inner"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute inset-y-0 end-0 pe-3 flex items-center text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          {renderSuggestions('search-suggestions-desktop', false)}
        </div>

        {/* Actions & Utilities */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Language Switcher */}
          <button
            onClick={toggleLanguage}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#0F1B33] border border-blue-800/40 hover:border-cyan-400/60 text-xs font-bold text-slate-200 transition-all cursor-pointer"
            title="Changer la langue / تغيير اللغة"
          >
            <Languages className="w-3.5 h-3.5 text-cyan-400" />
            <span>{language === 'fr' ? 'العربية' : 'Français'}</span>
            <span className="text-[10px] text-cyan-300 font-mono bg-blue-950/80 px-1 py-0.5 rounded hidden sm:inline">
              {language.toUpperCase()}
            </span>
          </button>

          {/* Cart Drawer Trigger */}
          <button
            onClick={() => setIsCartOpen(true)}
            className="relative flex items-center gap-2 px-3.5 py-2 rounded-xl text-white font-bold text-xs sm:text-sm shadow-lg transition-all transform active:scale-95 cursor-pointer"
            style={{ 
              background: `linear-gradient(135deg, ${activeTheme.primaryColor}, ${activeTheme.accentColor})`,
              boxShadow: activeTheme.glowEffect
            }}
          >
            <ShoppingCart className="w-4 h-4" />
            <span className="hidden sm:inline">{t('cart')}</span>
            {totalItemsCount > 0 && (
              <span className="flex items-center justify-center min-w-[20px] h-5 px-1 text-xs font-black bg-white text-blue-950 rounded-full shadow-sm animate-pulse">
                {totalItemsCount}
              </span>
            )}
          </button>

          {/* Mobile menu button */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 rounded-xl bg-[#0F1B33] text-slate-300 hover:text-white border border-blue-900/40 cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Always-Accessible Search Input */}
      <div className="md:hidden px-3 pb-2">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute inset-y-0 start-3 my-auto pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              handleSearchChange(e.target.value);
              setSuggestOpen(true);
              setActiveIndex(-1);
            }}
            {...searchInputHandlers}
            {...comboboxProps('search-suggestions-mobile')}
            placeholder={t('searchPlaceholder')}
            className="w-full bg-[#030A14]/90 text-xs text-white placeholder-slate-500 rounded-xl ps-9 pe-8 py-2 border border-blue-900/50 focus:outline-none focus:border-cyan-400"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute inset-y-0 end-0 pe-3 flex items-center text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {renderSuggestions('search-suggestions-mobile', true)}
        </div>
      </div>

      {/* Category Quick Ribbon (Swipeable on Mobile & Desktop) */}
      <div className="bg-[#050B16] border-t border-blue-950/70 px-3 sm:px-6 py-2 block">
        <div className="max-w-7xl mx-auto flex items-center gap-1.5 sm:gap-2 overflow-x-auto text-xs font-medium no-scrollbar whitespace-nowrap">
          <a
            href={buildCategoryUrl('all')}
            onClick={(e) => {
              if (!isPlainLeftClick(e)) return;
              e.preventDefault();
              handlePickCategory('all', 'all');
            }}
            className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer ${
              selectedCategory === 'all' && selectedCondition === 'all'
                ? 'bg-blue-600 text-white font-bold shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-blue-950/40'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t('catAll')}</span>
            <span className="text-[10px] opacity-80 font-mono">({countByCat('all')})</span>
          </a>

          {menuCategories.map((cat) => {
            const acc = accentOf(cat.accent);
            return (
              <a
                key={cat.id}
                href={buildCategoryUrl(cat.id)}
                onClick={(e) => {
                  if (!isPlainLeftClick(e)) return;
                  e.preventDefault();
                  handlePickCategory(cat.id);
                }}
                className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer ${
                  selectedCategory === cat.id
                    ? `${acc.selected} text-white font-bold shadow-sm`
                    : `text-slate-400 ${acc.hover} hover:bg-blue-950/40`
                }`}
              >
                <CategoryIcon icon={cat.icon} className={`w-3.5 h-3.5 ${acc.icon}`} />
                <span>{language === 'ar' ? cat.menuNameAr || cat.nameAr : cat.menuNameFr || cat.nameFr}</span>
              </a>
            );
          })}

          <div className="h-4 w-px bg-blue-900/50 mx-1" />

          <button
            onClick={() => {
              setSelectedCondition(selectedCondition === 'used' ? 'all' : 'used');
              if (onNavigateToCatalog) onNavigateToCatalog();
            }}
            className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 cursor-pointer ${
              selectedCondition === 'used'
                ? 'bg-amber-600 text-white font-bold shadow-sm'
                : 'text-slate-400 hover:text-amber-400 hover:bg-blue-950/40'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-amber-400" />
            <span>{t('condUsed')}</span>
          </button>
        </div>
      </div>

      {/* Mobile Menu Dropdown */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-[#080F1C] border-b border-blue-900/60 p-4 space-y-3">
          <div className="grid grid-cols-2 gap-2 text-xs font-semibold">
            <a
              href={buildCategoryUrl('all')}
              onClick={(e) => {
                if (!isPlainLeftClick(e)) return;
                e.preventDefault();
                handlePickCategory('all', 'all');
              }}
              className="p-2.5 rounded-xl bg-blue-950/40 text-slate-200 text-start border border-blue-900/30"
            >
              {t('catAll')} ({countByCat('all')})
            </a>
            {menuCategories.map((cat) => (
              <a
                key={cat.id}
                href={buildCategoryUrl(cat.id)}
                onClick={(e) => {
                  if (!isPlainLeftClick(e)) return;
                  e.preventDefault();
                  handlePickCategory(cat.id);
                }}
                className={`p-2.5 rounded-xl bg-blue-950/40 ${accentOf(cat.accent).menuText} text-start border border-blue-900/30`}
              >
                {language === 'ar' ? cat.menuNameAr || cat.nameAr : cat.menuNameFr || cat.nameFr}
              </a>
            ))}
            <button
              onClick={() => {
                onOpenTracking();
                setMobileMenuOpen(false);
              }}
              className="p-2.5 col-span-2 rounded-xl bg-cyan-950/50 text-cyan-300 border border-cyan-500/40 text-center font-bold"
            >
              {language === 'ar' ? '🚚 تتبع طلبيتي مباشرة' : '🚚 Suivre ma commande en direct'}
            </button>
            <a
              href={telHref}
              onClick={() => trackContact('phone', displayPhone)}
              className="p-2.5 rounded-xl bg-emerald-950/50 text-emerald-300 border border-emerald-500/40 text-center font-bold flex items-center justify-center gap-1.5 font-mono"
            >
              <Phone className="w-3.5 h-3.5" />
              <span dir="ltr">{displayPhone}</span>
            </a>
            <a
              href={whatsappHref}
              onClick={() => trackContact('whatsapp', displayPhone)}
              target="_blank"
              rel="noopener noreferrer"
              className="p-2.5 rounded-xl bg-green-950/50 text-green-300 border border-green-500/40 text-center font-bold flex items-center justify-center gap-1.5"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </a>
          </div>
        </div>
      )}
    </header>
  );
};
