import { useState, type FormEvent } from 'react';
import type { TemplateDto } from '../lib/api';
import { Button, Empty, Field, Input, Section, Select, Textarea } from '../components/ui';
import type { Channel } from './SendPage';

export interface TemplateDraft {
  code: string;
  name: string;
  channel: Channel;
  subject: string;
  body: string;
}

export function TemplatesPage({
  templates,
  onCreate,
  onPreview,
  onUse,
}: {
  templates: TemplateDto[];
  onCreate: (draft: TemplateDraft) => Promise<boolean>;
  onPreview: (subject: string, body: string) => Promise<string | null>;
  onUse: (code: string) => void;
}) {
  const empty: TemplateDraft = { code: '', name: '', channel: 'Email', subject: '', body: '' };
  const [draft, setDraft] = useState<TemplateDraft>(empty);
  const [preview, setPreview] = useState('');
  const set = <K extends keyof TemplateDraft>(key: K, value: TemplateDraft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (await onCreate(draft)) {
      setDraft(empty);
      setPreview('');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-10 items-start">
      <Section title={`Saved (${templates.length})`}>
        {templates.length === 0 ? (
          <Empty>No templates yet. Create one and send it by its code from the API.</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {templates.map((t) => (
              <li key={t.id} className="py-4 first:pt-0">
                <div className="flex items-baseline justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-mono text-sm text-ink">{t.code}</span>
                    <span className="ml-2 text-xs text-subtle">
                      {t.name} · {t.channel}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUse(t.code)}
                    className="text-xs text-muted hover:text-ink shrink-0"
                  >
                    Send with this →
                  </button>
                </div>
                {t.subject && <p className="mt-1.5 text-sm text-ink-soft">{t.subject}</p>}
                <p className="mt-1 font-mono text-xs text-muted line-clamp-2 break-all">{t.body}</p>
                {t.variables.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {t.variables.map((v) => (
                      <span key={v} className="font-mono text-[11px] px-1.5 py-0.5 rounded-sm bg-rail text-ink-soft">
                        {v}
                      </span>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="New template">
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-3">
            <Field label="Code" htmlFor="tpl-code">
              <Input
                id="tpl-code"
                required
                placeholder="invoice-paid"
                value={draft.code}
                onChange={(e) => set('code', e.target.value)}
                className="font-mono"
              />
            </Field>
            <Field label="Channel" htmlFor="tpl-channel">
              <Select id="tpl-channel" value={draft.channel} onChange={(e) => set('channel', e.target.value as Channel)}>
                <option value="Email">Email</option>
                <option value="Webhook">Webhook</option>
                <option value="InApp">In-app</option>
              </Select>
            </Field>
          </div>
          <Field label="Name" htmlFor="tpl-name">
            <Input id="tpl-name" required placeholder="Invoice paid" value={draft.name} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field label="Subject" htmlFor="tpl-subject">
            <Input
              id="tpl-subject"
              placeholder="Invoice {{invoiceCode}} was paid"
              value={draft.subject}
              onChange={(e) => set('subject', e.target.value)}
            />
          </Field>
          <Field label="Body" htmlFor="tpl-body" hint="Variables go in double braces, like {{customerName}}.">
            <Textarea
              id="tpl-body"
              required
              rows={4}
              value={draft.body}
              onChange={(e) => set('body', e.target.value)}
            />
          </Field>
          {preview && (
            <pre className="p-3 text-xs bg-rail rounded-md text-ink whitespace-pre-wrap font-mono">{preview}</pre>
          )}
          <div className="flex gap-2">
            <Button type="submit" variant="primary">
              Save
            </Button>
            <Button
              onClick={async () => {
                const rendered = await onPreview(draft.subject, draft.body);
                if (rendered !== null) setPreview(rendered);
              }}
            >
              Preview with sample values
            </Button>
          </div>
        </form>
      </Section>
    </div>
  );
}
