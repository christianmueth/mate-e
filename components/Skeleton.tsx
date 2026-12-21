/** Placeholder lines with a moving light while something loads; screen readers get the label. */
export default function Skeleton({ label, rows = 3, className = "mt-4", rowClassName = "h-10" }: { label: string; rows?: number; className?: string; rowClassName?: string }) {
  return (
    <div role="status" className={`space-y-2 ${className}`}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden="true" className={`ai-skeleton rounded-xl ${rowClassName}`} style={{ animationDelay: `${index * 0.12}s` }} />
      ))}
    </div>
  );
}
