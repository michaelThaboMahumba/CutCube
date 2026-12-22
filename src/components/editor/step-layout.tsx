import type { ReactNode } from 'react';
import { useUIStore } from '@/stores/ui';

export function StepLayout({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  const rightSidebarOpen = useUIStore((state) => state.rightSidebarOpen);

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col gap-3.5 p-[18px]">{children}</div>
      {rightSidebarOpen && (
        <aside className="flex w-[290px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-border bg-sidebar p-[18px] text-[13px]">
          {aside}
        </aside>
      )}
    </div>
  );
}

export function AsideCard({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-panel p-3.5 leading-relaxed">
      {children}
    </div>
  );
}
