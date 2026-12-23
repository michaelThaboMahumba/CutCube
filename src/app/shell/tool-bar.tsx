import type { ReactNode } from 'react';

export function ToolBar({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-8 shrink-0 items-center gap-px border-b border-line bg-bar px-2">
      {children}
    </div>
  );
}
