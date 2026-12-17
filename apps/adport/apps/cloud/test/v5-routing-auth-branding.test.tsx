import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requireDashboardTenant: vi.fn(),
  headers: vi.fn(),
  redirect: vi.fn(),
  queryV5Ads: vi.fn(),
  listV5SavedReports: vi.fn(),
  fetchV5Coverage: vi.fn(),
  listStoredMcpConnections: vi.fn(),
  countPendingOperations: vi.fn(),
  getOrganizationEntitlement: vi.fn(),
  getOrganizationUsage: vi.fn(),
  analyticsPreference: vi.fn(),
}));

vi.mock('next/font/google', () => ({
  Inter: () => ({ variable: '--font-inter' }),
  JetBrains_Mono: () => ({ variable: '--font-jetbrains-mono' }),
}));
vi.mock('next/headers', () => ({ headers: mocks.headers }));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    mocks.redirect(url);
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));
vi.mock('@/lib/cloud/dashboard', () => ({
  requireDashboardTenant: mocks.requireDashboardTenant,
}));
vi.mock('@/lib/cloud/repository', () => ({
  countPendingOperations: mocks.countPendingOperations,
  listConnections: vi.fn().mockResolvedValue([]),
  listPendingOperations: vi.fn().mockResolvedValue([]),
  listOrganizationAdAccounts: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/lib/cloud/plans', () => ({
  getOrganizationEntitlement: mocks.getOrganizationEntitlement,
}));
vi.mock('@/lib/cloud/usage', () => ({
  getOrganizationUsage: mocks.getOrganizationUsage,
}));
vi.mock('@/lib/cloud/billing-options', () => ({
  upgradeBillingOptions: vi.fn().mockReturnValue([]),
}));
vi.mock('@/lib/cloud/product-analytics', () => ({
  analyticsPreference: mocks.analyticsPreference,
}));
vi.mock('@/lib/cloud/mcp-connection-store', () => ({
  listStoredMcpConnections: mocks.listStoredMcpConnections,
}));
vi.mock('@/lib/marcom-v5', async (original) => ({
  ...(await original<typeof import('@/lib/marcom-v5')>()),
  queryV5Ads: mocks.queryV5Ads,
  listV5SavedReports: mocks.listV5SavedReports,
  fetchV5Coverage: mocks.fetchV5Coverage,
}));
vi.mock('@/components/shell', () => ({
  Shell: ({ singleUserMode, children }: { singleUserMode?: boolean; children: React.ReactNode }) => (
    <div data-testid="shell" data-single-user={String(Boolean(singleUserMode))}>
      {children}
    </div>
  ),
}));
vi.mock('@/components/product-analytics', () => ({
  ProductAnalytics: () => <div data-testid="product-analytics">ProductAnalyticsMounted</div>,
}));
vi.mock('@/components/upgrade-context', () => ({
  UpgradeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/project-switcher', () => ({
  ProjectSwitcher: () => <div data-testid="project-switcher" />,
}));
vi.mock('@/components/plan-usage', () => ({
  SidebarPlanUsage: () => <div data-testid="plan-usage" />,
}));
vi.mock('@/components/dashboard-navigation', () => ({
  DashboardLink: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>{children}</a>
  ),
}));
vi.mock('@/components/ui', () => ({
  AuthFrame: ({ children }: { children: React.ReactNode }) => <div data-testid="auth-frame">{children}</div>,
  PageHeader: ({ title }: { title: string }) => <header><h1>{title}</h1></header>,
  Empty: ({ title }: { title: string }) => <div>{title}</div>,
  Provider: ({ name }: { name: string }) => <span>{name}</span>,
  StatusPill: ({ status }: { status: string }) => <span>{status}</span>,
}));
vi.mock('@/components/pending-button', () => ({
  PendingButton: ({ children }: { children: React.ReactNode }) => <button type="submit">{children}</button>,
}));
vi.mock('@/app/login/actions', () => ({
  signIn: vi.fn(),
  signInWithSocialProvider: vi.fn(),
  signUp: vi.fn(),
}));
vi.mock('@/app/dashboard/marcom/overview-client', () => ({
  OverviewClient: () => <div data-testid="v5-overview-client">V5Overview</div>,
}));
vi.mock('@/app/dashboard/marcom/explorer/ads-explorer-client', () => ({
  AdsExplorerClient: () => <div data-testid="v5-explorer-client">V5Explorer</div>,
}));
vi.mock('@/app/dashboard/marcom/reports/reports-builder-client', () => ({
  ReportsBuilderClient: () => <div data-testid="v5-reports-client">V5Reports</div>,
}));
vi.mock('@/app/dashboard/marcom/creatives/creatives-client', () => ({
  CreativesClient: () => <div data-testid="v5-creatives-client">V5Creatives</div>,
}));
vi.mock('@/app/dashboard/marcom/sync/data-sync-client', () => ({
  DataSyncClient: () => <div data-testid="v5-sync-client">V5Sync</div>,
}));
vi.mock('@/app/dashboard/preferences/profile-editor', () => ({
  ProfileEditor: () => <div data-testid="profile-editor" />,
}));
vi.mock('@/components/privacy-preferences-button', () => ({
  PrivacyPreferencesButton: () => <button type="button">Privacy</button>,
}));
vi.mock('@/components/info-tooltip', () => ({
  InfoTooltip: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
}));

