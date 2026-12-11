import React from 'react';

interface BrandLogoProps {
  className?: string;
  alt?: string;
  priority?: boolean;
}

export const MAMA_SAM_LOGO_SRC = '/assets/aistudio/B2BA464C-4E3D-435E-B5B5-3FC5EB89ED22_88a64867.png';

export const BrandLogo: React.FC<BrandLogoProps> = ({
  className = 'w-10 h-10',
  alt = 'Mama Sam Mini Supermarket Logo',
  priority = false
}) => {
  return (
    <span
      className={`relative inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 bg-[#002687] ring-1 ring-black/10 shadow-xs select-none ${className}`}
    >
      <img
        src={MAMA_SAM_LOGO_SRC}
        alt={alt}
        width={1254}
        height={1254}
        decoding="async"
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        className="w-full h-full object-cover scale-[1.08] translate-y-[1.65%] pointer-events-none"
      />
    </span>
  );
};
