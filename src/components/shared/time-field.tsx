import { formatPrecise } from '@/lib/format';

interface TimeFieldProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
}

export function TimeField({ label, value, onChange, step = 1 }: TimeFieldProps) {
  return (
    <div>
      <div className="text-muted">{label}</div>
      <div className="mt-1 flex items-center gap-1">
        <span className="flex h-7 flex-1 items-center rounded-control border border-control bg-bar px-2 font-mono text-[12px]">
          {formatPrecise(value)}
        </span>
        <button
          type="button"
          onClick={() => onChange(value - step)}
          aria-label={`${label} minus ${step} second`}
          className="h-7 rounded-control border border-control bg-hover px-2 text-[13px] hover:bg-active"
        >
          −
        </button>
        <button
          type="button"
          onClick={() => onChange(value + step)}
          aria-label={`${label} plus ${step} second`}
          className="h-7 rounded-control border border-control bg-hover px-2 text-[13px] hover:bg-active"
        >
          +
        </button>
      </div>
    </div>
  );
}
