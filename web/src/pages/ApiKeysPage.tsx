import { useState, type FormEvent } from 'react';
import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import type { ApiKeyDto, CreateApiKeyResponse, TenantSettingsDto } from '../lib/api';
import { timeAgo } from '../lib/format';
import { Button, Empty, Input, Section } from '../components/ui';

export function ApiKeysPage({
  settings,
  apiKeys,
  createdKey,
  copiedId,
  onCopy,
  onCreate,
  onRevoke,
}: {
  settings: TenantSettingsDto | null;
  apiKeys: ApiKeyDto[];
  createdKey: CreateApiKeyResponse | null;
  copiedId: string | null;
  onCopy: (text: string, label: string, id: string) => void;
  onCreate: (name: string) => Promise<void>;
  onRevoke: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [reveal, setReveal] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await onCreate(name.trim());
    setName('');
  };

  return (
    <div className="max-w-3xl space-y-12">
      <Section title="Keys">
        <p className="text-sm text-muted mb-4">
          A key can send notifications and read their status. It can't manage keys or change workspace
          settings. Send it in the <code className="font-mono text-ink">X-Api-Key</code> header.
        </p>

        <form onSubmit={submit} className="flex flex-wrap sm:flex-nowrap gap-2 mb-5">
          <Input
            aria-label="Key name"
            required
            placeholder="What will use it? e.g. billing-service"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" variant="primary">
            Create key
          </Button>
        </form>

        {createdKey && (
          <div className="mb-5 border-l-2 border-signal bg-signal-soft px-4 py-3 text-sm">
            <p className="text-ink">
              Copy <strong className="font-semibold">{createdKey.name}</strong> now. We only store a hash, so it
              won't be shown again.
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap px-2.5 py-1.5 bg-surface border border-line rounded-sm font-mono text-xs select-all">
                {createdKey.rawKey}
              </code>
              <Button size="sm" onClick={() => onCopy(createdKey.rawKey, 'API key', 'apikey')}>
                {copiedId === 'apikey' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                Copy
              </Button>
            </div>
          </div>
        )}

        {apiKeys.length === 0 ? (
          <Empty>No keys yet.</Empty>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {apiKeys.map((k) => (
              <li key={k.id} className="flex items-center gap-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className={k.isRevoked ? 'text-subtle line-through' : 'text-ink'}>{k.name}</div>
                  <div className="font-mono text-xs text-muted">{k.prefix}...</div>
                </div>
                <div className="text-xs text-subtle text-right">
                  {k.lastUsedAtUtc ? `used ${timeAgo(k.lastUsedAtUtc)}` : 'never used'}
                </div>
                {k.isRevoked ? (
                  <span className="w-16 text-right text-xs text-subtle">revoked</span>
                ) : (
                  <Button size="sm" variant="danger" className="w-16" onClick={() => onRevoke(k.id)}>
                    Revoke
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {settings && (
        <Section title="Webhook signing secret" aside={<span className="font-mono text-xs text-subtle">{settings.slug}</span>}>
          <p className="text-sm text-muted mb-4">
            Every outgoing webhook carries <code className="font-mono text-ink">X-PulseRelay-Timestamp</code> and{' '}
            <code className="font-mono text-ink">X-PulseRelay-Signature</code>, an HMAC-SHA256 of the timestamp and
            body using this secret. Check it on your side before trusting the payload.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap px-3 py-2 text-xs bg-surface border border-line rounded-md font-mono">
              {reveal ? settings.webhookSigningSecret : 'whsec_' + '•'.repeat(28)}
            </code>
            <Button onClick={() => setReveal((v) => !v)}>
              {reveal ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {reveal ? 'Hide' : 'Reveal'}
            </Button>
            <Button onClick={() => onCopy(settings.webhookSigningSecret, 'Signing secret', 'whsec')}>
              {copiedId === 'whsec' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copy
            </Button>
          </div>
        </Section>
      )}
    </div>
  );
}
