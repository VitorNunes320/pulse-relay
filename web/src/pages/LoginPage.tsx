import { useState, type FormEvent } from 'react';
import { api, type AuthSession } from '../lib/api';
import { Button, Field, Input, Logo } from '../components/ui';
import { cx } from '../lib/cx';

const CURL_EXAMPLE = `curl -X POST /api/v1/notifications \\
  -H "X-Api-Key: pr_live_..." \\
  -H "Idempotency-Key: order-4092-shipped" \\
  -d '{"templateCode":"order-shipped",
       "recipient":"ana@example.com",
       "variables":{"orderId":"4092"}}'`;

function PipelineDiagram() {
  const step = 'rounded-md border border-white/15 px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 bg-white/5';
  return (
    <div className="text-[11px] text-zinc-400" aria-label="Delivery pipeline">
      <div className="flex flex-wrap items-center gap-2">
        <span className={step}>POST /notifications</span>
        <span>→</span>
        <span className={step}>outbox (Postgres)</span>
        <span>→</span>
        <span className={step}>RabbitMQ</span>
        <span>→</span>
        <span className={cx(step, 'border-emerald-400/40 text-emerald-200')}>provider</span>
      </div>
      <p className="mt-3 ml-1 border-l border-dashed border-white/20 pl-3 leading-7">
        On failure it retries after 10s and 20s, then moves to the{' '}
        <span className={cx(step, 'py-0.5 border-signal/70 text-orange-200')}>DLQ</span> until someone replays it.
      </p>
    </div>
  );
}

export function LoginPage({ onAuthenticated }: { onAuthenticated: (session: AuthSession) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [tenantName, setTenantName] = useState('');
  const [userName, setUserName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [withSampleData, setWithSampleData] = useState(true);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError('');
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const session =
        mode === 'login'
          ? await api.login(email, password)
          : await api.register(tenantName, userName, email, password, withSampleData);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="bg-ink text-white px-8 py-10 lg:px-14 lg:py-14 flex flex-col gap-12">
        <div className="flex items-center gap-2.5 text-white">
          <span className="text-zinc-800">
            <Logo size={30} />
          </span>
          <span className="font-semibold tracking-tight">PulseRelay</span>
        </div>

        <div className="max-w-md">
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight">
            Email, webhooks and in-app messages through one API.
          </h1>
          <p className="mt-4 text-sm text-zinc-400 leading-relaxed">
            Each request is written to a Postgres outbox before anything is sent, so a crash doesn't lose
            it. Webhooks are signed with HMAC. If a provider keeps failing, the message lands in a
            dead-letter queue and stays there until you replay it.
          </p>
        </div>

        <PipelineDiagram />

        <pre className="mt-auto max-w-md overflow-x-auto rounded-md bg-black/40 border border-white/10 p-4 text-[11.5px] leading-relaxed font-mono text-zinc-300">
          {CURL_EXAMPLE}
        </pre>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <h2 className="text-xl font-semibold tracking-tight">
            {mode === 'login' ? 'Sign in' : 'Create a workspace'}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {mode === 'login' ? (
              <>
                No account yet?{' '}
                <button type="button" onClick={() => switchMode('register')} className="text-ink underline underline-offset-2">
                  Create a workspace
                </button>
              </>
            ) : (
              <>
                Already have one?{' '}
                <button type="button" onClick={() => switchMode('login')} className="text-ink underline underline-offset-2">
                  Sign in
                </button>
              </>
            )}
          </p>

          <form onSubmit={submit} className="mt-8 space-y-4">
            {mode === 'register' && (
              <>
                <Field label="Workspace name" htmlFor="tenant">
                  <Input
                    id="tenant"
                    required
                    value={tenantName}
                    onChange={(e) => setTenantName(e.target.value)}
                    placeholder="Acme Corp"
                  />
                </Field>
                <Field label="Your name" htmlFor="name">
                  <Input
                    id="name"
                    required
                    value={userName}
                    onChange={(e) => setUserName(e.target.value)}
                    placeholder="Jane Doe"
                  />
                </Field>
              </>
            )}
            <Field label="Email" htmlFor="email">
              <Input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
              />
            </Field>
            <Field label="Password" htmlFor="password">
              <Input
                id="password"
                type="password"
                required
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                minLength={mode === 'register' ? 8 : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'register' ? 'At least 8 characters' : ''}
              />
            </Field>

            {mode === 'register' && (
              <label className="flex items-start gap-2.5 text-sm text-ink-soft">
                <input
                  type="checkbox"
                  checked={withSampleData}
                  onChange={(e) => setWithSampleData(e.target.checked)}
                  className="mt-0.5 accent-ink"
                />
                <span>
                  Add sample data
                  <span className="block text-xs text-subtle">
                    3 templates and 4 deliveries, one of them stuck in the DLQ so you can try a replay.
                  </span>
                </span>
              </label>
            )}

            {error && (
              <p role="alert" className="text-sm text-rose-700">
                {error}
              </p>
            )}

            <Button type="submit" variant="primary" disabled={loading} className="w-full py-2.5">
              {loading ? 'One moment...' : mode === 'login' ? 'Sign in' : 'Create workspace'}
            </Button>
          </form>
        </div>
      </section>
    </div>
  );
}
