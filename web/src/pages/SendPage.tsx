import { useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import type { TemplateDto } from '../lib/api';
import { Button, Field, Input, Select, Textarea } from '../components/ui';

export type Channel = 'Email' | 'Webhook' | 'InApp';

export interface SendRequest {
  templateCode?: string;
  channel?: Channel;
  recipient: string;
  subject?: string;
  body?: string;
  variables: Record<string, string>;
  idempotencyKey?: string;
}

const FAIL_URL = 'https://simulate.pulserelay.local/hooks/fail';

export function SendPage({
  templates,
  presetTemplateCode,
  onSend,
}: {
  templates: TemplateDto[];
  presetTemplateCode: string;
  onSend: (req: SendRequest) => Promise<void>;
}) {
  const [templateCode, setTemplateCode] = useState(presetTemplateCode);
  const [channel, setChannel] = useState<Channel>('Email');
  const [recipient, setRecipient] = useState('customer@example.com');
  const [subject, setSubject] = useState('Your order is confirmed');
  const [body, setBody] = useState('Hi {{customerName}}, order #{{orderId}} is confirmed.');
  const [variables, setVariables] = useState('{"customerName": "Ana", "orderId": "4092"}');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [jsonError, setJsonError] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    let parsed: Record<string, string> = {};
    try {
      parsed = variables.trim() ? (JSON.parse(variables) as Record<string, string>) : {};
      setJsonError('');
    } catch {
      setJsonError('Variables must be valid JSON.');
      return;
    }
    setSending(true);
    try {
      await onSend({
        templateCode: templateCode || undefined,
        channel: templateCode ? undefined : channel,
        recipient,
        subject: templateCode ? undefined : subject,
        body: templateCode ? undefined : body,
        variables: parsed,
        idempotencyKey: idempotencyKey || undefined,
      });
    } finally {
      setSending(false);
    }
  };

  const useFailingWebhook = () => {
    setTemplateCode('');
    setChannel('Webhook');
    setRecipient(FAIL_URL);
  };

  return (
    <form onSubmit={submit} className="max-w-2xl space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label="Template" htmlFor="tpl">
          <Select id="tpl" value={templateCode} onChange={(e) => setTemplateCode(e.target.value)}>
            <option value="">None, write the message below</option>
            {templates.map((t) => (
              <option key={t.id} value={t.code}>
                {t.code} ({t.channel})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Channel" htmlFor="channel">
          <Select
            id="channel"
            disabled={Boolean(templateCode)}
            value={channel}
            onChange={(e) => setChannel(e.target.value as Channel)}
          >
            <option value="Email">Email</option>
            <option value="Webhook">Webhook</option>
            <option value="InApp">In-app</option>
          </Select>
        </Field>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field
          label="Recipient"
          htmlFor="recipient"
          hint={
            <>
              Email, webhook URL or user ID.{' '}
              <button type="button" onClick={useFailingWebhook} className="underline underline-offset-2 hover:text-ink">
                Use a webhook that always fails
              </button>
            </>
          }
        >
          <Input id="recipient" required value={recipient} onChange={(e) => setRecipient(e.target.value)} />
        </Field>
        <Field
          label="Idempotency key"
          htmlFor="idem"
          hint="Send twice with the same key and you get the first notification back."
        >
          <Input
            id="idem"
            value={idempotencyKey}
            onChange={(e) => setIdempotencyKey(e.target.value)}
            placeholder="order-4092-shipped"
            className="font-mono"
          />
        </Field>
      </div>

      {!templateCode && (
        <>
          <Field label="Subject" htmlFor="subject">
            <Input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </Field>
          <Field label="Body" htmlFor="body">
            <Textarea id="body" rows={3} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
        </>
      )}

      <Field label="Variables (JSON)" htmlFor="vars" hint={jsonError && <span className="text-rose-700">{jsonError}</span>}>
        <Textarea
          id="vars"
          rows={2}
          value={variables}
          onChange={(e) => setVariables(e.target.value)}
          className="font-mono text-xs"
        />
      </Field>

      <Button type="submit" variant="primary" disabled={sending}>
        <Send className="w-4 h-4" />
        {sending ? 'Sending...' : 'Send'}
      </Button>
    </form>
  );
}