import { metadata as rootMetadata } from '@/app/layout';
import DashboardLayout from '@/app/dashboard/layout';
import OverviewPage from '@/app/dashboard/page';
import MarcomAnalyticsPage, { metadata as marcomOverviewMetadata } from '@/app/dashboard/marcom/page';
import AdsExplorerPage, { metadata as explorerMetadata } from '@/app/dashboard/marcom/explorer/page';
import ExplorerLoading from '@/app/dashboard/marcom/explorer/loading';
import ReportsPage from '@/app/dashboard/marcom/reports/page';
import SavedReportsPage from '@/app/dashboard/marcom/reports/saved/page';
import CreativesPage, { metadata as creativesMetadata } from '@/app/dashboard/marcom/creatives/page';
import CreativesLoading from '@/app/dashboard/marcom/creatives/loading';
import DataSyncPage, { metadata as syncMetadata } from '@/app/dashboard/marcom/sync/page';
import SyncLoading from '@/app/dashboard/marcom/sync/loading';
import MarcomSettingsPage, { metadata as settingsMetadata } from '@/app/dashboard/marcom/settings/page';
import SettingsLoading from '@/app/dashboard/marcom/settings/loading';
import AccountSettingsPage from '@/app/dashboard/preferences/page';
import { AuthScreen } from '@/components/auth-screen';
import { isSingleUserMode } from '@/lib/marcom-analytics';

const originalEnv = { ...process.env };

