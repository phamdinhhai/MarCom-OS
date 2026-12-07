'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input } from '@/components/controls';
import { Dialog } from '@/components/dialog';
import { Select } from '@/components/select';
import { providerLabel } from '@/lib/cloud/providers';

interface Props {
  organizationId: string;
  provider: 'meta' | 'tiktok';
  connected: boolean;
  oauthAvailable: boolean;
  oauthHref?: string;
  returnTo?: string;
  buttonLabel?: string;
  className?: string;
  onBeforeOpen?: () => void;
}

export function DirectAdsConnectButton({
  organizationId,
  provider,
  connected,
  oauthAvailable,
  oauthHref,
  returnTo,
  buttonLabel,
  className = 'button',
  onBeforeOpen,
}: Props) {
  const [open, setOpen] = useState(false);
  const label = buttonLabel ?? (connected ? 'Reconnect' : 'Connect');
  return (
    <>
      <Button
        className={className}
        type="button"
        onClick={() => {
          onBeforeOpen?.();
          setOpen(true);
        }}
        aria-label={`${label} ${providerLabel(provider)}`}
      >
        {label}
      </Button>
      {open ? (
        <DirectAdsDialog
          organizationId={organizationId}
          provider={provider}
          oauthAvailable={oauthAvailable}
          oauthHref={oauthHref}
          returnTo={returnTo}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function DirectAdsDialog({
  organizationId,
  provider,
  oauthAvailable,
  oauthHref,
  returnTo,
  onClose,
}: {
  organizationId: string;
  provider: 'meta' | 'tiktok';
  oauthAvailable: boolean;
  oauthHref?: string;
  returnTo?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [method, setMethod] = useState<'token' | 'oauth'>(oauthAvailable ? 'oauth' : 'token');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [sandbox, setSandbox] = useState(false);
  const isMeta = provider === 'meta';
  const platform = providerLabel(provider);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const accessToken = String(fields.get('access_token') ?? '').trim();
    const appId = String(fields.get('app_id') ?? '').trim();
    const secret = String(fields.get(isMeta ? 'app_secret' : 'secret') ?? '').trim();

    if (!accessToken) {
      setError(`Enter a valid ${platform} Access Token.`);
      return;
    }

    const payload: Record<string, unknown> = {
      organization_id: organizationId,
      access_token: accessToken,
      ...(returnTo ? { return_to: returnTo } : {}),
    };
    if (isMeta) {
      if (appId) payload.app_id = appId;
      if (secret) payload.app_secret = secret;
    } else {
      if (appId) payload.app_id = appId;
      if (secret) payload.secret = secret;
      if (sandbox) payload.sandbox = true;
    }

    setBusy(true);
    setError(undefined);
    try {
      const response = await fetch(`/api/connections/${provider}/direct`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await response.json().catch(() => ({})) as { redirect?: string; error?: string };
      if (!response.ok || !result.redirect) {
        setError(result.error ?? `${platform} verification failed. Check your credentials and retry.`);
        return;
      }
      form.reset();
      router.push(result.redirect);
    } catch {
      setError(`Could not reach ${platform} connection endpoint. Please retry.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Connect ${platform}`} onClose={() => { if (!busy) onClose(); }}>
      <div className="stack">
        {oauthAvailable && oauthHref ? (
          <label className="field">
            <span className="field-label">Connection method</span>
            <Select
              aria-label="Connection method"
              value={method}
              disabled={busy}
              onValueChange={value => setMethod(value === 'oauth' ? 'oauth' : 'token')}
              options={[
                { value: 'oauth', label: `Sign in with ${platform} (OAuth)` },
                { value: 'token', label: 'Connect with Access Token (System User / API)' },
              ]}
            />
          </label>
        ) : null}

        {method === 'oauth' && oauthAvailable && oauthHref ? (
          <div className="stack">
            <p>Sign in with your authorized {platform} business account and choose which ad accounts to connect.</p>
            <a className="button" href={oauthHref}>Continue to {platform}</a>
          </div>
        ) : (
          <>
            {isMeta ? (
              <p>
                Paste a Meta Marketing API or System User Access Token (from <strong>Meta Business Settings → Users → System Users → Generate Token</strong> with <code>ads_read</code> permission). Adport verifies the token server-side and lets you select your ad accounts and Pages.
              </p>
            ) : (
              <p>
                Paste your TikTok for Business Marketing API credentials (<strong>Access Token</strong>, <strong>App ID</strong>, and <strong>App Secret</strong> from the TikTok for Business Developer Portal). Adport verifies the credentials server-side and lets you select your advertiser accounts.
              </p>
            )}
            <form className="stack" onSubmit={submit}>
              <label className="field">
                <span className="field-label">{isMeta ? 'Meta Access Token' : 'TikTok Access Token'}</span>
                <Input
                  name="access_token"
                  type="password"
                  required
                  maxLength={4096}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={busy}
                  placeholder={isMeta ? 'EAA...' : 'Access token'}
                />
              </label>

              {isMeta ? (
                <details>
                  <summary className="field-hint" style={{ cursor: 'pointer' }}>
                    Optional: Meta App ID &amp; App Secret (only if your Meta App enforces <code>appsecret_proof</code>)
                  </summary>
                  <div className="stack" style={{ marginTop: '0.6rem' }}>
                    <label className="field">
                      <span className="field-label">Meta App ID (optional)</span>
                      <Input name="app_id" type="text" maxLength={256} autoComplete="off" spellCheck={false} disabled={busy} />
                    </label>
                    <label className="field">
                      <span className="field-label">Meta App Secret (optional)</span>
                      <Input name="app_secret" type="password" maxLength={256} autoComplete="off" spellCheck={false} disabled={busy} />
                    </label>
                  </div>
                </details>
              ) : (
                <>
                  <label className="field">
                    <span className="field-label">TikTok App ID</span>
                    <Input
                      name="app_id"
                      type="text"
                      required={!oauthAvailable}
                      maxLength={256}
                      autoComplete="off"
                      spellCheck={false}
                      disabled={busy}
                      placeholder="e.g. 7000000000123"
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">TikTok App Secret</span>
                    <Input
                      name="secret"
                      type="password"
                      required={!oauthAvailable}
                      maxLength={256}
                      autoComplete="off"
                      spellCheck={false}
                      disabled={busy}
                    />
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <input
                      type="checkbox"
                      checked={sandbox}
                      disabled={busy}
                      onChange={event => setSandbox(event.target.checked)}
                    />
                    <span className="field-hint">Use TikTok Sandbox API</span>
                  </label>
                </>
              )}

              <p className="field-hint">
                Your credentials are encrypted server-side (AES-GCM) and never exposed back to the browser.
              </p>
              {error ? <p className="error-callout" role="alert">{error}</p> : null}
              <Button className="button" type="submit" pending={busy} pendingLabel="Verifying…">
                Verify &amp; choose ad accounts
              </Button>
            </form>
          </>
        )}
      </div>
    </Dialog>
  );
}
