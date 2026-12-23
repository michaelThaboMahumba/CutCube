import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface ResizablePanelProps {
  side: 'left' | 'right';
  width: number;
  min: number;
  max: number;
  onWidthChange: (width: number) => void;
  children: ReactNode;
}

export function ResizablePanel({
  side,
  width,
  min,
  max,
  onWidthChange,
  children,
}: ResizablePanelProps) {
  const drag = useRef<{ startX: number; startWidth: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    drag.current = { startX: event.clientX, startWidth: width };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const delta =
      side === 'left' ? event.clientX - drag.current.startX : drag.current.startX - event.clientX;
    onWidthChange(Math.min(max, Math.max(min, drag.current.startWidth + delta)));
  };

  const stopDragging = () => {
    drag.current = null;
    setDragging(false);
  };

  return (
    <div
      className={cn(
        'relative flex shrink-0 flex-col bg-panel',
        side === 'left' ? 'border-r border-line' : 'border-l border-line',
      )}
      style={{ width }}
    >
      {children}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={side === 'left' ? 'Resize library panel' : 'Resize context panel'}
        aria-valuenow={width}
        aria-valuemin={min}
        aria-valuemax={max}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={stopDragging}
        onPointerCancel={stopDragging}
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') onWidthChange(Math.max(min, width - 8));
          if (event.key === 'ArrowRight') onWidthChange(Math.min(max, width + 8));
        }}
        className={cn(
          'absolute inset-y-0 z-10 w-1 cursor-col-resize transition-colors hover:bg-accent/40 focus-visible:bg-accent/60',
          dragging && 'bg-accent/60',
          side === 'left' ? '-right-0.5' : '-left-0.5',
        )}
      />
    </div>
  );
}
