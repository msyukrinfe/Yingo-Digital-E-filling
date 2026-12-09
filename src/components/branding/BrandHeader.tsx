interface BrandHeaderProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function BrandHeader({ size = 'md', className = '' }: BrandHeaderProps) {
  const logoDimensions =
    size === 'lg'
      ? 'w-14 h-14 sm:w-16 sm:h-16 p-1'
      : size === 'sm'
      ? 'w-9 h-9 p-0.5'
      : 'w-10 h-10 p-0.5';

  const titleClasses =
    size === 'lg'
      ? 'text-lg sm:text-xl md:text-[22px] font-bold tracking-[0.04em] leading-tight'
      : size === 'sm'
      ? 'text-[13px] font-bold tracking-[0.03em] leading-tight'
      : 'text-sm font-bold tracking-[0.035em] leading-tight';

  const subtitleClasses =
    size === 'lg'
      ? 'text-xs sm:text-[13px] font-semibold tracking-[0.34em] leading-none mt-1.5'
      : size === 'sm'
      ? 'text-[10px] font-semibold tracking-[0.28em] leading-none mt-1'
      : 'text-[10.5px] font-semibold tracking-[0.3em] leading-none mt-1';

  return (
    <div className={`flex items-center gap-3.5 min-w-0 ${className}`}>
      <div
        className={`${logoDimensions} rounded-full bg-white shrink-0 shadow-[0_2px_10px_rgba(16,27,56,0.35)] ring-1 ring-[#DFB55C]/35 flex items-center justify-center`}
      >
        <img
          src="/logo.png"
          alt="ตราสัญลักษณ์ศูนย์ส่งเสริมการเรียนรู้ระดับอำเภอยี่งอ"
          className="w-full h-full object-contain"
        />
      </div>

      <div className="min-w-0 flex flex-col justify-center">
        <span className={`font-heading text-[#F1F5F9] whitespace-nowrap truncate ${titleClasses}`}>
          YINGO E-SARABAN
        </span>
        <span className={`font-heading text-[#DFB55C] uppercase whitespace-nowrap ${subtitleClasses}`}>
          DIGITAL
        </span>
      </div>
    </div>
  );
}
