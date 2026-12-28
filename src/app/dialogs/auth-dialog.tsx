import { type FormEvent, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { type AuthMode, useAuthStore } from '@/stores/auth';
import { useUIStore } from '@/stores/ui';

const fieldClass =
  'h-9 w-full rounded-control border border-control bg-bar px-3 text-sm text-ink outline-none placeholder:text-muted/60 focus-visible:border-accent';

export function AuthDialog() {
  const open = useUIStore((state) => state.authOpen);
  const setOpen = useUIStore((state) => state.setAuthOpen);
  const submitAuth = useAuthStore((state) => state.submitAuth);

  const [mode, setMode] = useState<AuthMode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isAnonymous = useAuthStore((state) => Boolean(state.session?.user.is_anonymous));

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const outcome = await submitAuth(mode, email, password);
      if (outcome.kind === 'signed-in') {
        toast(outcome.message);
        setOpen(false);
        setPassword('');
      } else if (outcome.kind === 'confirmation_sent') {
        setNotice(outcome.message);
      } else {
        setError(outcome.message);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not sign in.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-sm gap-5">
        <DialogHeader className="items-center gap-3 text-center">
          <img src="/logo/cutcube-mark.svg" alt="" className="size-10" />
          <DialogTitle className="text-xl">
            {mode === 'sign-in' ? 'Log in to CutCube' : 'Create your account'}
          </DialogTitle>
          <DialogDescription className="text-center text-xs leading-relaxed">
            {isAnonymous && mode === 'sign-up'
              ? 'Add an email and password to keep your current projects and credits.'
              : 'Free editing is included. Log in to keep your projects and use AI features.'}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-1 rounded-control border border-line bg-bar p-1">
          {(['sign-in', 'sign-up'] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => switchMode(option)}
              className={cn(
                'rounded-[3px] py-1.5 text-xs font-medium outline-none transition-colors focus-visible:ring-1 focus-visible:ring-accent',
                mode === option ? 'bg-active text-ink' : 'text-muted hover:text-ink',
              )}
            >
              {option === 'sign-in' ? 'Log in' : 'Sign up'}
            </button>
          ))}
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="block text-xs text-muted">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              className={fieldClass}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="auth-password" className="block text-xs text-muted">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 6 characters"
              className={fieldClass}
            />
          </div>

          {error && <p className="text-xs text-danger">{error}</p>}
          {notice && <p className="text-xs text-accent">{notice}</p>}

          <Button type="submit" size="lg" disabled={busy} className="w-full">
            {busy ? 'Please wait…' : mode === 'sign-in' ? 'Log in' : 'Create account'}
          </Button>
        </form>

        <p className="text-center text-[11px] leading-relaxed text-muted">
          By continuing, you agree to our Terms of Service and Privacy Policy.
        </p>
      </DialogContent>
    </Dialog>
  );
}
