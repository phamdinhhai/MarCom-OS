'use client';

import { Button } from '@/components/controls';
import { DashboardLink } from '@/components/dashboard-navigation';

export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>We could not load this view</h1>
          <p className="subhead">No platform changes were applied. Retry, or review your ad platform connections and data sync status.</p>
        </div>
      </div>
      <div className="error-callout" role="alert">{error.message}</div>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <Button className="button" onClick={reset}>Try again</Button>
        <DashboardLink className="button secondary" href="/dashboard/connections">Open Connections</DashboardLink>
      </div>
    </main>
  );
}
