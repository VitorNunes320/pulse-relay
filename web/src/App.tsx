import { Fragment, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FileCode2,
  KeyRound,
  LogOut,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  ApiError,
  api,
  type ApiKeyDto,
  type AuthSession,
  type CreateApiKeyResponse,
  type DashboardMetricsDto,
  type NotificationDto,
  type TemplateDto,
  type TenantSettingsDto,
} from './lib/api';

type Tab = 'overview' | 'playground' | 'templates' | 'logs' | 'keys';

const STORAGE_KEY = 'pulserelay.session';

const TAB_META: Record<Tab, { title: string; subtitle: string }> = {
  overview: {
    title: 'Overview',
    subtitle: 'Delivery health, channel distribution, and recent activity across your workspace.',
  },
  playground: {
    title: 'Send Playground',
    subtitle: 'Dispatch a test notification through the transactional outbox with optional idempotency.',
  },
  templates: {
    title: 'Templates',
    subtitle: 'Reusable message templates with server-side variable interpolation.',
  },
  logs: {
    title: 'Delivery Logs & DLQ',
    subtitle: 'Inspect per-attempt provider responses and replay dead-lettered messages.',
  },
  keys: {
    title: 'API Keys & Security',
    subtitle: 'Manage ingestion credentials and inspect your HMAC-SHA256 webhook signing secret.',
  },
};

