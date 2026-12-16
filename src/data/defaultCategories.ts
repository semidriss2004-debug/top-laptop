import type { CategoryDef } from '../types';

// The ten original categories, used until the category list is edited from the
// admin panel (and as a fallback when the list cannot be loaded).
export const DEFAULT_CATEGORIES: CategoryDef[] = [
  {
    id: 'gaming', nameFr: 'Gaming & e-Sport', nameAr: 'ألعاب ورياضات إلكترونية', icon: 'gamepad', accent: 'cyan',
    active: true, showInMenu: true, featured: true, taglineFr: 'RTX 4060 / 4070 / 4080', taglineAr: 'RTX 4060 / 4070 / 4080',
    order: 1, subcategories: [],
  },
  {
    id: 'professional', nameFr: 'Créateurs & Pro', nameAr: 'صناع المحتوى والمحترفين', icon: 'laptop', accent: 'blue',
    active: true, showInMenu: true, featured: true, taglineFr: 'MacBook Pro • OLED • WS', taglineAr: 'MacBook Pro • OLED • WS',
    order: 2, subcategories: [],
  },
  {
    id: 'business', nameFr: 'Bureautique & Entreprise', nameAr: 'إدارة وأعمال مكتبية', icon: 'briefcase', accent: 'emerald',
    active: true, showInMenu: true, featured: true, taglineFr: 'ThinkPad • Latitude • EliteBook', taglineAr: 'ThinkPad • Latitude • EliteBook',
    order: 3, subcategories: [],
  },
  {
    id: 'laptops', nameFr: 'PC Portables', nameAr: 'أجهزة محمولة', icon: 'laptop', accent: 'blue',
    active: true, showInMenu: false, featured: false, order: 4, subcategories: [],
  },
  {
    id: 'desktops', nameFr: 'PC de Bureau', nameAr: 'أجهزة مكتبية', icon: 'monitor', accent: 'teal',
    active: true, showInMenu: true, featured: false, order: 5, subcategories: [],
  },
  {
    id: 'software_digital', nameFr: 'Logiciels & Licences', nameAr: 'برامج ورخص رقمية', icon: 'key', accent: 'indigo',
    active: true, showInMenu: true, featured: true, taglineFr: 'Windows • Office • Antivirus', taglineAr: 'Windows • Office • Antivirus',
    order: 6,
    subcategories: [
      { id: 'operating_systems', nameFr: "Systèmes d'exploitation", nameAr: 'أنظمة التشغيل' },
      { id: 'office_productivity', nameFr: 'Bureautique', nameAr: 'برامج المكتب' },
      { id: 'security_antivirus', nameFr: 'Sécurité & Antivirus', nameAr: 'الحماية ومضادات الفيروسات' },
      { id: 'engineering_design', nameFr: 'Ingénierie & Design', nameAr: 'الهندسة والتصميم' },
      { id: 'other_digital', nameFr: 'Autres produits digitaux', nameAr: 'منتجات رقمية أخرى' },
    ],
  },
  {
    id: 'laptop_bags_cases', nameFr: 'Sacs & Housses PC', nameAr: 'حقائب وحوافظ PC', menuNameFr: 'Sacs & Housses', icon: 'bag', accent: 'amber',
    active: true, showInMenu: true, featured: true, taglineFr: 'Protection antichoc & étanche', taglineAr: 'حماية احترافية ومقاومة للماء',
    order: 7,
    subcategories: [
      { id: 'backpack', nameFr: 'Sac à dos', nameAr: 'حقيبة ظهر' },
      { id: 'shoulder_bag', nameFr: 'Sacoche bandoulière', nameAr: 'حقيبة كتف' },
      { id: 'sleeve', nameFr: 'Housse de protection', nameAr: 'غلاف حماية' },
      { id: 'hard_case', nameFr: 'Mallette rigide antichoc', nameAr: 'حقيبة صلبة مقاومة للصدمات' },
      { id: 'carrying_bag', nameFr: 'Sac de transport', nameAr: 'حقيبة نقل' },
    ],
  },
  {
    id: 'accessories', nameFr: 'Accessoires', nameAr: 'إكسسوارات', icon: 'headphones', accent: 'cyan',
    active: true, showInMenu: true, featured: false, order: 8, subcategories: [],
  },
  {
    id: 'components', nameFr: 'Composants', nameAr: 'مكونات وقطع غيار', icon: 'cpu', accent: 'slate',
    active: true, showInMenu: false, featured: false, order: 9, subcategories: [],
  },
  {
    id: 'printers', nameFr: 'Imprimantes', nameAr: 'طابعات وماسحات', icon: 'printer', accent: 'slate',
    active: true, showInMenu: false, featured: false, order: 10, subcategories: [],
  },
];
