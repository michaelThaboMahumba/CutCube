import { BillingSection } from '@/features/billing/components/billing-section';
import type { SettingGroupDef } from '@/features/settings/types';

export const billingGroups: SettingGroupDef[] = [
  {
    id: 'subscription',
    title: 'Plan and subscription',
    keywords:
      'billing subscription plan usage credits cancel resume refund invoice payment method portal go pro zen',
    rows: [],
    block: <BillingSection />,
  },
];
