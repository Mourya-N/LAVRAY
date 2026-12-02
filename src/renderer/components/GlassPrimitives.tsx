import React from 'react';

export type GlassMaterial = 'liquid' | 'frosted' | 'clear' | 'floating' | 'popover';

const MATERIAL_CLASS: Record<GlassMaterial, string> = {
  liquid: 'glass-liquid',
  frosted: 'glass-frosted',
  clear: 'glass-clear',
  floating: 'glass-floating',
  popover: 'glass-popover'
};

interface GlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  material?: GlassMaterial;
}

/**
 * Shared LAVRAY Liquid Glass surface primitive implementing the 4-tier material hierarchy.
 */
export const GlassSurface: React.FC<GlassSurfaceProps> = ({
  material = 'frosted',
  className = '',
  children,
  ...rest
}) => (
  <div className={`${MATERIAL_CLASS[material]} ${className}`.trim()} {...rest}>
    {children}
  </div>
);

interface GlassSearchCapsuleProps extends React.HTMLAttributes<HTMLDivElement> {
  rounded?: 'full' | 'xl' | '2xl';
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Shared Liquid Glass search & address capsule used across New Tab, WebSearch,
 * LAVRAY Search, and HAYA Agent so every search input shares the same material behavior.
 */
export const GlassSearchCapsule: React.FC<GlassSearchCapsuleProps> = ({
  rounded = 'full',
  size = 'md',
  className = '',
  children,
  ...rest
}) => {
  const radiusCls =
    rounded === 'full' ? 'rounded-full' : rounded === '2xl' ? 'rounded-2xl' : 'rounded-xl';
  const paddingCls =
    size === 'lg' ? 'px-5 py-3.5 gap-3' : size === 'sm' ? 'px-3 h-[32px] gap-2' : 'px-4 py-2.5 gap-2.5';

  return (
    <div
      className={`glass-capsule relative flex items-center border ${radiusCls} ${paddingCls} ${className}`.trim()}
      {...rest}
    >
      {children}
    </div>
  );
};
