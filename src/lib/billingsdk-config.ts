/** Configuration shared by the Billing SDK components, adapted to CutCube plans. */

export type CutCubePlanId = 'go' | 'zen' | 'pro';
export type CheckoutMethod = 'cards' | 'digital-wallets';

export interface Usage {
  name: string;
  usage: number;
  limit: number;
}

export interface Plan {
  id: string;
  title: string;
  description: string;
  highlight?: boolean;
  type?: 'monthly' | 'payg';
  currency?: string;
  monthlyPrice: string;
  originalMonthlyPrice?: string;
  yearlyPrice?: string;
  buttonText: string;
  badge?: string;
  features: { name: string; icon: string; iconColor?: string }[];
}

export interface CurrentPlan {
  plan: Plan;
  type: 'monthly' | 'payg' | 'custom';
  price?: string;
  nextBillingDate?: string;
  paymentMethod?: string;
  status: 'active' | 'inactive' | 'past_due' | 'cancelled';
}

const check = { name: '', icon: 'check' };

function feature(name: string) {
  return { ...check, name };
}

/**
 * Public plan presentation only. Allowances and prices charged are resolved
 * server-side from the billing configuration tables; these labels mirror the
 * published Go / Zen / Pro pricing.
 */
export const plans: Plan[] = [
  {
    id: 'zen',
    title: 'Zen',
    description: 'Pay as you go, without a monthly subscription.',
    type: 'payg',
    currency: '$',
    monthlyPrice: '0',
    buttonText: 'Add credits',
    badge: 'Pay as you go',
    features: [
      feature('Full access to video editing tools'),
      feature('Edit and export your videos'),
      feature('Create transcripts on your computer'),
      feature('Pay for AI voiceovers as you use them'),
      feature('Pay for AI transcription as you use it'),
      feature('Keep your projects on your device'),
      feature('Zen credit top-up: Lite 10k credits – $1.00'),
      feature('Zen credit top-up: Flash 50k credits – $5.00'),
      feature('Zen credit top-up: Drive 100k credits – $10.00'),
    ],
  },
  {
    id: 'go',
    title: 'Go',
    description: 'For creators who make videos regularly.',
    type: 'monthly',
    currency: '$',
    monthlyPrice: '9.99',
    buttonText: 'Choose Go',
    features: [
      feature('Full access to video editing tools'),
      feature('Edit and export your videos'),
      feature('Monthly AI transcription allowance'),
      feature('Monthly AI voiceover allowance'),
      feature('AI help with writing scripts'),
      feature('Local transcription does not use your allowance'),
      feature('All your projects stay on your device'),
    ],
  },
  {
    id: 'pro',
    title: 'Pro',
    description: 'For creators with bigger production needs.',
    type: 'monthly',
    currency: '$',
    monthlyPrice: '30',
    buttonText: 'Choose Pro',
    highlight: true,
    badge: 'Popular',
    features: [
      feature('Everything in Go'),
      feature('Higher monthly AI transcription allowance'),
      feature('Higher monthly AI voiceover allowance'),
      feature('Priority AI processing'),
      feature('Advanced video creation tools'),
      feature('Priority support'),
    ],
  },
];

export const planById = (id: string): Plan | undefined => plans.find((plan) => plan.id === id);

/** Price amount as displayed on cards and dialogs, resolved from published config. */
export function planAmountLabel(plan: Plan): string {
  const raw = plan.monthlyPrice.trim();
  const numeric = Number(raw);
  return raw !== '' && Number.isFinite(numeric)
    ? `${plan.currency ?? '$'}${raw}`
    : plan.monthlyPrice;
}

export function planPriceLabel(plan: Plan): string {
  if (plan.type === 'payg') return 'Pay as you go';
  return `${planAmountLabel(plan)} / month`;
}

export const pricingNotes = [
  'Local transcription runs on your computer and does not use your cloud allowance.',
  'Cloud transcription uses your monthly allowance or your Zen credit balance.',
  'AI voiceovers count toward your voiceover allowance.',
  'Unused Go and Pro allowances reset at the start of each billing month.',
  'When you reach your limit, you can add credits to keep going.',
];
