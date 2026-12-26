import {
  Export,
  Gear,
  Info,
  MagnifyingGlass,
  PencilSimple,
  Receipt,
  Sparkle,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { SettingRow } from '@/features/settings/components/setting-row';
import { useAboutSettings } from '@/features/settings/tabs/about-tab';
import { useAiSettings } from '@/features/settings/tabs/ai-tab';
import { billingGroups } from '@/features/settings/tabs/billing-tab';
import { useEditingSettings } from '@/features/settings/tabs/editing-tab';
import { useExportSettings } from '@/features/settings/tabs/export-tab';
import { useGeneralSettings } from '@/features/settings/tabs/general-tab';
import type { SettingGroupDef, SettingsTabDef } from '@/features/settings/types';
import { cn } from '@/lib/utils';

function groupMatches(group: SettingGroupDef, tabTitle: string, query: string): boolean {
  const meta = `${group.title} ${group.keywords ?? ''}`.toLowerCase();
  return tabTitle.toLowerCase().includes(query) || meta.includes(query);
}

function filterGroups(
  groups: SettingGroupDef[],
  tabTitle: string,
  query: string,
): SettingGroupDef[] {
  return groups
    .map((group) => {
      if (groupMatches(group, tabTitle, query)) return group;
      const rows = group.rows.filter((row) =>
        `${row.name} ${row.description} ${row.keywords ?? ''}`.toLowerCase().includes(query),
      );
      if (rows.length === 0) return null;
      return { ...group, rows };
    })
    .filter((group): group is SettingGroupDef => group !== null);
}

function SettingsGroupView({
  group,
  showHeading,
}: {
  group: SettingGroupDef;
  showHeading: boolean;
}) {
  return (
    <div id={group.id} className="mt-5 scroll-mt-4">
      {showHeading && (
        <h3 className="text-[11px] tracking-[0.06em] text-muted-foreground uppercase">
          {group.title}
        </h3>
      )}
      <div className="mt-1">
        {group.rows.map((row) => (
          <SettingRow key={row.id} {...row} />
        ))}
        {group.block}
      </div>
    </div>
  );
}

export function SettingsScreen() {
  const generalGroups = useGeneralSettings();
  const editingGroups = useEditingSettings();
  const exportGroups = useExportSettings();
  const aiGroups = useAiSettings();
  const aboutGroups = useAboutSettings();
  const [query, setQuery] = useState('');
  const [activeId, setActiveId] = useState('general');

  const tabs: SettingsTabDef[] = [
    { id: 'general', title: 'General', icon: Gear, groups: generalGroups },
    { id: 'editing', title: 'Editing', icon: PencilSimple, groups: editingGroups },
    { id: 'export', title: 'Export', icon: Export, groups: exportGroups },
    { id: 'ai', title: 'AI', icon: Sparkle, groups: aiGroups },
    { id: 'billing', title: 'Billing & Subscription', icon: Receipt, groups: billingGroups },
    { id: 'about', title: 'About', icon: Info, groups: aboutGroups },
  ];

  const normalizedQuery = query.trim().toLowerCase();
  const visibleTabs: SettingsTabDef[] = normalizedQuery
    ? tabs
        .map((tab) => ({
          ...tab,
          groups: filterGroups(tab.groups, tab.title, normalizedQuery),
        }))
        .filter((tab) => tab.groups.length > 0)
    : tabs.filter((tab) => tab.id === activeId);

  const selectTab = (id: string) => {
    setActiveId(id);
    setQuery('');
  };

  return (
    <div className="flex h-full min-h-0">
      <aside className="flex w-[240px] shrink-0 flex-col border-r border-border bg-sidebar">
        <div className="px-3 pt-4 pb-2 text-[11px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
          Settings
        </div>
        <div className="px-3 pb-3">
          <div className="flex h-8 items-center gap-2 rounded-md border border-input bg-background/40 px-2">
            <MagnifyingGlass className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search settings"
              aria-label="Search settings"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
            />
          </div>
        </div>

        <div
          aria-label="Settings sections"
          role="tablist"
          aria-orientation="vertical"
          className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = !normalizedQuery && tab.id === activeId;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`settings-tab-${tab.id}`}
                aria-selected={active}
                aria-controls="settings-panel"
                onClick={() => selectTab(tab.id)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                  active
                    ? 'bg-active font-medium text-ink'
                    : 'text-muted-foreground hover:bg-hover hover:text-ink',
                )}
              >
                <Icon
                  className={cn('size-3.5 shrink-0', active && 'text-primary')}
                  weight={active ? 'fill' : 'regular'}
                />
                <span className="truncate">{tab.title}</span>
              </button>
            );
          })}
        </div>
      </aside>

      <div className="min-w-0 flex-1 overflow-y-auto">
        <div
          id="settings-panel"
          role="tabpanel"
          aria-labelledby={normalizedQuery ? undefined : `settings-tab-${activeId}`}
          className="mx-auto max-w-3xl px-8 py-6"
        >
          {normalizedQuery && visibleTabs.length === 0 ? (
            <div className="py-16 text-center text-sm text-muted-foreground">
              No settings match “{query}”.
            </div>
          ) : (
            visibleTabs.map((tab) => (
              <section key={tab.id} id={`settings-${tab.id}`} className="mb-10 scroll-mt-4">
                <h1 className="text-base font-medium">{tab.title}</h1>
                {tab.groups.map((group) => (
                  <SettingsGroupView
                    key={group.id}
                    group={group}
                    showHeading={group.rows.length > 0}
                  />
                ))}
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
