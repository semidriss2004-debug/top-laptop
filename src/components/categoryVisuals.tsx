import React from 'react';
import {
  Gamepad2, Laptop, Briefcase, Monitor, Key, Headphones, Cpu, Printer, Mouse, Keyboard, Cable, Tag, Sparkles,
  type LucideIcon,
} from 'lucide-react';
import type { CategoryAccent, CategoryIconKey } from '../types';

// Icons and colours a category can use (chosen in the admin panel). The default
// categories keep the icons and colours the storefront already used.
export const CATEGORY_ICONS: Record<CategoryIconKey, LucideIcon> = {
  gamepad: Gamepad2,
  laptop: Laptop,
  briefcase: Briefcase,
  monitor: Monitor,
  key: Key,
  bag: Briefcase,
  headphones: Headphones,
  cpu: Cpu,
  printer: Printer,
  mouse: Mouse,
  keyboard: Keyboard,
  cable: Cable,
  tag: Tag,
  sparkles: Sparkles,
};

interface AccentStyle {
  icon: string;          // header ribbon icon colour
  selected: string;      // header ribbon selected button
  hover: string;         // header ribbon hover
  menuText: string;      // mobile menu text colour
  card: string;          // home page department card icon tile
}

export const CATEGORY_ACCENTS: Record<CategoryAccent, AccentStyle> = {
  cyan: { icon: 'text-cyan-400', selected: 'bg-blue-600', hover: 'hover:text-white', menuText: 'text-cyan-300', card: 'from-cyan-500/20 to-blue-600/10 border-cyan-500/40 text-cyan-400' },
  blue: { icon: 'text-blue-400', selected: 'bg-blue-600', hover: 'hover:text-white', menuText: 'text-blue-300', card: 'from-blue-500/20 to-indigo-600/10 border-blue-500/40 text-blue-400' },
  slate: { icon: 'text-slate-400', selected: 'bg-blue-600', hover: 'hover:text-white', menuText: 'text-slate-200', card: 'from-slate-500/20 to-blue-900/10 border-slate-500/40 text-slate-300' },
  teal: { icon: 'text-teal-400', selected: 'bg-blue-600', hover: 'hover:text-white', menuText: 'text-teal-300', card: 'from-teal-500/20 to-cyan-600/10 border-teal-500/40 text-teal-400' },
  emerald: { icon: 'text-slate-400', selected: 'bg-blue-600', hover: 'hover:text-white', menuText: 'text-slate-200', card: 'from-emerald-500/20 to-teal-600/10 border-emerald-500/40 text-emerald-400' },
  indigo: { icon: 'text-indigo-400', selected: 'bg-indigo-600', hover: 'hover:text-indigo-400', menuText: 'text-indigo-300', card: 'from-indigo-500/20 to-purple-600/10 border-indigo-500/40 text-indigo-400' },
  amber: { icon: 'text-amber-400', selected: 'bg-amber-600', hover: 'hover:text-amber-400', menuText: 'text-amber-300', card: 'from-amber-500/20 to-orange-600/10 border-amber-500/40 text-amber-400' },
  purple: { icon: 'text-purple-400', selected: 'bg-purple-600', hover: 'hover:text-purple-400', menuText: 'text-purple-300', card: 'from-purple-500/20 to-indigo-600/10 border-purple-500/40 text-purple-400' },
};

export const CategoryIcon: React.FC<{ icon: CategoryIconKey; className?: string }> = ({ icon, className }) => {
  const Icon = CATEGORY_ICONS[icon] || Tag;
  return <Icon className={className} />;
};

export function accentOf(accent: CategoryAccent | undefined): AccentStyle {
  return CATEGORY_ACCENTS[accent || 'cyan'] || CATEGORY_ACCENTS.cyan;
}
