'use client';

import { PiArrowsClockwise, PiBriefcase, PiCheckCircle, PiClockCounterClockwise, PiCreditCard, PiFileText, PiGear, PiImages, PiLifebuoy, PiLightbulb, PiLinkSimple, PiRobot, PiShieldCheck, PiSquaresFour, PiTable, PiUsers } from 'react-icons/pi';
import { Button } from '@/components/controls';

import { DashboardLink, useDashboardPath } from '@/components/dashboard-navigation';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

type NavItem = { label: string; href: string; icon: React.ReactNode; exact?: boolean; badge?: number; paths?: string[] };

const icon = {
  overview: <PiSquaresFour aria-hidden="true" />,
  explorer: <PiTable aria-hidden="true" />,
  connections: <PiLinkSimple aria-hidden="true" />,
  accounts: <PiBriefcase aria-hidden="true" />,
  reports: <PiFileText aria-hidden="true" />,
  sync: <PiArrowsClockwise aria-hidden="true" />,
  findings: <PiLightbulb aria-hidden="true" />,
  approvals: <PiCheckCircle aria-hidden="true" />,
  audit: <PiClockCounterClockwise aria-hidden="true" />,
  policies: <PiShieldCheck aria-hidden="true" />,
  team: <PiUsers aria-hidden="true" />,
  agents: <PiRobot aria-hidden="true" />,
  billing: <PiCreditCard aria-hidden="true" />,
  library: <PiImages aria-hidden="true" />,
  settings: <PiGear aria-hidden="true" />,
  support: <PiLifebuoy aria-hidden="true" />,
};

const PRIMARY_ITEMS: NavItem[] = [
  { label: 'Overview', href: '/dashboard', icon: icon.overview, exact: true },
  { label: 'AI assistants', href: '/dashboard/agents', icon: icon.agents },
  { label: 'Accounts', href: '/dashboard/accounts', icon: icon.accounts, paths: ['/dashboard/accounts', '/dashboard/connections', '/dashboard/analytics'] },
  { label: 'Creative library', href: '/dashboard/assets', icon: icon.library },
  { label: 'Approvals', href: '/dashboard/approvals', icon: icon.approvals, paths: ['/dashboard/approvals', '/dashboard/audit'] },
];

const SINGLE_USER_PRIMARY_ITEMS: NavItem[] = [
  { label: 'Overview', href: '/dashboard/marcom', icon: icon.overview, exact: true },
  { label: 'Ads Explorer', href: '/dashboard/marcom/explorer', icon: icon.explorer, paths: ['/dashboard/marcom/explorer'] },
  { label: 'Marketing & Sale BI', href: '/dashboard/marcom/bi', icon: icon.accounts, paths: ['/dashboard/marcom/bi'] },
  { label: 'Creatives', href: '/dashboard/marcom/creatives', icon: icon.library, paths: ['/dashboard/marcom/creatives'] },
  { label: 'Reports', href: '/dashboard/marcom/reports', icon: icon.reports, paths: ['/dashboard/marcom/reports'] },
  { label: 'Optimization & AI', href: '/dashboard/marcom/optimization', icon: icon.findings, paths: ['/dashboard/marcom/optimization'] },
  { label: 'Data Sources', href: '/dashboard/marcom/sources', icon: icon.policies, paths: ['/dashboard/marcom/sources'] },
  { label: 'Connections', href: '/dashboard/connections', icon: icon.connections, paths: ['/dashboard/connections'] },
  { label: 'Data Sync', href: '/dashboard/marcom/sync', icon: icon.sync, paths: ['/dashboard/marcom/sync'] },
  { label: 'Settings', href: '/dashboard/marcom/settings', icon: icon.settings, paths: ['/dashboard/marcom/settings', '/dashboard/preferences'] },
];

const SETTINGS_ITEMS: NavItem[] = [
  { label: 'Projects', href: '/dashboard/projects', icon: icon.accounts },
  { label: 'Organization', href: '/dashboard/organization', icon: icon.team },
  { label: 'Project team', href: '/dashboard/team', icon: icon.team },
  { label: 'Policies', href: '/dashboard/policies', icon: icon.policies },
  { label: 'Plan & usage', href: '/dashboard/billing', icon: icon.billing },
  { label: 'Developer', href: '/dashboard/developer', icon: icon.agents },
  { label: 'Account', href: '/dashboard/preferences', icon: icon.team },
];

const isActive = (item: NavItem, pathname: string) => item.exact ? pathname === item.href : (item.paths ?? [item.href]).some(path => pathname === path || pathname.startsWith(`${path}/`));

function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = useDashboardPath(usePathname());
  return items.map((item) => {
    const active = isActive(item, pathname);
    return (
      <DashboardLink key={item.href} href={item.href} aria-current={active ? 'page' : undefined}>
        {item.icon}{item.label}
        {item.badge ? <span className="nav-badge"><span aria-hidden="true">{item.badge}</span><span className="sr-only">, {item.badge} waiting</span></span> : null}
      </DashboardLink>
    );
  });
}