const authedTenant = {
  userId: 'user-1',
  userName: 'Owner',
  userAvatarUrl: null,
  email: 'owner@marcom.internal',
  organizationId: 'org-1',
  organizationName: 'MarCom Workspace',
  role: 'owner' as const,
  onboardingCompletedAt: new Date('2026-01-01T00:00:00Z'),
  onboardingSkippedAt: null,
  organizationGroupId: 'grp-1',
  organizationGroupName: 'MarCom',
  organizationGroupLogoPath: null,
  organizationRole: 'owner' as const,
  projects: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env = { ...originalEnv };
  delete process.env.MARCOM_INTERNAL_SINGLE_USER;
  delete process.env.MARCOM_ANALYTICS_ORIGIN;
  delete process.env.MARCOM_REPORTING_TOKEN;
  delete process.env.MARCOM_REPORTING_TENANT_MAP;
  mocks.requireDashboardTenant.mockResolvedValue(authedTenant);
  mocks.headers.mockResolvedValue(new Headers({ host: 'localhost:3100' }));
  mocks.countPendingOperations.mockResolvedValue(0);
  mocks.getOrganizationEntitlement.mockResolvedValue({ plan: { id: 'free' } });
  mocks.getOrganizationUsage.mockResolvedValue({});
  mocks.listStoredMcpConnections.mockResolvedValue([]);
  mocks.analyticsPreference.mockResolvedValue(null);
  mocks.queryV5Ads.mockResolvedValue(null);
  mocks.listV5SavedReports.mockResolvedValue([]);
  mocks.fetchV5Coverage.mockResolvedValue(null);
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe('V5 routing, auth, metadata, loading, and branding parity', () => {
  it('computes shared singleUserMode consistently across env and origin combinations', () => {
    expect(isSingleUserMode(undefined, 'localhost:3100', '1')).toBe(true);
    expect(isSingleUserMode('http://127.0.0.1:4173', 'localhost:3100', undefined)).toBe(true);
    expect(isSingleUserMode('http://127.0.0.1:4173', 'localhost:3100', '0')).toBe(false);
    expect(isSingleUserMode(undefined, 'localhost:3100', undefined)).toBe(false);
  });

  it('redirects /dashboard to /dashboard/marcom and renders V5 overview when singleUserMode is inferred from analytics origin', async () => {
    process.env.MARCOM_ANALYTICS_ORIGIN = 'http://127.0.0.1:4173';

    await expect(OverviewPage()).rejects.toThrow('NEXT_REDIRECT:/dashboard/marcom');
    expect(mocks.redirect).toHaveBeenCalledWith('/dashboard/marcom');

    const marcomHtml = renderToStaticMarkup(await MarcomAnalyticsPage({ searchParams: Promise.resolve({}) }));
    expect(marcomHtml).toContain('V5Overview');
  });

  it('suppresses ProductAnalytics in DashboardLayout and AccountSettingsPage when singleUserMode is active', async () => {
    process.env.MARCOM_ANALYTICS_ORIGIN = 'http://127.0.0.1:4173';

    const layoutHtml = renderToStaticMarkup(await DashboardLayout({ children: <div>Body</div> }));
    expect(layoutHtml).toContain('data-single-user="true"');
    expect(layoutHtml).not.toContain('ProductAnalyticsMounted');

    const prefsHtml = renderToStaticMarkup(await AccountSettingsPage());
    expect(prefsHtml).not.toContain('Product analytics');
    expect(mocks.analyticsPreference).not.toHaveBeenCalled();

    process.env.MARCOM_INTERNAL_SINGLE_USER = '0';
    const multiTenantLayoutHtml = renderToStaticMarkup(await DashboardLayout({ children: <div>Body</div> }));
    expect(multiTenantLayoutHtml).toContain('data-single-user="false"');
    expect(multiTenantLayoutHtml).toContain('ProductAnalyticsMounted');
  });

  it('guards all V5 subroutes with requireDashboardTenant so unauthenticated requests redirect instead of crashing', async () => {
    mocks.requireDashboardTenant.mockImplementation(() => {
      throw new Error('NEXT_REDIRECT:/?return_to=%2Fdashboard%2Fmarcom');
    });

    await expect(AdsExplorerPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_REDIRECT:');
    await expect(CreativesPage()).rejects.toThrow('NEXT_REDIRECT:');
    await expect(DataSyncPage()).rejects.toThrow('NEXT_REDIRECT:');
    await expect(MarcomSettingsPage()).rejects.toThrow('NEXT_REDIRECT:');
    expect(mocks.requireDashboardTenant).toHaveBeenCalledTimes(4);
  });

  it('redirects both retired report pages to Marketing', () => {
    expect(ReportsPage).toThrow('NEXT_REDIRECT:/dashboard/marcom/reports/marketing');
    expect(SavedReportsPage).toThrow('NEXT_REDIRECT:/dashboard/marcom/reports/marketing');
  });

  it('exports MarCom OS metadata and explicit loading states for all V5 routes', () => {
    expect(rootMetadata.title).toEqual({ default: 'MarCom OS', template: '%s · MarCom OS' });
    expect(JSON.stringify(rootMetadata)).not.toContain('Adport');
    expect(marcomOverviewMetadata.title).toBe('Overview');
    expect(explorerMetadata.title).toBe('Quảng cáo');
    expect(creativesMetadata.title).toBe('Nội dung quảng cáo');
    expect(syncMetadata.title).toBe('Đồng bộ dữ liệu');
    expect(settingsMetadata.title).toBe('Cài đặt');

    expect(renderToStaticMarkup(<ExplorerLoading />)).toContain('Đang tải dữ liệu...');
    expect(renderToStaticMarkup(<CreativesLoading />)).toContain('Đang tải dữ liệu...');
    expect(renderToStaticMarkup(<SyncLoading />)).toContain('Đang tải dữ liệu...');
    expect(renderToStaticMarkup(<SettingsLoading />)).toContain('Đang tải dữ liệu...');
  });

  it('removes Adport branding and external adport.dev links from AuthScreen', () => {
    const signInHtml = renderToStaticMarkup(<AuthScreen mode="signin" />);
    const signUpHtml = renderToStaticMarkup(<AuthScreen mode="signup" />);

    expect(signInHtml).toContain('Sign in to MarCom OS.');
    expect(signUpHtml).toContain('Create your MarCom OS account.');
    expect(signInHtml).not.toMatch(/adport/i);
    expect(signUpHtml).not.toMatch(/adport/i);
  });
});
