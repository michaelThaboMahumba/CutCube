import type { SettingRowDef } from '@/features/settings/types';

export const selectClass =
  'h-8 rounded-md border border-input bg-popover px-2 text-sm text-popover-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30';

export function SettingRow({ id, name, description, control, changed, onReset }: SettingRowDef) {
  return (
    <div id={id} className="border-b border-border/60 py-3 last:border-0">
      <div className="flex items-start justify-between gap-8">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm">
            <span>{name}</span>
            {changed && onReset && (
              <button
                type="button"
                onClick={onReset}
                className="rounded text-[10px] text-muted-foreground underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                Reset
              </button>
            )}
          </div>
          <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{description}</div>
        </div>
        <div className="shrink-0 pt-0.5">{control}</div>
      </div>
    </div>
  );
}
