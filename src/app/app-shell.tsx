import type { ReactNode } from 'react';
import { TitleBar } from '@/app/shell/title-bar';

interface AppShellProps {
  title: string;
  subtitle?: string;
  primaryAction?: ReactNode;
  toolbar?: ReactNode;
  statusBar?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  title,
  subtitle,
  primaryAction,
  toolbar,
  statusBar,
  children,
}: AppShellProps) {
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-app text-ink">
      <TitleBar title={title} subtitle={subtitle} primaryAction={primaryAction} />
      {toolbar}
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      {statusBar}
    </div>
  );
}
