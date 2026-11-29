export type BrandKey = "mirentaya" | "11diez" | "lecta";

const LABELS: Record<BrandKey, string> = {
  mirentaya: "Mirentaya",
  "11diez": "11DIEZ",
  lecta: "LECTA",
};

export function getBrandLabel(brand: BrandKey | string | null | undefined): string {
  if (!brand) return "General";
  return LABELS[brand as BrandKey] || brand;
}

export function BrandBadge({ brand }: { brand: BrandKey }) {
  return (
    <span className="inline-flex items-center h-5 px-1.5 rounded-[4px] border border-[#E5E5E5] bg-[#FAFAFA] text-[12px] font-medium text-[#525252] whitespace-nowrap">
      {LABELS[brand]}
    </span>
  );
}

export type StatusTone = "neutral" | "green" | "amber" | "red";

const TONES: Record<StatusTone, string> = {
  neutral: "text-[#525252] bg-[#FAFAFA] border-[#E5E5E5]",
  green: "text-[#15803D] bg-[#15803D]/5 border-[#15803D]/20",
  amber: "text-[#B45309] bg-[#B45309]/5 border-[#B45309]/20",
  red: "text-[#B91C1C] bg-[#B91C1C]/5 border-[#B91C1C]/20",
};

export function StatusBadge({ tone, children }: { tone: StatusTone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex items-center h-5 px-1.5 rounded-[4px] border text-[12px] font-medium whitespace-nowrap ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}
