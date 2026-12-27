import { Copy, Gear, Moon, SignOut, Sun, UserCircle } from '@phosphor-icons/react';
import { toast } from 'sonner';
import { IconButton } from '@/components/shared/controls';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { runCommand } from '@/lib/commands';
import { applyTheme, resolveTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth';
import { usePreferencesStore } from '@/stores/preferences';

export interface AccountIdentity {
  name: string;
  email: string | null;
  isSignedIn: boolean;
}

interface IdentityUser {
  email?: string | null;
  is_anonymous?: boolean;
  user_metadata?: Record<string, unknown> | null;
}

/** Derives the account name and email shown at the top of the profile menu. */
export function accountIdentity(user: IdentityUser | null | undefined): AccountIdentity {
  if (!user) return { name: 'Not signed in', email: null, isSignedIn: false };
  const metadata = user.user_metadata ?? {};
  const metaName =
    typeof metadata.full_name === 'string'
      ? metadata.full_name
      : typeof metadata.name === 'string'
        ? metadata.name
        : null;
  const email = typeof user.email === 'string' && user.email.length > 0 ? user.email : null;
  const name =
    metaName?.trim() || (email ? email.split('@')[0] : user.is_anonymous ? 'Guest' : 'Account');
  return { name, email, isSignedIn: true };
}

async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to the selection fallback below.
  }
  try {
    const input = document.createElement('textarea');
    input.value = value;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(input);
    return copied;
  } catch {
    return false;
  }
}

export function ProfileMenu() {
  const session = useAuthStore((state) => state.session);
  const signOut = useAuthStore((state) => state.signOut);
  const theme = usePreferencesStore((state) => state.preferences.theme);
  const setPreference = usePreferencesStore((state) => state.setPreference);
  const identity = accountIdentity(session?.user);
  const isDark = resolveTheme(theme) === 'dark';

  const copyEmail = async () => {
    if (!identity.email) return;
    const copied = await copyText(identity.email);
    toast(copied ? 'Email copied' : 'Could not copy email', {
      description: copied ? identity.email : undefined,
    });
  };

  const toggleTheme = (checked: boolean) => {
    const next = checked ? 'dark' : 'light';
    void setPreference('theme', next);
    applyTheme(next);
  };

  const handleSignOut = async () => {
    try {
      await signOut();
      toast('Logged out');
    } catch (error) {
      toast('Could not log out', {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const handleContinueAnonymously = async () => {
    try {
      await useAuthStore.getState().continueAnonymously();
      toast('Signed in anonymously');
    } catch (error) {
      toast('Could not sign in anonymously', {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label="Account menu">
          <UserCircle className="size-4" weight="bold" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="flex items-start justify-between gap-2 px-2 py-1.5">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-ink">{identity.name}</div>
            <div className="mt-0.5 truncate text-xs text-muted" title={identity.email ?? undefined}>
              {identity.email ?? (identity.isSignedIn ? 'No email added' : 'Sign in to sync')}
            </div>
          </div>
          <button
            type="button"
            aria-label="Copy email"
            title="Copy email"
            disabled={!identity.email}
            onClick={() => void copyEmail()}
            className={cn(
              'grid size-6 shrink-0 place-items-center rounded-control text-muted outline-none',
              'hover:bg-hover hover:text-ink focus-visible:ring-1 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-40',
            )}
          >
            <Copy className="size-3.5" />
          </button>
        </div>

        <DropdownMenuSeparator />

        <div className="flex items-center justify-between gap-2 px-2 py-1.5 text-sm text-ink">
          <span className="flex items-center gap-2">
            {isDark ? <Moon className="size-4" /> : <Sun className="size-4" />}
            Dark mode
          </span>
          <Switch aria-label="Dark mode" checked={isDark} onCheckedChange={toggleTheme} />
        </div>

        <DropdownMenuSeparator />

        <DropdownMenuItem disabled={!identity.isSignedIn} onSelect={() => void handleSignOut()}>
          <SignOut className="size-4" />
          Log out
        </DropdownMenuItem>
        {identity.isSignedIn ? (
          <DropdownMenuItem onSelect={() => runCommand('app.settings')}>
            <Gear className="size-4" />
            Advanced settings
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => void handleContinueAnonymously()}>
            <UserCircle className="size-4 shrink-0" />
            Continue anonymously
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
