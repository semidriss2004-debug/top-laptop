import React from 'react';
import { useTheme } from '../../context/ThemeContext';
import { useLanguage } from '../../context/LanguageContext';
import { 
  Palette, 
  Check, 
  Eye 
} from 'lucide-react';

export const ThemesManagerView: React.FC = () => {
  const { 
    activeThemeId, 
    setTheme, 
    allThemes,
    startPreview,
    stopPreview,
    previewThemeId
  } = useTheme();

  const { language } = useLanguage();

  return (
    <div className="space-y-6">
      {/* Top Banner & Weekly Rotation Controls */}
      <div className="bg-[#080F1C] p-5 rounded-2xl border border-blue-900/40 space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Palette className="w-5 h-5 text-cyan-400" />
              <span>Gestion des Thèmes Visuels & Identité de Marque</span>
            </h3>
            <p className="text-xs text-slate-400">
              Basculez entre 6 thèmes exclusifs conçus pour TOP LAPTOP avec maintien strict du logo officiel. Le thème choisi reste affiché jusqu'à ce que vous le changiez.
            </p>
          </div>
        </div>

        {/* Live Preview Notification Bar */}
        {previewThemeId && (
          <div className="p-3 bg-cyan-950/80 border border-cyan-400 text-cyan-200 text-xs rounded-xl flex items-center justify-between animate-pulse">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-cyan-400" />
              <span>
                Mode prévisualisation actif : <strong>{(() => { const th = allThemes.find(t => t.id === previewThemeId); return language === 'ar' ? th?.nameAr : th?.nameFr; })()}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setTheme(previewThemeId)}
                className="px-3 py-1 bg-cyan-400 hover:bg-cyan-300 text-black font-extrabold rounded-lg text-xs"
              >
                Appliquer définitivement
              </button>
              <button
                onClick={stopPreview}
                className="px-3 py-1 bg-slate-800 text-slate-300 rounded-lg text-xs hover:text-white"
              >
                Quitter l'aperçu
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Themes Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {allThemes.map(theme => {
          const isActive = theme.id === activeThemeId;

          return (
            <div
              key={theme.id}
              className={`relative rounded-3xl p-5 border transition-all duration-300 flex flex-col justify-between overflow-hidden ${
                isActive
                  ? 'border-cyan-400 bg-[#0A1428] shadow-[0_0_30px_rgba(0,140,255,0.3)] ring-2 ring-cyan-400/50'
                  : 'border-blue-900/40 bg-[#080F1C] hover:border-slate-600'
              }`}
            >
              {/* Theme Color Showcase Strip */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span 
                      className="w-4 h-4 rounded-full shadow-sm"
                      style={{ backgroundColor: theme.primaryColor }}
                    />
                    <span 
                      className="w-4 h-4 rounded-full shadow-sm"
                      style={{ backgroundColor: theme.accentColor }}
                    />
                    <span 
                      className="w-4 h-4 rounded-full border border-slate-700 shadow-sm"
                      style={{ backgroundColor: theme.bgColor }}
                    />
                  </div>

                  {isActive && (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-cyan-500/20 text-cyan-300 border border-cyan-400/40 flex items-center gap-1">
                      <Check className="w-3 h-3" />
                      <span>Actif</span>
                    </span>
                  )}
                </div>

                <div>
                  <h4 className="text-base font-black text-white">
                    {language === 'ar' ? theme.nameAr : theme.nameFr}
                  </h4>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    {language === 'ar' ? theme.descriptionAr : theme.descriptionFr}
                  </p>
                </div>

                {/* Micro Component Preview */}
                <div 
                  className="p-3 rounded-xl border text-xs space-y-2"
                  style={{ backgroundColor: theme.cardBgColor, borderColor: theme.borderColor }}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold" style={{ color: theme.textColor }}>TOP LAPTOP</span>
                    <span 
                      className="px-2 py-0.5 rounded text-[10px] font-bold"
                      style={{ backgroundColor: theme.badgeBg, color: theme.badgeText }}
                    >
                      APERÇU BOUTON
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full overflow-hidden bg-black/40">
                    <div 
                      className="h-full rounded-full"
                      style={{ width: '70%', backgroundColor: theme.primaryColor }}
                    />
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-4 mt-4 border-t border-blue-900/30 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => startPreview(theme.id)}
                  className="px-3 py-1.5 rounded-xl bg-blue-950/80 hover:bg-blue-900 text-slate-300 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Eye className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Prévisualiser</span>
                </button>

                <button
                  type="button"
                  disabled={isActive}
                  onClick={() => setTheme(theme.id)}
                  className={`px-4 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    isActive
                      ? 'bg-emerald-950 text-emerald-400 border border-emerald-500/40 cursor-default'
                      : 'bg-blue-600 hover:bg-cyan-500 hover:text-black text-white shadow-md'
                  }`}
                >
                  {isActive ? 'Thème En Cours' : 'Activer ce Thème'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
