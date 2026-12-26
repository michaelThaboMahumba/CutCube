import type { Icon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

export interface SettingRowDef {
  id: string;
  name: string;
  description: string;
  control: ReactNode;
  changed?: boolean;
  onReset?: () => void;
  keywords?: string;
}

export interface SettingGroupDef {
  id: string;
  title: string;
  rows: SettingRowDef[];
  block?: ReactNode;
  keywords?: string;
}

export interface SettingsTabDef {
  id: string;
  title: string;
  icon: Icon;
  groups: SettingGroupDef[];
}
