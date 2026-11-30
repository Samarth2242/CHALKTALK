import React from 'react';
import { ArrowUpRight } from 'lucide-react';

/** 01 / UPLOAD DOCS: 3D isometric stacked document keycaps & code/note card */
export const UploadDocsIllustration: React.FC<{ className?: string }> = ({ className = 'w-24 h-24' }) => (
  <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
    {/* 3D depth shadow card */}
    <rect x="34" y="22" width="58" height="72" rx="8" fill="#0D1520" />
    {/* Electric blue back tab */}
    <rect x="30" y="18" width="58" height="72" rx="8" fill="#5298FF" stroke="#0D1520" strokeWidth="1.6" />
    {/* Crisp off-white front sheet */}
    <rect x="24" y="28" width="58" height="70" rx="8" fill="#F7F7F5" stroke="#0D1520" strokeWidth="1.6" />
    {/* Header bar */}
    <rect x="33" y="38" width="28" height="14" rx="4" fill="#FF5D22" stroke="#0D1520" strokeWidth="1.3" />
    <path d="M39 45H55" stroke="#F7F7F5" strokeWidth="2" strokeLinecap="round" />
    {/* Clean lines */}
    <path d="M33 62H72" stroke="#0D1520" strokeWidth="2" strokeLinecap="round" />
    <path d="M33 71H66" stroke="#0D1520" strokeWidth="2" strokeLinecap="round" />
    <path d="M33 80H56" stroke="#C084FC" strokeWidth="3.5" strokeLinecap="round" />
  </svg>
);

/** 02 / YOUTUBE LINK: 3D keycap media window with coral play & timeline */
export const VideoLectureIllustration: React.FC<{ className?: string }> = ({ className = 'w-24 h-24' }) => (
  <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
    {/* Deep 3D bottom extrusion */}
    <rect x="18" y="30" width="86" height="58" rx="9" fill="#0D1520" />
    {/* Main crisp window */}
    <rect x="16" y="22" width="84" height="58" rx="8" fill="#F7F7F5" stroke="#0D1520" strokeWidth="1.6" />
    {/* Top dark bar */}
    <path d="M16 30C16 25.5817 19.5817 22 24 22H92C96.4183 22 100 25.5817 100 30V35H16V30Z" fill="#0D1520" />
    <circle cx="25" cy="28.5" r="2" fill="#FF5D22" />
    <circle cx="32" cy="28.5" r="2" fill="#FACC15" />
    <circle cx="39" cy="28.5" r="2" fill="#4ADE80" />
    {/* Play button keycap */}
    <rect x="42" y="42" width="32" height="26" rx="6" fill="#FF5D22" stroke="#0D1520" strokeWidth="1.4" />
    <path d="M54 49L65 55L54 61V49Z" fill="#F7F7F5" />
    {/* Speech bubble below */}
    <rect x="28" y="88" width="60" height="16" rx="8" fill="#C084FC" stroke="#0D1520" strokeWidth="1.4" />
    <circle cx="46" cy="96" r="2.2" fill="#0D1520" />
    <circle cx="58" cy="96" r="2.2" fill="#0D1520" />
    <circle cx="70" cy="96" r="2.2" fill="#0D1520" />
  </svg>
);

/** 03 / LIVE DRAW: 3D Cursor, keycap & geometric pencil */
export const LiveDrawIllustration: React.FC<{ className?: string }> = ({ className = 'w-24 h-24' }) => (
  <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
    {/* Lavender keycap base */}
    <rect x="24" y="26" width="46" height="46" rx="10" fill="#0D1520" />
    <rect x="20" y="20" width="46" height="46" rx="9" fill="#C084FC" stroke="#0D1520" strokeWidth="1.6" />
    <path d="M33 43L40 50L54 34" stroke="#0D1520" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
    {/* Geometric 3D pencil */}
    <g transform="rotate(-24 72 74)">
      <rect x="44" y="68" width="52" height="14" rx="2" fill="#F7F7F5" stroke="#0D1520" strokeWidth="1.5" />
      <path d="M96 68L108 75L96 82V68Z" fill="#FF5D22" stroke="#0D1520" strokeWidth="1.5" strokeLinejoin="round" />
      <rect x="38" y="68" width="8" height="14" rx="2" fill="#5298FF" stroke="#0D1520" strokeWidth="1.5" />
    </g>
    {/* Crisp cursor arrow */}
    <path d="M74 34L81 58L86 49L95 45L74 34Z" fill="#F7F7F5" stroke="#0D1520" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);

/** 04 / TRY SAMPLE: Mint green & electric blue isometric wave keycaps */
export const FourierSampleIllustration: React.FC<{ className?: string }> = ({ className = 'w-24 h-24' }) => (
  <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
    {/* Blue 3D block */}
    <rect x="20" y="34" width="46" height="46" rx="9" fill="#0D1520" />
    <rect x="17" y="28" width="46" height="46" rx="9" fill="#5298FF" stroke="#0D1520" strokeWidth="1.6" />
    <path d="M26 51C32 39 38 39 43 51C48 63 54 63 57 51" stroke="#F7F7F5" strokeWidth="2.8" strokeLinecap="round" />
    {/* Mint green overlapping keycap */}
    <rect x="56" y="48" width="46" height="46" rx="9" fill="#0D1520" />
    <rect x="53" y="42" width="46" height="46" rx="9" fill="#4ADE80" stroke="#0D1520" strokeWidth="1.6" />
    <text x="76" y="71" textAnchor="middle" fill="#0D1520" fontSize="18" fontWeight="700" fontFamily="Space Grotesk, sans-serif">
      f(x)
    </text>
  </svg>
);

export const IndexBadge: React.FC<{ num: string }> = ({ num }) => (
  <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#0D1520] text-[#F7F7F5] font-mono text-[10px] font-medium tracking-tight shrink-0">
    {num}
  </span>
);

export const SplitSessionButton: React.FC<{
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
}> = ({ label, onClick, disabled, loading }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className="group inline-flex items-stretch rounded-md overflow-hidden border border-[#0D1520] shadow-[0_3px_12px_rgba(13,21,32,0.14)] transition-transform hover:-translate-y-0.5 disabled:opacity-60 cursor-pointer"
  >
    <span className="px-5 py-2.5 bg-[#0D1520] text-[#F7F7F5] font-display text-xs sm:text-sm font-medium tracking-wide flex items-center gap-2">
      {label}
    </span>
    <span className="px-3 bg-[#5298FF] group-hover:bg-[#3f88f5] text-[#0D1520] flex items-center justify-center border-l border-[#0D1520] transition-colors">
      <ArrowUpRight className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
    </span>
  </button>
);

export const AccentPill: React.FC<{
  children: React.ReactNode;
  onClick?: () => void;
  active?: boolean;
  className?: string;
}> = ({ children, onClick, active, className = '' }) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[3px] border border-[#0D1520] font-mono text-[11px] font-semibold uppercase tracking-wider transition-colors cursor-pointer ${
      active
        ? 'bg-[#0D1520] text-[#FFFFFF]'
        : 'bg-[#5298FF] text-[#0D1520] hover:bg-[#3f88f5]'
    } ${className}`}
  >
    {children}
  </button>
);