function StatusIndicator({ status }: { status: string }) {
  const map: Record<string, { dot: string; text: string; bg: string }> = {
    Delivered: { dot: 'bg-emerald-600', text: 'text-emerald-800', bg: 'bg-emerald-50 border-emerald-200' },
    Queued: { dot: 'bg-blue-600', text: 'text-blue-800', bg: 'bg-blue-50 border-blue-200' },
    Pending: { dot: 'bg-zinc-400', text: 'text-zinc-700', bg: 'bg-zinc-100 border-zinc-200' },
    Retrying: { dot: 'bg-amber-600', text: 'text-amber-800', bg: 'bg-amber-50 border-amber-200' },
    DeadLettered: { dot: 'bg-rose-600', text: 'text-rose-800', bg: 'bg-rose-50 border-rose-200' },
  };
  const style = map[status] ?? map.Pending;
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded-md border ${style.bg} ${style.text}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
      {status}
    </span>
  );
}

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as AuthSession) : null;
    } catch {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
  });

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [tenantName, setTenantName] = useState('');
  const [userName, setUserName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<Tab>('overview');
  const [metrics, setMetrics] = useState<DashboardMetricsDto | null>(null);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [templates, setTemplates] = useState<TemplateDto[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyDto[]>([]);
  const [settings, setSettings] = useState<TenantSettingsDto | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [banner, setBanner] = useState<{ text: string; tone: 'info' | 'error' } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const showInfo = (text: string) => setBanner({ text, tone: 'info' });
  const showError = (text: string) => setBanner({ text, tone: 'error' });

  // Filters
  const [statusFilter, setStatusFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [searchFilter, setSearchFilter] = useState('');

  // Playground state
  const [pgTemplateCode, setPgTemplateCode] = useState('');
  const [pgChannel, setPgChannel] = useState<'Email' | 'Webhook' | 'InApp'>('Email');
  const [pgRecipient, setPgRecipient] = useState('customer@example.com');
  const [pgSubject, setPgSubject] = useState('Welcome to PulseRelay');
  const [pgBody, setPgBody] = useState('Hello {{customerName}}, your order #{{orderId}} is confirmed.');
  const [pgVariables, setPgVariables] = useState('{"customerName": "Ana", "orderId": "4092"}');
  const [pgIdempotency, setPgIdempotency] = useState('');

  // Template form state
  const [tplCode, setTplCode] = useState('');
  const [tplName, setTplName] = useState('');
  const [tplChannel, setTplChannel] = useState<'Email' | 'Webhook' | 'InApp'>('Email');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');
  const [tplPreview, setTplPreview] = useState<string>('');

  // API key form state
  const [newKeyName, setNewKeyName] = useState('');
  const [createdKey, setCreatedKey] = useState<CreateApiKeyResponse | null>(null);
  const [revealSecret, setRevealSecret] = useState(false);
  const [expandedNotifId, setExpandedNotifId] = useState<string | null>(null);

  const loadWorkspace = async (activeSession: AuthSession, allowRefresh = true) => {
    setLoadingData(true);
    try {
      const [m, n, t, k, s] = await Promise.all([
        api.getMetrics(activeSession.accessToken),
        api.getNotifications(activeSession.accessToken, {
          status: statusFilter || undefined,
          channel: channelFilter || undefined,
          search: searchFilter || undefined,
        }),
        api.getTemplates(activeSession.accessToken),
        api.getApiKeys(activeSession.accessToken),
        api.getTenantSettings(activeSession.accessToken),
      ]);
      setMetrics(m);
      setNotifications(n);
      setTemplates(t);
      setApiKeys(k);
      setSettings(s);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && allowRefresh && activeSession.refreshToken) {
        try {
          const refreshed = await api.refresh(activeSession.refreshToken);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(refreshed));
          setSession(refreshed);
          await loadWorkspace(refreshed, false);
          return;
        } catch {
          localStorage.removeItem(STORAGE_KEY);
          setSession(null);
          return;
        }
      }
      showError(err instanceof Error ? err.message : 'Failed to load workspace data.');
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (session) {
      void loadWorkspace(session);
    }
  }, [session, statusFilter, channelFilter]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      const result =
        authMode === 'login'
          ? await api.login(email, password)
          : await api.register(tenantName, userName, email, password);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(result));
      setSession(result);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
  };

  const handleSendPlayground = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    try {
      const parsedVars = pgVariables.trim() ? (JSON.parse(pgVariables) as Record<string, string>) : {};
      const res = await api.enqueueNotification(session.accessToken, {
        templateCode: pgTemplateCode || undefined,
        channel: pgTemplateCode ? undefined : pgChannel,
        recipient: pgRecipient,
        subject: pgTemplateCode ? undefined : pgSubject,
        body: pgTemplateCode ? undefined : pgBody,
        variables: parsedVars,
        idempotencyKey: pgIdempotency || undefined,
      });
      showInfo(
        res.deduplicated
          ? `Deduplicated: existing notification ${res.notificationId} (${res.status}) returned for key "${res.idempotencyKey}".`
          : `Queued notification ${res.notificationId} with key "${res.idempotencyKey}".`
      );
      setTimeout(() => void loadWorkspace(session), 1200);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to send notification.');
    }
  };

  const handleReplay = async (id: string) => {
    if (!session) return;
    try {
      await api.replayNotification(session.accessToken, id);
      showInfo(`Notification ${id} requeued for delivery.`);
      setTimeout(() => void loadWorkspace(session), 1200);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to replay notification.');
    }
  };

  const handleCreateTemplate = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    try {
      await api.createTemplate(session.accessToken, {
        code: tplCode,
        name: tplName,
        channel: tplChannel,
        subject: tplSubject,
        body: tplBody,
      });
      setTplCode('');
      setTplName('');
      setTplSubject('');
      setTplBody('');
      setTplPreview('');
      showInfo('Template saved.');
      await loadWorkspace(session);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to create template.');
    }
  };

  const handlePreviewTemplate = async () => {
    if (!session) return;
    try {
      const res = await api.previewTemplate(session.accessToken, tplSubject, tplBody, {
        customerName: 'Ana',
        orderId: '9041',
        amount: '149.90',
      });
      setTplPreview(`Subject: ${res.renderedSubject}\nBody: ${res.renderedBody}`);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Preview failed.');
    }
  };

  const handleCreateApiKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!session || !newKeyName.trim()) return;
    try {
      const res = await api.createApiKey(session.accessToken, newKeyName.trim());
      setCreatedKey(res);
      setNewKeyName('');
      await loadWorkspace(session);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to generate API key.');
    }
  };

  const handleRevokeKey = async (id: string) => {
    if (!session) return;
    try {
      await api.revokeApiKey(session.accessToken, id);
      showInfo('API key revoked.');
      await loadWorkspace(session);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to revoke API key.');
    }
  };

  const copyToClipboard = async (text: string, label: string, tokenKey: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(tokenKey);
      showInfo(`${label} copied to clipboard.`);
      setTimeout(() => setCopiedId((prev) => (prev === tokenKey ? null : prev)), 1800);
    } catch {
      showError(`Could not copy ${label.toLowerCase()}.`);
    }
  };

  const switchTab = (next: Tab) => {
    setTab(next);
    setBanner(null);
  };

  if (!session) {
    return (
      <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#f8f9fa] text-[#111318]">
        <section className="lg:col-span-5 bg-[#111318] text-white p-8 lg:p-12 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#e2e5eb]">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#1d4ed8] flex items-center justify-center">
                <Activity className="w-4 h-4 text-white" />
              </div>
              <span className="text-base font-semibold tracking-tight">PulseRelay</span>
            </div>

            <h1 className="mt-12 text-3xl font-semibold tracking-tight leading-tight text-white max-w-sm">
              Multi-tenant notification orchestrator
            </h1>
            <p className="mt-4 text-sm text-zinc-400 leading-relaxed max-w-sm">
              Route transactional email, HMAC-signed webhooks, and in-app events from one idempotent API with PostgreSQL outbox guarantees and dead-letter replay.
            </p>
          </div>

          <div className="mt-10 pt-8 border-t border-zinc-800 space-y-4">
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="text-zinc-500">Delivery pipeline</div>
                <div className="mt-1 font-mono text-zinc-200">Outbox + RabbitMQ</div>
              </div>
              <div>
                <div className="text-zinc-500">Webhook signing</div>
                <div className="mt-1 font-mono text-zinc-200">HMAC-SHA256 + SSRF Guard</div>
              </div>
              <div>
                <div className="text-zinc-500">Isolation model</div>
                <div className="mt-1 font-mono text-zinc-200">Tenant query filters</div>
              </div>
              <div>
                <div className="text-zinc-500">Retry policy</div>
                <div className="mt-1 font-mono text-zinc-200">3 attempts + DLQ replay</div>
              </div>
            </div>
          </div>
        </section>

        <section className="lg:col-span-7 flex items-center justify-center p-6 sm:p-12">
          <div className="w-full max-w-md bg-white border border-[#e2e5eb] rounded-xl p-8 shadow-xs">
            <div className="flex border-b border-[#e2e5eb] mb-6">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError('');
                }}
                className={`pb-3 pr-5 text-sm font-medium border-b-2 transition-colors ${
                  authMode === 'login'
                    ? 'border-[#1d4ed8] text-[#111318]'
                    : 'border-transparent text-[#525866] hover:text-[#111318]'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setAuthError('');
                }}
                className={`pb-3 px-5 text-sm font-medium border-b-2 transition-colors ${
                  authMode === 'register'
                    ? 'border-[#1d4ed8] text-[#111318]'
                    : 'border-transparent text-[#525866] hover:text-[#111318]'
                }`}
              >
                Create tenant
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {authMode === 'register' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#525866] mb-1.5">
                      Workspace / Tenant Name
                    </label>
                    <input
                      required
                      value={tenantName}
                      onChange={(e) => setTenantName(e.target.value)}
                      placeholder="Acme Corp"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318] placeholder:text-[#868c98]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#525866] mb-1.5">Your Name</label>
                    <input
                      required
                      value={userName}
                      onChange={(e) => setUserName(e.target.value)}
                      placeholder="Vitor Nunes"
                      className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318] placeholder:text-[#868c98]"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1.5">Work Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="demo@pulserelay.dev"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318] placeholder:text-[#868c98]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1.5">Password</label>
                <input
                  type="password"
                  required
                  minLength={authMode === 'register' ? 8 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={authMode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318] placeholder:text-[#868c98]"
                />
              </div>

              {authError && (
                <div className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-2.5 text-sm font-medium rounded-lg bg-[#1d4ed8] hover:bg-[#1e40af] text-white disabled:opacity-50 transition-colors"
              >
                {authLoading ? 'Working...' : authMode === 'login' ? 'Sign in' : 'Create workspace'}
              </button>

              {authMode === 'login' && (
                <p className="text-center text-xs text-[#525866] pt-1">
                  New workspace? Switch to{' '}
                  <button
                    type="button"
                    onClick={() => setAuthMode('register')}
                    className="text-[#1d4ed8] font-medium hover:underline"
                  >
                    Create tenant
                  </button>{' '}
                  to provision an isolated environment.
                </p>
              )}
            </form>
          </div>
        </section>
      </div>
    );
  }

  const navItems: Array<{ id: Tab; label: string; icon: typeof Activity; badge?: number }> = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'playground', label: 'Send Playground', icon: Send },
    { id: 'templates', label: 'Templates', icon: FileCode2, badge: templates.length || undefined },
    {
      id: 'logs',
      label: 'Delivery Logs & DLQ',
      icon: Clock,
      badge: metrics?.deadLetteredCount ? metrics.deadLetteredCount : undefined,
    },
    { id: 'keys', label: 'API Keys & Security', icon: KeyRound },
  ];

  const activeMeta = TAB_META[tab];

  return (
    <div className="min-h-screen flex bg-[#f8f9fa] text-[#111318]">
      <aside className="w-60 shrink-0 sticky top-0 h-screen bg-[#f3f4f6] border-r border-[#e2e5eb] flex flex-col">
        <div className="px-4 py-4 border-b border-[#e2e5eb]">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-[#111318] flex items-center justify-center shrink-0">
              <Activity className="w-3.5 h-3.5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold tracking-tight text-[#111318] truncate">PulseRelay</div>
              <div className="text-xs text-[#525866] truncate">{session.tenantName}</div>
            </div>
          </div>
        </div>

        <nav className="p-2.5 space-y-0.5 flex-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => switchTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-white text-[#111318] shadow-2xs ring-1 ring-[#e2e5eb]'
                    : 'text-[#525866] hover:bg-black/5 hover:text-[#111318]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#1d4ed8]' : 'text-[#868c98]'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded ${
                      item.id === 'logs'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-zinc-200/80 text-[#525866]'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#e2e5eb] text-xs space-y-2">
          <div className="px-2">
            <div className="text-[#111318] font-medium truncate">{session.userName}</div>
            <div className="text-[#525866] truncate">{session.email}</div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-[#525866] hover:bg-black/5 hover:text-[#111318] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs border-b border-[#e2e5eb] px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight text-[#111318]">{activeMeta.title}</h1>
            <p className="text-xs text-[#525866] mt-0.5">{activeMeta.subtitle}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => void loadWorkspace(session)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-[#e2e5eb] text-[#111318] rounded-lg hover:bg-[#f8f9fa] transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#525866] ${loadingData ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {tab !== 'playground' && (
              <button
                onClick={() => switchTab('playground')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                Send notification
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full mx-auto">
          {banner && (
            <div
              className={`mb-5 px-4 py-2.5 text-xs rounded-lg flex justify-between items-center border ${
                banner.tone === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-blue-50 border-blue-200 text-blue-900'
              }`}
            >
              <span>{banner.text}</span>
              <button
                onClick={() => setBanner(null)}
                className="font-medium opacity-75 hover:opacity-100 ml-4 shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {tab === 'overview' && metrics && (
            <div className="space-y-6">
              <div className="bg-white border border-[#e2e5eb] rounded-xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#e2e5eb] overflow-hidden">
                <div className="p-5">
                  <div className="text-xs font-medium text-[#525866]">Total Notifications</div>
                  <div className="text-2xl font-semibold tabular-nums tracking-tight text-[#111318] mt-1.5">
                    {metrics.totalNotifications}
                  </div>
                  <div className="text-xs text-[#868c98] mt-1">All channels combined</div>
                </div>

                <div className="p-5">
                  <div className="text-xs font-medium text-[#525866]">Delivery Rate</div>
                  <div className="text-2xl font-semibold tabular-nums tracking-tight text-emerald-700 mt-1.5">
                    {metrics.deliveryRatePercent}%
                  </div>
                  <div className="text-xs text-[#868c98] mt-1">{metrics.deliveredCount} delivered</div>
                </div>

                <div className="p-5">
                  <div className="text-xs font-medium text-[#525866]">Avg Latency</div>
                  <div className="text-2xl font-semibold tabular-nums tracking-tight text-[#111318] mt-1.5">
                    {metrics.averageDurationMs} ms
                  </div>
                  <div className="text-xs text-[#868c98] mt-1">Mean provider response</div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('DeadLettered');
                    switchTab('logs');
                  }}
                  className="p-5 text-left hover:bg-[#f8f9fa] transition-colors"
                >
                  <div className="text-xs font-medium text-[#525866]">Dead-Lettered (DLQ)</div>
                  <div
                    className={`text-2xl font-semibold tabular-nums tracking-tight mt-1.5 ${
                      metrics.deadLetteredCount > 0 ? 'text-rose-700' : 'text-[#111318]'
                    }`}
                  >
                    {metrics.deadLetteredCount}
                  </div>
                  <div className="text-xs text-[#1d4ed8] font-medium mt-1">
                    {metrics.deadLetteredCount > 0 ? 'Inspect failed deliveries' : 'Queue healthy'}
                  </div>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <section className="lg:col-span-5 bg-white border border-[#e2e5eb] rounded-xl p-5">
                  <h2 className="text-sm font-semibold text-[#111318] mb-4">Volume by Channel</h2>
                  {Object.keys(metrics.byChannel).length === 0 ? (
                    <p className="text-xs text-[#525866]">
                      No notifications dispatched yet. Use Send Playground to dispatch your first event.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {Object.entries(metrics.byChannel).map(([channel, count]) => {
                        const pct = metrics.totalNotifications
                          ? Math.round((count / metrics.totalNotifications) * 100)
                          : 0;
                        return (
                          <div key={channel}>
                            <div className="flex justify-between text-xs mb-1.5">
                              <span className="font-medium text-[#111318]">{channel}</span>
                              <span className="font-mono tabular-nums text-[#525866]">
                                {count} ({pct}%)
                              </span>
                            </div>
                            <div className="h-1.5 bg-[#f3f4f6] rounded-full overflow-hidden">
                              <div className="h-full bg-[#1d4ed8] rounded-full" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="lg:col-span-7 bg-white border border-[#e2e5eb] rounded-xl p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-sm font-semibold text-[#111318]">Recent Deliveries</h2>
                    <button
                      type="button"
                      onClick={() => switchTab('logs')}
                      className="text-xs font-medium text-[#1d4ed8] hover:underline"
                    >
                      View all logs
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="text-xs text-[#525866]">No deliveries recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-[#e2e5eb]">
                      {notifications.slice(0, 5).map((n) => (
                        <div key={n.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                          <div className="min-w-0">
                            <div className="font-medium text-[#111318] truncate">{n.recipient}</div>
                            <div className="text-[#525866] font-mono text-[11px] truncate mt-0.5">
                              {n.channel} / {n.idempotencyKey}
                            </div>
                          </div>
                          <StatusIndicator status={n.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {tab === 'playground' && (
            <form
              onSubmit={handleSendPlayground}
              className="max-w-2xl bg-white border border-[#e2e5eb] rounded-xl p-6 space-y-5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#525866] mb-1.5">
                    Template (optional)
                  </label>
                  <select
                    value={pgTemplateCode}
                    onChange={(e) => setPgTemplateCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318]"
                  >
                    <option value="">Custom inline message</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.code}>
                        {t.name} ({t.channel})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#525866] mb-1.5">Channel</label>
                  <select
                    disabled={Boolean(pgTemplateCode)}
                    value={pgChannel}
                    onChange={(e) => setPgChannel(e.target.value as 'Email' | 'Webhook' | 'InApp')}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318] disabled:bg-[#f3f4f6] disabled:text-[#868c98]"
                  >
                    <option value="Email">Email</option>
                    <option value="Webhook">Webhook</option>
                    <option value="InApp">InApp</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#525866] mb-1.5">
                    Recipient (email, URL, or user ID)
                  </label>
                  <input
                    required
                    value={pgRecipient}
                    onChange={(e) => setPgRecipient(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318]"
                  />
                  <p className="text-[11px] text-[#868c98] mt-1">
                    Simulated DLQ endpoint:{' '}
                    <code className="text-[#525866]">https://simulate.pulserelay.local/hooks/fail</code>
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#525866] mb-1.5">
                    Idempotency-Key (optional)
                  </label>
                  <input
                    value={pgIdempotency}
                    onChange={(e) => setPgIdempotency(e.target.value)}
                    placeholder="order-4092-shipped"
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#e2e5eb] rounded-lg text-[#111318] placeholder:text-[#868c98]"
                  />
                </div>
              </div>

              {!pgTemplateCode && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[#525866] mb-1.5">Subject</label>
                    <input
                      value={pgSubject}
                      onChange={(e) => setPgSubject(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#525866] mb-1.5">Body</label>
                    <textarea
                      rows={3}
                      value={pgBody}
                      onChange={(e) => setPgBody(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318]"
                    />
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium text-[#525866] mb-1.5">
                  Template Variables (JSON)
                </label>
                <textarea
                  rows={2}
                  value={pgVariables}
                  onChange={(e) => setPgVariables(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#f8f9fa] border border-[#e2e5eb] rounded-lg text-[#111318]"
                />
              </div>

              <div className="pt-1">
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg transition-colors"
                >
                  <Send className="w-4 h-4" />
                  Dispatch Notification
                </button>
              </div>
            </form>
          )}

          {tab === 'templates' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleCreateTemplate}
                className="lg:col-span-6 bg-white border border-[#e2e5eb] rounded-xl p-5 space-y-3.5 self-start"
              >
                <h2 className="text-sm font-semibold text-[#111318]">New Template</h2>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    required
                    placeholder="Code (e.g. invoice-paid)"
                    value={tplCode}
                    onChange={(e) => setTplCode(e.target.value)}
                    className="px-3 py-2 text-sm font-mono bg-white border border-[#e2e5eb] rounded-lg text-[#111318] placeholder:text-[#868c98]"
                  />
                  <select
                    value={tplChannel}
                    onChange={(e) => setTplChannel(e.target.value as 'Email' | 'Webhook' | 'InApp')}
                    className="px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318]"
                  >
                    <option value="Email">Email</option>
                    <option value="Webhook">Webhook</option>
                    <option value="InApp">InApp</option>
                  </select>
                </div>
                <input
                  required
                  placeholder="Display Name"
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318] placeholder:text-[#868c98]"
                />
                <input
                  placeholder="Subject (supports {{variables}})"
                  value={tplSubject}
                  onChange={(e) => setTplSubject(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318] placeholder:text-[#868c98]"
                />
                <textarea
                  required
                  rows={4}
                  placeholder="Body with {{customerName}} and {{orderId}}"
                  value={tplBody}
                  onChange={(e) => setTplBody(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318] placeholder:text-[#868c98]"
                />
                {tplPreview && (
                  <pre className="p-3 text-xs bg-[#f8f9fa] border border-[#e2e5eb] rounded-lg text-[#111318] whitespace-pre-wrap">
                    {tplPreview}
                  </pre>
                )}
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handlePreviewTemplate}
                    className="px-3 py-2 text-xs font-medium bg-white border border-[#e2e5eb] text-[#111318] rounded-lg hover:bg-[#f8f9fa]"
                  >
                    Preview variables
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-medium bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg"
                  >
                    Save Template
                  </button>
                </div>
              </form>

              <div className="lg:col-span-6 space-y-3">
                {templates.length === 0 ? (
                  <div className="bg-white border border-[#e2e5eb] rounded-xl p-6 text-xs text-[#525866]">
                    No templates created yet. Define a reusable template on the left to reference it by code in API calls.
                  </div>
                ) : (
                  templates.map((t) => (
                    <div key={t.id} className="bg-white border border-[#e2e5eb] rounded-xl p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-semibold text-[#111318] text-sm">{t.name}</span>
                          <span className="ml-2 text-xs font-mono text-[#1d4ed8]">{t.code}</span>
                        </div>
                        <span className="text-xs px-2 py-0.5 rounded-md bg-[#f3f4f6] text-[#525866] font-medium shrink-0">
                          {t.channel}
                        </span>
                      </div>
                      <p className="text-xs text-[#525866] mt-1.5">{t.subject}</p>
                      <p className="text-xs text-[#868c98] mt-1 font-mono truncate">{t.body}</p>
                      <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-[#e2e5eb]">
                        <div className="flex flex-wrap gap-1.5">
                          {t.variables.map((v) => (
                            <span
                              key={v}
                              className="text-[11px] px-1.5 py-0.5 rounded bg-[#f3f4f6] text-[#111318] font-mono"
                            >
                              {`{{${v}}}`}
                            </span>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPgTemplateCode(t.code);
                            switchTab('playground');
                          }}
                          className="text-xs font-medium text-[#1d4ed8] hover:underline shrink-0"
                        >
                          Use in playground
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === 'logs' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-white border border-[#e2e5eb] rounded-lg text-[#111318]"
                >
                  <option value="">All statuses</option>
                  <option value="Delivered">Delivered</option>
                  <option value="Queued">Queued</option>
                  <option value="Retrying">Retrying</option>
                  <option value="DeadLettered">DeadLettered</option>
                </select>
                <select
                  value={channelFilter}
                  onChange={(e) => setChannelFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-white border border-[#e2e5eb] rounded-lg text-[#111318]"
                >
                  <option value="">All channels</option>
                  <option value="Email">Email</option>
                  <option value="Webhook">Webhook</option>
                  <option value="InApp">InApp</option>
                </select>
                <input
                  placeholder="Search recipient or idempotency key..."
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void loadWorkspace(session)}
                  className="px-3 py-1.5 text-xs bg-white border border-[#e2e5eb] rounded-lg text-[#111318] placeholder:text-[#868c98] flex-1 max-w-xs"
                />
              </div>

              <div className="bg-white border border-[#e2e5eb] rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#f8f9fa] text-[#525866] border-b border-[#e2e5eb]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Recipient</th>
                      <th className="py-2.5 px-3 font-medium">Channel</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">Attempts</th>
                      <th className="py-2.5 px-3 font-medium">Error / Idempotency Key</th>
                      <th className="py-2.5 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e2e5eb]">
                    {notifications.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 px-4 text-center text-[#525866]">
                          No delivery records match the current filters.
                        </td>
                      </tr>
                    ) : (
                      notifications.map((n) => {
                        const isExpanded = expandedNotifId === n.id;
                        return (
                          <Fragment key={n.id}>
                            <tr className="hover:bg-[#f8f9fa] transition-colors">
                              <td className="py-3 px-4 font-medium text-[#111318]">
                                <button
                                  type="button"
                                  onClick={() => setExpandedNotifId(isExpanded ? null : n.id)}
                                  className="inline-flex items-center gap-1.5 text-left hover:text-[#1d4ed8]"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[#525866]" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#868c98]" />
                                  )}
                                  <span>{n.recipient}</span>
                                </button>
                              </td>
                              <td className="py-3 px-3 text-[#525866]">{n.channel}</td>
                              <td className="py-3 px-3">
                                <StatusIndicator status={n.status} />
                              </td>
                              <td className="py-3 px-3 font-mono tabular-nums text-[#111318]">{n.attemptCount}</td>
                              <td className="py-3 px-3 text-[#525866] max-w-xs truncate">
                                {n.lastError ? (
                                  <span className="text-rose-700 font-medium">{n.lastError}</span>
                                ) : (
                                  <span className="font-mono text-[11px]">{n.idempotencyKey}</span>
                                )}
                              </td>
                              <td className="py-3 px-4 text-right">
                                {n.status === 'DeadLettered' && (
                                  <button
                                    onClick={() => void handleReplay(n.id)}
                                    className="px-2.5 py-1 text-xs font-medium rounded-md bg-[#1d4ed8] hover:bg-[#1e40af] text-white"
                                  >
                                    Replay
                                  </button>
                                )}
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr className="bg-[#f8f9fa]">
                                <td colSpan={6} className="px-8 py-3">
                                  <div className="space-y-2">
                                    <div className="text-[11px] text-[#525866]">
                                      Idempotency Key:{' '}
                                      <span className="font-mono text-[#111318]">{n.idempotencyKey}</span>
                                    </div>
                                    {n.attempts.length === 0 ? (
                                      <div className="text-[11px] text-[#868c98]">
                                        No delivery attempts recorded yet.
                                      </div>
                                    ) : (
                                      <div className="bg-white border border-[#e2e5eb] rounded-lg divide-y divide-[#e2e5eb]">
                                        {n.attempts.map((a) => (
                                          <div
                                            key={a.id}
                                            className="px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2"
                                          >
                                            <span
                                              className={`font-mono font-medium ${
                                                a.succeeded ? 'text-emerald-700' : 'text-rose-700'
                                              }`}
                                            >
                                              Attempt #{a.attemptNumber} · {a.httpStatusCode ?? 'ERR'} ({a.durationMs} ms)
                                            </span>
                                            <span className="text-[#525866] font-mono truncate max-w-md">
                                              {a.errorMessage || a.providerResponse || 'OK'}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'keys' && (
            <div className="space-y-6 max-w-3xl">
              {settings && (
                <section className="bg-white border border-[#e2e5eb] rounded-xl p-5">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#111318]">
                      <ShieldCheck className="w-4 h-4 text-emerald-700" />
                      Webhook HMAC-SHA256 Signing Secret
                    </div>
                    <span className="text-[11px] font-mono text-[#868c98]">{settings.slug}</span>
                  </div>
                  <p className="text-xs text-[#525866] mb-3">
                    Outgoing webhooks carry <code className="text-[#111318]">X-PulseRelay-Timestamp</code> and{' '}
                    <code className="text-[#111318]">X-PulseRelay-Signature</code> computed with this secret.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap px-3 py-2 text-xs bg-[#f8f9fa] border border-[#e2e5eb] rounded-lg text-[#111318] font-mono">
                      {revealSecret ? settings.webhookSigningSecret : 'whsec_••••••••••••••••••••••••••••'}
                    </code>
                    <button
                      type="button"
                      onClick={() => setRevealSecret((v) => !v)}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-[#e2e5eb] rounded-lg text-[#111318] hover:bg-[#f8f9fa]"
                    >
                      {revealSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {revealSecret ? 'Hide' : 'Reveal'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void copyToClipboard(settings.webhookSigningSecret, 'Webhook signing secret', 'whsec')
                      }
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-[#e2e5eb] rounded-lg text-[#111318] hover:bg-[#f8f9fa]"
                    >
                      {copiedId === 'whsec' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                      Copy
                    </button>
                  </div>
                </section>
              )}

              <section className="bg-white border border-[#e2e5eb] rounded-xl p-5 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#111318]">Ingestion API Keys</h2>
                  <p className="text-xs text-[#525866] mt-0.5">
                    Scoped to notification ingestion and status reads. Blocked from tenant settings and key management.
                  </p>
                </div>

                <form onSubmit={handleCreateApiKey} className="flex flex-wrap sm:flex-nowrap gap-2.5">
                  <input
                    required
                    placeholder="Key name (e.g. Billing Microservice)"
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    className="flex-1 min-w-0 px-3 py-2 text-sm bg-white border border-[#e2e5eb] rounded-lg text-[#111318] placeholder:text-[#868c98]"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-medium bg-[#1d4ed8] hover:bg-[#1e40af] text-white rounded-lg shrink-0"
                  >
                    Generate Key
                  </button>
                </form>

                {createdKey && (
                  <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs space-y-2">
                    <div className="font-semibold text-emerald-900">
                      Copy your API key now (shown only once):
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap px-2.5 py-1.5 bg-white border border-emerald-200 rounded text-emerald-950 font-mono select-all">
                        {createdKey.rawKey}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(createdKey.rawKey, 'API key', 'apikey')}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-white border border-emerald-300 rounded text-emerald-900 hover:bg-emerald-100"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </button>
                    </div>
                  </div>
                )}

                <div className="border border-[#e2e5eb] rounded-lg divide-y divide-[#e2e5eb]">
                  {apiKeys.length === 0 ? (
                    <div className="p-4 text-xs text-[#525866]">No API keys generated yet.</div>
                  ) : (
                    apiKeys.map((k) => (
                      <div key={k.id} className="p-3.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-[#111318]">{k.name}</div>
                          <div className="text-[#525866] font-mono mt-0.5">{k.prefix}...</div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          {k.isRevoked ? (
                            <span className="text-rose-700 font-medium">Revoked</span>
                          ) : (
                            <button
                              onClick={() => void handleRevokeKey(k.id)}
                              className="inline-flex items-center gap-1 text-rose-700 hover:text-rose-900 font-medium"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Revoke
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
