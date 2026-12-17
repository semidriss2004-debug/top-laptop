import React, { useEffect, useRef } from 'react';
import { Search, LayoutGrid, ArrowUpLeft, ArrowUpRight } from 'lucide-react';
import type { SearchSuggestion } from '../utils/searchSuggestions';

interface SearchSuggestionsProps {
  id: string;
  query: string;
  suggestions: SearchSuggestion[];
  totalCount: number;
  activeIndex: number;
  language: 'ar' | 'fr';
  currency: string;
  compact?: boolean;
  onHover: (index: number) => void;
  onPick: (suggestion: SearchSuggestion) => void;
  onSubmitSearch: () => void;
}

export const suggestionOptionId = (listId: string, index: number) => `${listId}-opt-${index}`;

/**
 * Drop-down list under the search box. It is positioned absolutely inside the sticky
 * header, so opening it never moves the page. Clicks use onMouseDown + preventDefault
 * so the input keeps focus (and the list does not close before the click lands).
 */
export const SearchSuggestions: React.FC<SearchSuggestionsProps> = ({
  id,
  query,
  suggestions,
  totalCount,
  activeIndex,
  language,
  currency,
  compact,
  onHover,
  onPick,
  onSubmitSearch,
}) => {
  const listRef = useRef<HTMLUListElement>(null);
  const isAr = language === 'ar';
  const FillIcon = isAr ? ArrowUpLeft : ArrowUpRight;

  // Keep the highlighted row visible by scrolling the list itself, never the page.
  useEffect(() => {
    const list = listRef.current;
    if (!list || activeIndex < 0) return;
    const el = list.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`);
    if (!el) return;
    if (el.offsetTop < list.scrollTop) {
      list.scrollTop = el.offsetTop;
    } else if (el.offsetTop + el.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = el.offsetTop + el.offsetHeight - list.clientHeight;
    }
  }, [activeIndex]);

  const countLabel = (n: number) =>
    isAr ? `${n} ${n === 1 ? 'منتج' : 'منتجات'}` : `${n} produit${n > 1 ? 's' : ''}`;

  const press = (fn: () => void) => (e: React.MouseEvent) => {
    e.preventDefault();
    fn();
  };

  const rowClass = (index: number) =>
    `flex items-center gap-3 w-full px-3 ${compact ? 'py-2' : 'py-2.5'} text-start cursor-pointer transition-colors ${
      index === activeIndex ? 'bg-blue-900/50 text-white' : 'text-slate-200 hover:bg-blue-950/60'
    }`;

  const submitIndex = suggestions.length;

  return (
    <div
      className="absolute top-full inset-x-0 mt-1.5 z-50 rounded-xl border border-blue-900/60 bg-[#0A1324] shadow-2xl overflow-hidden"
      dir={isAr ? 'rtl' : 'ltr'}
    >
      {totalCount === 0 && suggestions.length === 0 ? (
        <div className="px-4 py-3 text-xs text-slate-400">
          {isAr
            ? `لا توجد منتجات تطابق «${query.trim()}». جرّب كلمة أخرى.`
            : `Aucun produit ne correspond à « ${query.trim()} ». Essayez un autre mot.`}
        </div>
      ) : (
        <ul
          ref={listRef}
          id={id}
          role="listbox"
          className={`relative overflow-y-auto overscroll-contain ${compact ? 'max-h-[55dvh]' : 'max-h-[70vh]'}`}
        >
          {suggestions.map((s, i) => {
            const common = {
              id: suggestionOptionId(id, i),
              role: 'option' as const,
              'aria-selected': i === activeIndex,
              'data-idx': i,
              onMouseEnter: () => onHover(i),
              onMouseDown: press(() => onPick(s)),
            };

            if (s.kind === 'term') {
              return (
                <li key={s.key} {...common} className={rowClass(i)}>
                  <Search className="w-4 h-4 text-slate-400 flex-shrink-0" />
                  <span className="flex-1 min-w-0 truncate text-sm font-semibold">{s.label}</span>
                  <span className="text-[11px] text-slate-500 whitespace-nowrap">{countLabel(s.count)}</span>
                  <FillIcon className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
                </li>
              );
            }

            if (s.kind === 'category') {
              return (
                <li key={s.key} {...common} className={rowClass(i)}>
                  <LayoutGrid className="w-4 h-4 text-cyan-400 flex-shrink-0" />
                  <span className="flex-1 min-w-0 truncate text-sm">
                    <span className="text-slate-400">{isAr ? 'قسم: ' : 'Catégorie : '}</span>
                    <span className="font-semibold">{s.label}</span>
                  </span>
                  <span className="text-[11px] text-slate-500 whitespace-nowrap">{countLabel(s.count)}</span>
                </li>
              );
            }

            const p = s.product;
            return (
              <li key={s.key} {...common} className={rowClass(i)}>
                <span className="w-10 h-10 rounded-lg bg-white/95 flex items-center justify-center overflow-hidden flex-shrink-0">
                  {p.images?.[0] ? (
                    <img src={p.images[0]} alt="" loading="lazy" className="w-full h-full object-contain" />
                  ) : (
                    <Search className="w-4 h-4 text-slate-400" />
                  )}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm leading-snug line-clamp-2" dir="auto">{p.name}</span>
                  <span className="block text-xs font-bold text-cyan-300 mt-0.5">
                    {p.priceDZD.toLocaleString('fr-DZ')} {currency}
                  </span>
                </span>
              </li>
            );
          })}

          <li
            id={suggestionOptionId(id, submitIndex)}
            role="option"
            aria-selected={submitIndex === activeIndex}
            data-idx={submitIndex}
            onMouseEnter={() => onHover(submitIndex)}
            onMouseDown={press(onSubmitSearch)}
            className={`${rowClass(submitIndex)} border-t border-blue-950/80 text-xs`}
          >
            <Search className="w-4 h-4 text-cyan-400 flex-shrink-0" />
            <span className="flex-1 min-w-0 truncate">
              {isAr ? 'عرض كل النتائج لـ ' : 'Voir tous les résultats pour '}
              <span className="font-bold text-white">«{query.trim()}»</span>
            </span>
            <span className="text-[11px] text-slate-500 whitespace-nowrap">{countLabel(totalCount)}</span>
          </li>
        </ul>
      )}
    </div>
  );
};
