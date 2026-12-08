import { Button, Chevron } from '@/components/controls';
import { DashboardContent, DashboardLink, DashboardNavigation } from '@/components/dashboard-navigation';
import { signOut } from '@/app/dashboard/actions';
import { BrandLockup, MarcomBrandLockup } from '@/components/logos';
import { ContextNav, Nav, SidebarFrame, UtilityNav } from '@/components/nav';
import { SupportWidget } from '@/components/support-widget';
import { ProfileAvatar } from '@/components/profile-identity';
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
  return (
    <DashboardNavigation><div className="app-shell">
      <a className="skip-link" href="#content">Skip to content</a>
      <SidebarFrame
        singleUserMode={singleUserMode}
        brand={
          <DashboardLink className="brand-lockup" href={singleUserMode ? '/dashboard/marcom' : '/dashboard'} aria-label={singleUserMode ? 'MarCom OS overview' : 'Adport overview'}>
            {singleUserMode ? <MarcomBrandLockup /> : <BrandLockup />}
          </DashboardLink>
        }
        workspace={
          singleUserMode
            ? (
              <span className="marcom-sync-pill" title="Latest verified advertising sync">
                <span className="marcom-sync-dot" aria-hidden="true" />
                {tenant.lastSyncLabel ? `Last sync ${tenant.lastSyncLabel}` : 'Ready to sync'}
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
          <DashboardLink className="user sidebar-account" href="/dashboard/preferences" aria-label="Account settings">
            <ProfileAvatar name={tenant.userName} avatarUrl={tenant.avatarUrl} />
            <span className="user-text">
              <span className="user-name">{tenant.userName}</span>
              <span className="user-sub">Account settings</span>
            </span>
            <Chevron direction="right" />
          </DashboardLink>
          <form action={signOut}>
            <Button className="link-button" type="submit">Sign out</Button>
          </form>
        </div>
      </SidebarFrame>
      <div className="main"><ContextNav canManage={['owner', 'admin'].includes(tenant.role)} singleUserMode={singleUserMode} /><DashboardContent>{children}</DashboardContent></div>
      {singleUserMode ? null : <SupportWidget />}
    </div></DashboardNavigation>
  );
}
