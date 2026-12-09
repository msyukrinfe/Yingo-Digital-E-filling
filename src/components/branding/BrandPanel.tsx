import { BrandHeader } from './BrandHeader';
import { DigitalDocumentIllustration } from './DigitalDocumentIllustration';

export function BrandPanel() {
  return (
    <aside
      aria-label="YINGO E-SARABAN DIGITAL Branding"
      className="relative overflow-hidden lg:w-[44%] xl:w-[42%] text-[#F1F5F9] flex flex-col justify-between px-6 py-7 sm:px-10 sm:py-9 lg:px-12 lg:py-11 shrink-0"
      style={{
        background: 'linear-gradient(145deg, #101B38 0%, #1E3562 54%, #244C80 100%)',
      }}
    >
      {/* Decorative Minimal Abstract Background */}
      <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
        {/* Subtle Dot Grid Pattern */}
        <div
          className="absolute inset-0 opacity-[0.16]"
          style={{
            backgroundImage: 'radial-gradient(rgba(241, 245, 249, 0.35) 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />

        {/* Soft Radial Glow */}
        <div
          className="absolute -top-24 -right-24 w-80 h-80 rounded-full opacity-35"
          style={{
            background: 'radial-gradient(circle, rgba(223, 181, 92, 0.24) 0%, transparent 70%)',
          }}
        />
        <div
          className="absolute -bottom-28 -left-24 w-96 h-96 rounded-full opacity-40"
          style={{
            background: 'radial-gradient(circle, rgba(36, 76, 128, 0.55) 0%, transparent 70%)',
          }}
        />

        {/* Thin Geometric Lines & Abstract Circular Patterns */}
        <svg
          className="hidden sm:block absolute inset-0 w-full h-full opacity-[0.14]"
          viewBox="0 0 600 800"
          preserveAspectRatio="none"
          fill="none"
        >
          <circle cx="520" cy="110" r="170" stroke="#F7E6B9" strokeWidth="1" />
          <circle cx="520" cy="110" r="240" stroke="#94A3B8" strokeWidth="0.8" />
          <circle cx="70" cy="700" r="190" stroke="#94A3B8" strokeWidth="0.8" />
          <line x1="0" y1="620" x2="600" y2="490" stroke="#DFB55C" strokeWidth="0.7" />
          <line x1="80" y1="0" x2="80" y2="800" stroke="#94A3B8" strokeWidth="0.5" strokeDasharray="4 8" />
        </svg>
      </div>

      {/* Top Zone: Single Brand Title Lockup (Logo Left, App Name Right) */}
      <div className="relative z-10 flex items-center justify-between">
        <BrandHeader size="lg" />
      </div>

      {/* Center Zone: Minimal Digital Document Illustration (hidden on very small mobile screens to keep layout compact) */}
      <div className="relative z-10 hidden sm:flex flex-1 items-center justify-center py-6 lg:py-8">
        <DigitalDocumentIllustration className="max-w-[300px] lg:max-w-[360px]" />
      </div>

      {/* Subtle Champagne Gold Hairline Bottom Accent (no text clutter) */}
      <div className="relative z-10 hidden lg:block pt-2" aria-hidden="true">
        <div className="h-[1px] w-16 bg-gradient-to-r from-[#DFB55C]/70 to-transparent" />
      </div>
    </aside>
  );
}
