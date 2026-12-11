import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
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

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    Delivered: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    Queued: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    Pending: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
    Retrying: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    DeadLettered: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded border ${styles[status] ?? styles.Pending}`}>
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
      showInfo('Template created.');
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
      await loadWorkspace(session);
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to revoke API key.');
    }
  };

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showInfo(`${label} copied to clipboard.`);
    } catch {
      showError(`Could not copy ${label.toLowerCase()}.`);
    }
  };

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-6">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-xl p-7 shadow-xl">
          <div className="flex items-center gap-2.5 mb-6">
            <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-400">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-white">PulseRelay</h1>
              <p className="text-xs text-slate-400">Multi-tenant notification orchestrator</p>
            </div>
          </div>

          <div className="flex gap-2 mb-5 bg-slate-950 p-1 rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setAuthMode('login')}
              className={`flex-1 py-1.5 text-sm rounded-md font-medium ${authMode === 'login' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => setAuthMode('register')}
              className={`flex-1 py-1.5 text-sm rounded-md font-medium ${authMode === 'register' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`}
            >
              Create tenant
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-3.5">
            {authMode === 'register' && (
              <>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Workspace / Tenant Name</label>
                  <input
                    required
                    value={tenantName}
                    onChange={(e) => setTenantName(e.target.value)}
                    placeholder="Acme Corp"
                    className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Your Name</label>
                  <input
                    required
                    value={userName}
                    onChange={(e) => setUserName(e.target.value)}
                    placeholder="Vitor Nunes"
                    className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
                  />
                </div>
              </>
            )}
            <div>
              <label className="block text-xs text-slate-400 mb-1">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="demo@pulserelay.dev"
                className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Password</label>
              <input
                type="password"
                required
                minLength={authMode === 'register' ? 8 : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={authMode === 'register' ? 'Minimum 8 characters' : '••••••••'}
                className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
              />
            </div>

            {authError && <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded p-2">{authError}</p>}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-2 text-sm font-medium rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50"
            >
              {authLoading ? 'Working...' : authMode === 'login' ? 'Sign in' : 'Create workspace'}
            </button>

            {authMode === 'login' && (
              <p className="text-center text-xs text-slate-400 pt-1">
                New here? Switch to <button type="button" onClick={() => setAuthMode('register')} className="text-indigo-400 hover:underline">Create tenant</button> to spin up a workspace.
              </p>
            )}
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-950 text-slate-200">
      <aside className="w-60 shrink-0 sticky top-0 h-screen bg-slate-900 border-r border-slate-800 flex flex-col p-4">
        <div className="flex items-center gap-2.5 px-2 pb-5 border-b border-slate-800">
          <div className="p-1.5 rounded-lg bg-indigo-500/20 text-indigo-400">
            <Activity className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-white text-sm truncate">PulseRelay</div>
            <div className="text-xs text-slate-400 truncate">{session.tenantName}</div>
          </div>
        </div>

        <nav className="mt-4 space-y-1 flex-1">
          {[
            { id: 'overview' as Tab, label: 'Overview', icon: Activity },
            { id: 'playground' as Tab, label: 'Send Playground', icon: Send },
            { id: 'templates' as Tab, label: 'Templates', icon: FileCode2 },
            { id: 'logs' as Tab, label: 'Delivery Logs & DLQ', icon: Clock },
            { id: 'keys' as Tab, label: 'API Keys & Security', icon: KeyRound },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setTab(item.id);
                  setBanner(null);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium ${
                  tab === item.id ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="pt-4 border-t border-slate-800 text-xs text-slate-400 space-y-2">
          <div className="px-2">
            <div className="text-slate-200 font-medium truncate">{session.userName}</div>
            <div className="truncate">{session.email}</div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-xl font-semibold text-white capitalize">{tab === 'keys' ? 'API Keys & Security' : tab}</h2>
            <p className="text-xs text-slate-400">Tenant ID: {session.tenantId}</p>
          </div>
          <button
            onClick={() => void loadWorkspace(session)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 border border-slate-700 rounded-lg hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {banner && (
          <div
            className={`mb-5 px-4 py-2.5 text-xs rounded-lg flex justify-between items-center border ${
              banner.tone === 'error'
                ? 'bg-rose-500/15 border-rose-500/30 text-rose-200'
                : 'bg-indigo-500/15 border-indigo-500/30 text-indigo-200'
            }`}
          >
            <span>{banner.text}</span>
            <button onClick={() => setBanner(null)} className="opacity-80 hover:opacity-100 ml-4 shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {tab === 'overview' && metrics && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                <div className="text-xs text-slate-400">Total Notifications</div>
                <div className="text-2xl font-bold text-white mt-1">{metrics.totalNotifications}</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Delivery Rate</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                </div>
                <div className="text-2xl font-bold text-emerald-400 mt-1">{metrics.deliveryRatePercent}%</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                <div className="text-xs text-slate-400">Avg Latency</div>
                <div className="text-2xl font-bold text-sky-400 mt-1">{metrics.averageDurationMs} ms</div>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Dead-Lettered (DLQ)</span>
                  <AlertTriangle className="w-4 h-4 text-rose-400" />
                </div>
                <div className="text-2xl font-bold text-rose-400 mt-1">{metrics.deadLetteredCount}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-medium text-white mb-3">Volume by Channel</h3>
                <div className="space-y-2.5">
                  {Object.entries(metrics.byChannel).map(([channel, count]) => {
                    const pct = metrics.totalNotifications ? Math.round((count / metrics.totalNotifications) * 100) : 0;
                    return (
                      <div key={channel}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-slate-300">{channel}</span>
                          <span className="text-slate-400">{count} ({pct}%)</span>
                        </div>
                        <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                          <div className="h-full bg-indigo-500" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                <h3 className="text-sm font-medium text-white mb-3">Recent Deliveries</h3>
                <div className="space-y-2">
                  {notifications.slice(0, 5).map((n) => (
                    <div key={n.id} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-800/70 last:border-0">
                      <div className="min-w-0 pr-3">
                        <div className="text-slate-200 truncate">{n.recipient}</div>
                        <div className="text-slate-500 truncate">{n.channel} · {n.idempotencyKey}</div>
                      </div>
                      <StatusBadge status={n.status} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'playground' && (
          <form onSubmit={handleSendPlayground} className="max-w-2xl bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Template (optional)</label>
                <select
                  value={pgTemplateCode}
                  onChange={(e) => setPgTemplateCode(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
                >
                  <option value="">Custom inline message</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.code}>{t.name} ({t.channel})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Channel</label>
                <select
                  disabled={Boolean(pgTemplateCode)}
                  value={pgChannel}
                  onChange={(e) => setPgChannel(e.target.value as 'Email' | 'Webhook' | 'InApp')}
                  className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white disabled:opacity-50"
                >
                  <option value="Email">Email</option>
                  <option value="Webhook">Webhook</option>
                  <option value="InApp">InApp</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Recipient (email, URL, or user ID)</label>
                <input
                  required
                  value={pgRecipient}
                  onChange={(e) => setPgRecipient(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
                />
                <p className="text-[11px] text-slate-500 mt-1">Tip: use https://simulate.pulserelay.local/hooks/fail to test retries/DLQ</p>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Idempotency-Key (optional)</label>
                <input
                  value={pgIdempotency}
                  onChange={(e) => setPgIdempotency(e.target.value)}
                  placeholder="order-4092-shipped"
                  className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
                />
              </div>
            </div>

            {!pgTemplateCode && (
              <>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Subject</label>
                  <input
                    value={pgSubject}
                    onChange={(e) => setPgSubject(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Body</label>
                  <textarea
                    rows={3}
                    value={pgBody}
                    onChange={(e) => setPgBody(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs text-slate-400 mb-1">Template Variables (JSON)</label>
              <textarea
                rows={2}
                value={pgVariables}
                onChange={(e) => setPgVariables(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-slate-950 border border-slate-800 rounded-lg text-white"
              />
            </div>

            <button type="submit" className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg">
              <Send className="w-4 h-4" />
              Dispatch Notification
            </button>
          </form>
        )}

        {tab === 'templates' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleCreateTemplate} className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3.5">
              <h3 className="text-sm font-semibold text-white">New Template</h3>
              <div className="grid grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Code (e.g. invoice-paid)"
                  value={tplCode}
                  onChange={(e) => setTplCode(e.target.value)}
                  className="px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
                />
                <select
                  value={tplChannel}
                  onChange={(e) => setTplChannel(e.target.value as 'Email' | 'Webhook' | 'InApp')}
                  className="px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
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
                className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
              />
              <input
                placeholder="Subject (supports {{variables}})"
                value={tplSubject}
                onChange={(e) => setTplSubject(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
              />
              <textarea
                required
                rows={4}
                placeholder="Body with {{customerName}} and {{orderId}}"
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-950 border border-slate-800 rounded-lg text-white"
              />
              {tplPreview && (
                <pre className="p-3 text-xs bg-slate-950 border border-slate-800 rounded-lg text-emerald-300 whitespace-pre-wrap">{tplPreview}</pre>
              )}
              <div className="flex gap-2">
                <button type="button" onClick={handlePreviewTemplate} className="px-3 py-2 text-xs font-medium border border-slate-700 rounded-lg hover:bg-slate-800">
                  Preview variables
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg">
                  Save Template
                </button>
              </div>
            </form>

            <div className="space-y-3">
              {templates.map((t) => (
                <div key={t.id} className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-medium text-white text-sm">{t.name}</span>
                      <span className="ml-2 text-xs font-mono text-indigo-400">{t.code}</span>
                    </div>
                    <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300">{t.channel}</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">{t.subject}</p>
                  <p className="text-xs text-slate-500 mt-1 font-mono truncate">{t.body}</p>
                  {t.variables.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {t.variables.map((v) => (
                        <span key={v} className="text-[11px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 font-mono">
                          {`{{${v}}}`}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'logs' && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg"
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
                className="px-3 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg"
              >
                <option value="">All channels</option>
                <option value="Email">Email</option>
                <option value="Webhook">Webhook</option>
                <option value="InApp">InApp</option>
              </select>
              <input
                placeholder="Search recipient or key..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void loadWorkspace(session)}
                className="px-3 py-1.5 text-xs bg-slate-900 border border-slate-800 rounded-lg flex-1 max-w-xs"
              />
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/60 text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="p-3">Recipient</th>
                    <th className="p-3">Channel</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Attempts</th>
                    <th className="p-3">Error / Key</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {notifications.map((n) => {
                    const isExpanded = expandedNotifId === n.id;
                    return (
                      <tr key={n.id} className="hover:bg-slate-800/30 align-top">
                        <td className="p-3 font-medium text-slate-200">
                          <button
                            type="button"
                            onClick={() => setExpandedNotifId(isExpanded ? null : n.id)}
                            className="inline-flex items-center gap-1.5 text-left hover:text-indigo-300"
                          >
                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
                            <span>{n.recipient}</span>
                          </button>
                          {isExpanded && (
                            <div className="mt-2 ml-5 p-2.5 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5 font-normal">
                              <div className="text-[11px] text-slate-400">
                                <span className="text-slate-500">Idempotency:</span> <span className="font-mono text-slate-300">{n.idempotencyKey}</span>
                              </div>
                              {n.attempts.length === 0 ? (
                                <div className="text-[11px] text-slate-500">No delivery attempts recorded yet.</div>
                              ) : (
                                n.attempts.map((a) => (
                                  <div key={a.id} className="text-[11px] flex items-center justify-between gap-2 border-t border-slate-800/70 pt-1">
                                    <span className={a.succeeded ? 'text-emerald-400' : 'text-rose-400'}>
                                      Attempt #{a.attemptNumber} · {a.httpStatusCode ?? 'ERR'} ({a.durationMs} ms)
                                    </span>
                                    <span className="text-slate-400 truncate max-w-xs">
                                      {a.errorMessage || a.providerResponse || 'OK'}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-slate-400">{n.channel}</td>
                        <td className="p-3"><StatusBadge status={n.status} /></td>
                        <td className="p-3 text-slate-300">{n.attemptCount}</td>
                        <td className="p-3 text-slate-400 max-w-xs truncate">
                          {n.lastError ? <span className="text-rose-400">{n.lastError}</span> : n.idempotencyKey}
                        </td>
                        <td className="p-3 text-right">
                          {n.status === 'DeadLettered' && (
                            <button
                              onClick={() => void handleReplay(n.id)}
                              className="px-2.5 py-1 text-xs font-medium rounded bg-indigo-600 hover:bg-indigo-500 text-white"
                            >
                              Replay
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'keys' && (
          <div className="space-y-6 max-w-3xl">
            {settings && (
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-white mb-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Webhook HMAC-SHA256 Signing Secret
                </div>
                <p className="text-xs text-slate-400 mb-2">
                  Every outgoing webhook includes <code className="text-indigo-300">X-PulseRelay-Timestamp</code> and <code className="text-indigo-300">X-PulseRelay-Signature</code>.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap px-3 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-emerald-300 font-mono">
                    {revealSecret ? settings.webhookSigningSecret : 'whsec_••••••••••••••••••••••••••••'}
                  </code>
                  <button
                    type="button"
                    onClick={() => setRevealSecret((v) => !v)}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-300 hover:text-white"
                  >
                    {revealSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    {revealSecret ? 'Hide' : 'Reveal'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyToClipboard(settings.webhookSigningSecret, 'Webhook signing secret')}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 text-xs bg-slate-950 border border-slate-800 rounded-lg text-slate-300 hover:text-white"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleCreateApiKey} className="flex gap-3">
              <input
                required
                placeholder="Key name (e.g. Billing Microservice)"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                className="flex-1 px-3 py-2 text-sm bg-slate-900 border border-slate-800 rounded-lg text-white"
              />
              <button type="submit" className="px-4 py-2 text-sm font-medium bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg">
                Generate Key
              </button>
            </form>

            {createdKey && (
              <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl text-xs">
                <div className="font-semibold text-emerald-300 mb-1">Copy your API key now (shown only once):</div>
                <code className="block p-2 bg-slate-950 rounded text-emerald-200 font-mono select-all">{createdKey.rawKey}</code>
              </div>
            )}

            <div className="bg-slate-900 border border-slate-800 rounded-xl divide-y divide-slate-800">
              {apiKeys.map((k) => (
                <div key={k.id} className="p-4 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-medium text-white">{k.name}</div>
                    <div className="text-slate-400 font-mono mt-0.5">{k.prefix}...</div>
                  </div>
                  <div className="flex items-center gap-3">
                    {k.isRevoked ? (
                      <span className="text-rose-400">Revoked</span>
                    ) : (
                      <button
                        onClick={() => void handleRevokeKey(k.id)}
                        className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
