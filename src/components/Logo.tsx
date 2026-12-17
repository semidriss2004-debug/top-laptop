import React from 'react';

interface LogoProps {
  className?: string;
  showText?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export const Logo: React.FC<LogoProps> = ({ className = '', showText = true, size = 'md' }) => {
  const iconSizes = {
    sm: 'w-8 h-8',
    md: 'w-10 h-10',
    lg: 'w-14 h-14'
  };

  const textSizes = {
    sm: 'text-base',
    md: 'text-xl',
    lg: 'text-2xl'
  };

  return (
    <div className={`flex items-center gap-3 select-none ${className}`}>
      <div className={`relative flex items-center justify-center ${iconSizes[size]}`}>
        {/* Glow halo */}
        <div className="absolute inset-0 bg-blue-500/20 rounded-xl blur-md" />
        <img
          src="/brand-logo-header.webp"
          alt="TOP LAPTOP"
          width={56}
          height={56}
          className="relative w-full h-full object-contain rounded-xl drop-shadow-[0_0_8px_rgba(0,140,255,0.7)]"
        />
      </div>

      {showText && (
        <div className="flex flex-col tracking-tight" dir="ltr">
          <div dir="ltr" className={`font-black font-sans leading-none flex items-center gap-1.5 ${textSizes[size]}`}>
            <span className="text-white">TOP</span>
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-cyan-300 to-blue-500">
              LAPTOP
            </span>
          </div>
          <span className="text-[9px] font-bold tracking-[0.25em] text-cyan-400/90 uppercase mt-0.5">
            Algeria Tech
          </span>
        </div>
      )}
    </div>
  );
};