export function Nav({ pendingApprovals = 0, singleUserMode = false }: { pendingApprovals?: number; singleUserMode?: boolean }) {
  const source = singleUserMode ? SINGLE_USER_PRIMARY_ITEMS : PRIMARY_ITEMS;
  const items = source.map((item) => item.href === '/dashboard/approvals' ? { ...item, badge: pendingApprovals } : item);
  return <nav className="nav" aria-label={singleUserMode ? 'MarCom OS navigation' : 'Cloud navigation'}><NavLinks items={items} /></nav>;
}

export function UtilityNav({ canManageOrganization, singleUserMode = false }: { canManageOrganization: boolean; singleUserMode?: boolean }) {
  if (singleUserMode) return null;
  const settingsItems = SETTINGS_ITEMS;
  return (
    <nav className="nav utility-nav" aria-label="Workspace and help">
      <NavLinks items={[{ label: 'Settings', href: canManageOrganization ? '/dashboard/organization' : '/dashboard/preferences',
        icon: icon.settings, paths: settingsItems.map(item => item.href) }]} />
    </nav>
  );
}

export function ContextNav({ canManage = false, singleUserMode = false }: { canManage?: boolean; singleUserMode?: boolean }) {
  const pathname = useDashboardPath(usePathname());
  const navigation = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navigation.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active) return;
    const reveal = () => {
      const parent = nav.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      if (item.left < parent.left) nav.scrollLeft += item.left - parent.left;
      else if (item.right > parent.right) nav.scrollLeft += item.right - parent.right;
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(nav);
    reveal();
    return () => observer.disconnect();
  }, [pathname]);
  if (singleUserMode) return null;
  const settingsSet = SETTINGS_ITEMS;
  const tabs = settingsSet.some(item => isActive(item, pathname))
    ? settingsSet.filter(item => canManage || item.href !== '/dashboard/developer')
    : ['/dashboard/accounts', '/dashboard/connections', '/dashboard/analytics'].includes(pathname)
      ? [{ label: 'Ad platforms & sync', href: '/dashboard/connections' }, { label: 'Ad accounts', href: '/dashboard/accounts' }, { label: 'Analytics & tracking', href: '/dashboard/analytics' }]
      : ['/dashboard/approvals', '/dashboard/audit'].includes(pathname)
        ? [{ label: 'Pending changes', href: '/dashboard/approvals' }, { label: 'History', href: '/dashboard/audit' }]
        : ['/dashboard/reports', '/dashboard/findings'].includes(pathname)
          ? [{ label: 'Overview', href: '/dashboard' }, { label: 'Campaign Explorer', href: '/dashboard/marcom/campaigns' }, { label: 'Report', href: '/dashboard/reports' }, { label: 'Findings', href: '/dashboard/findings' }] : [];
  if (!tabs.length) return null;
  return <header className="workspace-bar">
    <nav ref={navigation} className="section-tabs" aria-label="Section navigation">{tabs.map(item => <DashboardLink href={item.href} key={item.href} aria-current={pathname === item.href ? 'page' : undefined}>{item.label}</DashboardLink>)}</nav>
  </header>;
}

// On narrow screens the navigation collapses behind a menu button so each page starts with its content.
export function SidebarFrame({ brand, workspace, children, singleUserMode = false }: { brand: React.ReactNode; workspace: React.ReactNode; children: React.ReactNode; singleUserMode?: boolean }) {
  const sidebar = useRef<HTMLElement>(null);
  const pathname = useDashboardPath(usePathname());
  const [open, setOpen] = useState(false);
  const navigationItems = singleUserMode
    ? SINGLE_USER_PRIMARY_ITEMS
    : [...PRIMARY_ITEMS, ...SETTINGS_ITEMS];
  const current = navigationItems.find((item) => isActive(item, pathname))?.label ?? 'Menu';

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    const element = sidebar.current;
    const shell = element?.closest<HTMLElement>('.app-shell');
    if (!element || !shell || open) return;
    const measure = () => shell.style.setProperty('--mobile-nav-offset', element.getBoundingClientRect().height + 'px');
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <aside ref={sidebar} className="sidebar" data-open={open}>
      <div className="sidebar-head">
        {brand}
        <div className="workspace">{typeof workspace === 'string' ? <span className="workspace-name">{workspace}</span> : workspace}</div>
        <Button className="menu-toggle" type="button" aria-expanded={open} aria-controls="sidebar-menu" onClick={() => setOpen((value) => !value)}>
          <span className="menu-current">{current}</span>
          <span className="menu-icon" aria-hidden="true" />
          <span className="sr-only">{open ? 'Close navigation' : 'Open navigation'}</span>
        </Button>
      </div>
      <div className="sidebar-menu" id="sidebar-menu">{children}</div>
    </aside>
  );
}
