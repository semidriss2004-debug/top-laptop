import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../context/StoreContext';
import { useLanguage } from '../../context/LanguageContext';
import type { CategoryAccent, CategoryDef, CategoryIconKey } from '../../types';
import { slugifyCategoryId, getProductSubcategoryId } from '../../utils/categoryRegistry';
import { CATEGORY_ICONS, CategoryIcon, accentOf } from '../categoryVisuals';
import { FolderTree, Plus, Trash2, ArrowUp, ArrowDown, Save, RotateCcw } from 'lucide-react';

const ACCENTS: CategoryAccent[] = ['cyan', 'blue', 'slate', 'teal', 'emerald', 'indigo', 'amber', 'purple'];

const input = 'w-full bg-[#050A14] text-white rounded-lg px-2.5 py-1.5 border border-blue-900/60 focus:border-cyan-400 focus:outline-none text-xs';

export const CategoriesManagerView: React.FC = () => {
  const { categories, saveCategories, products } = useStore();
  const { language } = useLanguage();
  const ar = language === 'ar';
  const [draft, setDraft] = useState<CategoryDef[]>(categories);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [newCat, setNewCat] = useState({ nameFr: '', nameAr: '' });
  const [newSub, setNewSub] = useState<Record<string, { nameFr: string; nameAr: string }>>({});

  useEffect(() => {
    if (!dirty) setDraft(categories);
  }, [categories, dirty]);

  const usage = useMemo(() => {
    const byCat: Record<string, number> = {};
    const bySub: Record<string, number> = {};
    for (const p of products) {
      byCat[p.category] = (byCat[p.category] || 0) + 1;
      const sub = getProductSubcategoryId(p);
      if (sub) bySub[`${p.category}/${sub}`] = (bySub[`${p.category}/${sub}`] || 0) + 1;
    }
    return { byCat, bySub };
  }, [products]);

  const update = (next: CategoryDef[]) => {
    setDraft(next.map((c, i) => ({ ...c, order: i + 1 })));
    setDirty(true);
    setMessage(null);
  };
  const patch = (id: string, changes: Partial<CategoryDef>) =>
    update(draft.map(c => (c.id === id ? { ...c, ...changes } : c)));
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= draft.length) return;
    const next = draft.slice();
    [next[index], next[target]] = [next[target], next[index]];
    update(next);
  };

  const addCategory = () => {
    if (!newCat.nameFr.trim() || !newCat.nameAr.trim()) {
      setMessage({ ok: false, text: ar ? 'أدخل الاسم بالفرنسية والعربية.' : 'Saisissez le nom en français et en arabe.' });
      return;
    }
    const id = slugifyCategoryId(newCat.nameFr, draft.map(c => c.id));
    update([
      ...draft,
      {
        id,
        nameFr: newCat.nameFr.trim(),
        nameAr: newCat.nameAr.trim(),
        icon: 'tag',
        accent: 'cyan',
        active: true,
        showInMenu: true,
        featured: false,
        order: draft.length + 1,
        subcategories: [],
      },
    ]);
    setNewCat({ nameFr: '', nameAr: '' });
  };

  const addSubcategory = (cat: CategoryDef) => {
    const ns = newSub[cat.id] || { nameFr: '', nameAr: '' };
    if (!ns.nameFr.trim() || !ns.nameAr.trim()) {
      setMessage({ ok: false, text: ar ? 'أدخل اسم الصنف الفرعي بالفرنسية والعربية.' : 'Saisissez le nom de la sous-catégorie en français et en arabe.' });
      return;
    }
    const id = slugifyCategoryId(ns.nameFr, cat.subcategories.map(s => s.id));
    patch(cat.id, { subcategories: [...cat.subcategories, { id, nameFr: ns.nameFr.trim(), nameAr: ns.nameAr.trim() }] });
    setNewSub({ ...newSub, [cat.id]: { nameFr: '', nameAr: '' } });
  };

  const removeCategory = (cat: CategoryDef) => {
    const used = usage.byCat[cat.id] || 0;
    if (used > 0) {
      setMessage({
        ok: false,
        text: ar
          ? `لا يمكن حذف «${cat.nameAr}»: يستعملها ${used} منتج. يمكنك إخفاؤها بدلاً من ذلك.`
          : `Impossible de supprimer « ${cat.nameFr} » : ${used} produit(s) l'utilisent. Vous pouvez la masquer à la place.`,
      });
      return;
    }
    if (window.confirm(ar ? `حذف الصنف «${cat.nameAr}»؟` : `Supprimer la catégorie « ${cat.nameFr} » ?`)) {
      update(draft.filter(c => c.id !== cat.id));
    }
  };

  const removeSubcategory = (cat: CategoryDef, subId: string) => {
    const used = usage.bySub[`${cat.id}/${subId}`] || 0;
    if (used > 0) {
      setMessage({
        ok: false,
        text: ar
          ? `لا يمكن حذف هذا الصنف الفرعي: يستعمله ${used} منتج.`
          : `Impossible de supprimer cette sous-catégorie : ${used} produit(s) l'utilisent.`,
      });
      return;
    }
    patch(cat.id, { subcategories: cat.subcategories.filter(s => s.id !== subId) });
  };

  const save = async () => {
    setSaving(true);
    const r = await saveCategories(draft);
    setSaving(false);
    if (r.ok) {
      setDirty(false);
      setMessage({ ok: true, text: ar ? 'تم حفظ الأصناف.' : 'Catégories enregistrées.' });
    } else {
      setMessage({ ok: false, text: r.error || (ar ? 'تعذّر الحفظ.' : "L'enregistrement a échoué.") });
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#080F1C] p-4 rounded-2xl border border-blue-900/40 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-black text-white flex items-center gap-2">
          <FolderTree className="w-4 h-4 text-cyan-400" />
          <span>{ar ? 'الأصناف والأصناف الفرعية' : 'Catégories & sous-catégories'}</span>
        </h2>
        <div className="flex items-center gap-2">
          {dirty && (
            <button
              type="button"
              onClick={() => {
                setDraft(categories);
                setDirty(false);
                setMessage(null);
              }}
              className="px-3 py-2 rounded-xl bg-blue-950/60 text-slate-300 border border-blue-900/60 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{ar ? 'إلغاء التغييرات' : 'Annuler les modifications'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={save}
            disabled={!dirty || saving}
            className="px-3 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{ar ? 'حفظ' : 'Enregistrer'}</span>
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`p-3 rounded-xl text-xs border ${
            message.ok ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300' : 'bg-rose-950/50 border-rose-500/40 text-rose-300'
          }`}
        >
          {message.text}
        </div>
      )}

      <p className="text-[11px] text-slate-500">
        {ar
          ? 'المعرّف (في الرابط) ثابت بعد الإنشاء. الصنف المستعمل من طرف منتجات لا يُحذف، لكن يمكن إخفاؤه.'
          : "L'identifiant (dans l'URL) est permanent après création. Une catégorie utilisée par des produits ne peut pas être supprimée, mais peut être masquée."}
      </p>

      {draft.map((cat, index) => {
        const acc = accentOf(cat.accent);
        const ns = newSub[cat.id] || { nameFr: '', nameAr: '' };
        return (
          <div key={cat.id} className="bg-[#080F1C] p-4 rounded-2xl border border-blue-900/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`w-8 h-8 rounded-lg bg-gradient-to-br ${acc.card} border flex items-center justify-center flex-shrink-0`}>
                  <CategoryIcon icon={cat.icon} className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white truncate">{ar ? cat.nameAr : cat.nameFr}</div>
                  <div className="text-[10px] text-slate-500 font-mono" dir="ltr">
                    /category/{cat.id} · {usage.byCat[cat.id] || 0} {ar ? 'منتج' : 'produit(s)'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => move(index, -1)} className="p-1.5 rounded-lg bg-blue-950/60 text-slate-300 cursor-pointer" title={ar ? 'إلى الأعلى' : 'Monter'}>
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => move(index, 1)} className="p-1.5 rounded-lg bg-blue-950/60 text-slate-300 cursor-pointer" title={ar ? 'إلى الأسفل' : 'Descendre'}>
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => removeCategory(cat)} className="p-1.5 rounded-lg bg-rose-950/40 text-rose-300 cursor-pointer" title={ar ? 'حذف' : 'Supprimer'}>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400">{ar ? 'الاسم بالفرنسية' : 'Nom (français)'}</span>
                <input className={input} value={cat.nameFr} onChange={e => patch(cat.id, { nameFr: e.target.value, menuNameFr: undefined })} dir="ltr" />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">{ar ? 'الاسم بالعربية' : 'Nom (arabe)'}</span>
                <input className={input} value={cat.nameAr} onChange={e => patch(cat.id, { nameAr: e.target.value, menuNameAr: undefined })} dir="rtl" />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">{ar ? 'الأيقونة' : 'Icône'}</span>
                <select className={input} value={cat.icon} onChange={e => patch(cat.id, { icon: e.target.value as CategoryIconKey })}>
                  {(Object.keys(CATEGORY_ICONS) as CategoryIconKey[]).map(k => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">{ar ? 'اللون' : 'Couleur'}</span>
                <select className={input} value={cat.accent} onChange={e => patch(cat.id, { accent: e.target.value as CategoryAccent })}>
                  {ACCENTS.map(a => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-slate-300">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={cat.active} onChange={e => patch(cat.id, { active: e.target.checked })} className="accent-cyan-500" />
                <span>{ar ? 'ظاهر في المتجر' : 'Visible dans la boutique'}</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={cat.showInMenu} onChange={e => patch(cat.id, { showInMenu: e.target.checked })} className="accent-cyan-500" />
                <span>{ar ? 'في القائمة والتذييل' : 'Dans le menu et le pied de page'}</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={cat.featured} onChange={e => patch(cat.id, { featured: e.target.checked })} className="accent-cyan-500" />
                <span>{ar ? 'بطاقة في الصفحة الرئيسية' : "Carte sur la page d'accueil"}</span>
              </label>
            </div>

            {cat.featured && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-400">{ar ? 'سطر البطاقة بالفرنسية' : 'Sous-titre de la carte (français)'}</span>
                  <input className={input} value={cat.taglineFr || ''} onChange={e => patch(cat.id, { taglineFr: e.target.value })} dir="ltr" />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">{ar ? 'سطر البطاقة بالعربية' : 'Sous-titre de la carte (arabe)'}</span>
                  <input className={input} value={cat.taglineAr || ''} onChange={e => patch(cat.id, { taglineAr: e.target.value })} dir="rtl" />
                </label>
              </div>
            )}

            <div className="border-t border-blue-900/30 pt-3 space-y-2">
              <div className="text-[11px] font-bold text-slate-400">
                {ar ? 'الأصناف الفرعية' : 'Sous-catégories'} ({cat.subcategories.length})
              </div>
              {cat.subcategories.map(sub => (
                <div key={sub.id} className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
                  <input
                    className={input}
                    value={sub.nameFr}
                    dir="ltr"
                    onChange={e =>
                      patch(cat.id, { subcategories: cat.subcategories.map(s => (s.id === sub.id ? { ...s, nameFr: e.target.value } : s)) })
                    }
                  />
                  <input
                    className={input}
                    value={sub.nameAr}
                    dir="rtl"
                    onChange={e =>
                      patch(cat.id, { subcategories: cat.subcategories.map(s => (s.id === sub.id ? { ...s, nameAr: e.target.value } : s)) })
                    }
                  />
                  <button type="button" onClick={() => removeSubcategory(cat, sub.id)} className="p-1.5 rounded-lg bg-rose-950/40 text-rose-300 cursor-pointer" title={ar ? 'حذف' : 'Supprimer'}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <div className="grid grid-cols-[1fr_1fr_auto] gap-2 items-center">
                <input
                  className={input}
                  placeholder={ar ? 'صنف فرعي جديد (بالفرنسية)' : 'Nouvelle sous-catégorie (français)'}
                  value={ns.nameFr}
                  dir="ltr"
                  onChange={e => setNewSub({ ...newSub, [cat.id]: { ...ns, nameFr: e.target.value } })}
                />
                <input
                  className={input}
                  placeholder={ar ? 'صنف فرعي جديد (بالعربية)' : 'Nouvelle sous-catégorie (arabe)'}
                  value={ns.nameAr}
                  dir="rtl"
                  onChange={e => setNewSub({ ...newSub, [cat.id]: { ...ns, nameAr: e.target.value } })}
                />
                <button type="button" onClick={() => addSubcategory(cat)} className="p-1.5 rounded-lg bg-blue-950/60 text-cyan-300 border border-cyan-500/40 cursor-pointer" title={ar ? 'إضافة' : 'Ajouter'}>
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })}

      <div className="bg-[#080F1C] p-4 rounded-2xl border border-blue-900/40 space-y-2">
        <div className="text-xs font-bold text-white">{ar ? 'إضافة صنف جديد' : 'Ajouter une catégorie'}</div>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
          <input
            className={input}
            placeholder={ar ? 'الاسم بالفرنسية (مثال: Moniteurs)' : 'Nom en français (ex. Moniteurs)'}
            value={newCat.nameFr}
            dir="ltr"
            onChange={e => setNewCat({ ...newCat, nameFr: e.target.value })}
          />
          <input
            className={input}
            placeholder={ar ? 'الاسم بالعربية (مثال: شاشات)' : 'Nom en arabe (ex. شاشات)'}
            value={newCat.nameAr}
            dir="rtl"
            onChange={e => setNewCat({ ...newCat, nameAr: e.target.value })}
          />
          <button type="button" onClick={addCategory} className="px-3 py-2 rounded-xl bg-blue-950/60 text-cyan-300 border border-cyan-500/40 text-xs font-bold flex items-center gap-1.5 justify-center cursor-pointer">
            <Plus className="w-3.5 h-3.5" />
            <span>{ar ? 'إضافة' : 'Ajouter'}</span>
          </button>
        </div>
        <p className="text-[11px] text-slate-500">
          {ar ? 'لا تنسَ الضغط على «حفظ» بعد التعديلات.' : 'N\u2019oubliez pas de cliquer sur « Enregistrer » après vos modifications.'}
        </p>
      </div>
    </div>
  );
};
