import { Button, Chevron } from '@/components/controls';
import { DashboardContent, DashboardLink, DashboardNavigation } from '@/components/dashboard-navigation';
import { signOut } from '@/app/dashboard/actions';
import { BrandLockup, MarcomBrandLockup } from '@/components/logos';
import { ContextNav, Nav, SidebarFrame, UtilityNav } from '@/components/nav';
import { SupportWidget } from '@/components/support-widget';
import { ProfileAvatar } from '@/components/profile-identity';
import { GlobalCopilotBar, GlobalCopilotPanel } from '@/components/v7/global-copilot';
import { GlobalAnalysisProvider } from '@/lib/cloud/analysis-context';
import { LocaleProvider } from '@/lib/i18n/vi';
import { PiChartBar } from 'react-icons/pi';

export interface ShellTenant {
  organizationName: string;
  userName: string;
  avatarUrl: string | null;
  role: string;
  organizationRole: string;
  lastSyncLabel?: string | null;
  projectSwitcher?: React.ReactNode;
  planUsage?: React.ReactNode;
}

export function Shell({ tenant, pendingApprovals = 0, analyticsUrl, singleUserMode = false, children }: {
  tenant: ShellTenant; pendingApprovals?: number; analyticsUrl?: string | null; singleUserMode?: boolean; children: React.ReactNode;
}) {
  const canManageOrganization = ['owner', 'admin'].includes(tenant.organizationRole);
  const displayUserName = singleUserMode && /forklab|adport/i.test(tenant.userName)
    ? 'Chủ sở hữu nội bộ'
    : tenant.userName;
  return (
    <LocaleProvider><GlobalAnalysisProvider><DashboardNavigation><div className="app-shell">
      <a className="skip-link" href="#content">{singleUserMode ? 'Bỏ qua tới nội dung chính' : 'Skip to content'}</a>
      <SidebarFrame
        singleUserMode={singleUserMode}
        brand={
          <DashboardLink className="brand-lockup" href={singleUserMode ? '/dashboard/marcom' : '/dashboard'} aria-label={singleUserMode ? 'Tổng quan MarCom OS' : 'Adport overview'}>
            {singleUserMode ? <MarcomBrandLockup /> : <BrandLockup />}
          </DashboardLink>
        }
        workspace={
          singleUserMode
            ? (
              <span className="marcom-sync-pill" title="Lần đồng bộ quảng cáo xác thực gần nhất">
                <span className="marcom-sync-dot" aria-hidden="true" />
                {tenant.lastSyncLabel ? `Đồng bộ ${tenant.lastSyncLabel}` : 'Sẵn sàng đồng bộ'}
              </span>
            )
            : (tenant.projectSwitcher ?? tenant.organizationName)
        }
      >
        <Nav pendingApprovals={pendingApprovals} singleUserMode={singleUserMode} />
        {!singleUserMode && analyticsUrl && <nav className="nav" aria-label="MarCom OS">
          <DashboardLink href="/dashboard/marcom">
            <PiChartBar aria-hidden="true" />MarCom Analytics
          </DashboardLink>
          <DashboardLink href="/dashboard/marcom/campaigns">
            <PiChartBar aria-hidden="true" />Campaigns
          </DashboardLink>
          <DashboardLink href="/dashboard/marcom/social">
            <PiChartBar aria-hidden="true" />Social Analytics
          </DashboardLink>
          <DashboardLink href="/dashboard/marcom/commerce">
            <PiChartBar aria-hidden="true" />Commerce
          </DashboardLink>
          <DashboardLink href="/dashboard/marcom/attribution">
            <PiChartBar aria-hidden="true" />Attribution
          </DashboardLink>
        </nav>}
        <div className="sidebar-lower">
          {singleUserMode ? null : tenant.planUsage}
          <UtilityNav canManageOrganization={canManageOrganization} singleUserMode={singleUserMode} />
        </div>
        <div className="sidebar-foot">
          <DashboardLink className="user sidebar-account" href="/dashboard/preferences" aria-label={singleUserMode ? 'Cài đặt tài khoản' : 'Account settings'}>
            <ProfileAvatar name={displayUserName} avatarUrl={tenant.avatarUrl} />
            <span className="user-text">
              <span className="user-name">{displayUserName}</span>
              <span className="user-sub">{singleUserMode ? 'Tài khoản quản trị' : 'Account settings'}</span>
            </span>
            <Chevron direction="right" />
          </DashboardLink>
          <form action={signOut}>
            <Button className="link-button" type="submit">{singleUserMode ? 'Đăng xuất' : 'Sign out'}</Button>
          </form>
        </div>
      </SidebarFrame>
      <main className="main">
        {singleUserMode ? <GlobalCopilotBar /> : null}
        <ContextNav canManage={['owner', 'admin'].includes(tenant.role)} singleUserMode={singleUserMode} />
        <DashboardContent>{children}</DashboardContent>
      </main>
      {singleUserMode ? <GlobalCopilotPanel /> : <SupportWidget />}
    </div></DashboardNavigation></GlobalAnalysisProvider></LocaleProvider>
  );
}
