import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Archive,
  Award,
  BarChart3,
  Bell,
  Calendar,
  ChevronDown,
  ClipboardCheck,
  FileBadge,
  FileCheck2,
  FileInput,
  FileOutput,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { logoutUser } from '../services/auth.service';
import { ROLE_LABELS } from '../components/ui/StatusBadge';
import { BrandHeader } from '../components/branding/BrandHeader';
import { PWAInstallButton } from '../components/pwa/PWAInstallButton';
import type { UserRole } from '../types/saraban';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles?: UserRole[];
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'ภาพรวม',
    items: [{ to: '/dashboard', label: 'แดชบอร์ด', icon: LayoutDashboard }],
  },
  {
    title: 'งานสารบรรณ',
    items: [
      { to: '/inbound', label: 'หนังสือรับ', icon: FileInput },
      { to: '/outbound', label: 'หนังสือส่ง', icon: FileOutput },
      { to: '/orders', label: 'คำสั่งสถานศึกษา', icon: FileCheck2 },
      { to: '/certificates', label: 'หนังสือรับรอง', icon: FileBadge },
      { to: '/diplomas', label: 'วุฒิบัตรและเกียรติบัตร', icon: Award },
    ],
  },
  {
    title: 'การบริหารงาน',
    items: [
      { to: '/tasks', label: 'ติดตามงาน ผอ.', icon: ClipboardCheck },
      { to: '/archive', label: 'คลังเอกสาร', icon: Archive },
      { to: '/staff', label: 'ทำเนียบบุคลากร', icon: Users },
      { to: '/reports', label: 'รายงานและสถิติ', icon: BarChart3 },
    ],
  },
  {
    title: 'การจัดการ',
    items: [
      { to: '/notifications', label: 'ศูนย์แจ้งเตือน', icon: Bell },
      {
        to: '/admin',
        label: 'ตั้งค่าระบบ',
        icon: Settings,
        roles: ['SYSTEM_ADMIN'],
      },
    ],
  },
];

const ROUTE_TITLES: Record<string, string> = {
  '/dashboard': 'ภาพรวมระบบงานสารบรรณ',
  '/inbound': 'ทะเบียนหนังสือรับ',
  '/outbound': 'ทะเบียนหนังสือส่งและขอเลขหนังสือ',
  '/orders': 'ทะเบียนคำสั่งสถานศึกษา',
  '/certificates': 'ทะเบียนหนังสือรับรอง',
  '/diplomas': 'ทะเบียนวุฒิบัตรและเกียรติบัตร',
  '/tasks': 'ระบบติดตามงานตามข้อสั่งการ ผอ.',
  '/archive': 'คลังเอกสารดิจิทัล',
  '/staff': 'ทำเนียบครูและบุคลากร',
  '/reports': 'รายงานและพิมพ์ทะเบียนคุม',
  '/notifications': 'ศูนย์แจ้งเตือนและการตั้งค่าแจ้งเตือน',
  '/admin': 'บริหารจัดการระบบ',
};

export function AppLayout({ children }: { children: React.ReactNode }) {
  const {
    userProfile,
    selectedFiscalYear,
    setSelectedFiscalYear,
    fiscalYears,
    unreadCount,
    hasAnyRole,
  } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const currentTitle = ROUTE_TITLES[location.pathname] || 'ระบบงานสารบรรณดิจิทัล';

  const handleLogout = async () => {
    setUserMenuOpen(false);
    await logoutUser();
    navigate('/login');
  };

  const renderNavLinks = (onItemClick?: () => void) => (
    <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
      {NAV_GROUPS.map((group) => {
        const visibleItems = group.items.filter(
          (item) => !item.roles || hasAnyRole(item.roles)
        );
        if (visibleItems.length === 0) return null;

        return (
          <div key={group.title}>
            <div className="px-3 mb-2 text-xs font-semibold text-slate-400">
              {group.title}
            </div>
            <div className="space-y-1">
              {visibleItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={onItemClick}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-[#1E3A8A] text-white'
                          : 'text-slate-200 hover:bg-white/10 hover:text-white'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                    {item.to === '/notifications' && unreadCount > 0 && (
                      <span className="ml-auto px-1.5 py-0.5 text-xs font-semibold bg-[#D97706] text-white rounded tabular-nums">
                        {unreadCount}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-[100dvh] bg-[#F1F5F9] flex">
      {/* Desktop Sidebar */}
      <aside
        className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 text-[#F1F5F9] no-print pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
        style={{
          background: 'linear-gradient(180deg, #101B38 0%, #1E3562 65%, #244C80 100%)',
        }}
      >
        <div className="px-4 py-4 border-b border-[#DFB55C]/20">
          <BrandHeader size="md" />
        </div>
        {renderNavLinks()}
        <PWAInstallButton variant="sidebar" />
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-[#101B38]/65 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            className="relative w-72 max-w-[85vw] text-[#F1F5F9] flex flex-col z-10 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
            style={{
              background: 'linear-gradient(180deg, #101B38 0%, #1E3562 65%, #244C80 100%)',
            }}
          >
            <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-[#DFB55C]/20">
              <BrandHeader size="sm" />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 shrink-0"
                aria-label="ปิดเมนู"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavLinks(() => setMobileOpen(false))}
            <PWAInstallButton variant="sidebar" />
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Navigation Header */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 flex items-center justify-between gap-4 no-print">
          {/* Left: Hamburger + Page Title */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="เปิดเมนูนำทาง"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-lg font-semibold text-[#101B38] truncate">
              {currentTitle}
            </h1>
          </div>

          {/* Right: Fiscal Year + Notifications + User Menu */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50">
              <Calendar className="w-4 h-4 text-[#1E3A8A] shrink-0" />
              <label htmlFor="fiscal-year-select" className="text-xs text-slate-500 whitespace-nowrap">
                ปีงบประมาณ
              </label>
              <select
                id="fiscal-year-select"
                value={selectedFiscalYear}
                onChange={(e) => setSelectedFiscalYear(Number(e.target.value))}
                className="text-xs font-semibold text-slate-900 bg-transparent focus:outline-none tabular-nums"
              >
                {fiscalYears.length > 0 ? (
                  fiscalYears.map((fy) => (
                    <option key={fy.id} value={fy.yearBE}>
                      พ.ศ. {fy.yearBE}
                    </option>
                  ))
                ) : (
                  <option value={selectedFiscalYear}>พ.ศ. {selectedFiscalYear}</option>
                )}
              </select>
            </div>

            <button
              type="button"
              onClick={() => navigate('/notifications')}
              className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
              aria-label="การแจ้งเตือน"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center text-[11px] font-bold bg-[#DC2626] text-white rounded-full tabular-nums">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setUserMenuOpen((v) => !v)}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
              >
                <div className="w-7 h-7 rounded-full bg-[#1E3A8A] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                  {userProfile?.firstName?.slice(0, 1) || 'ผ'}
                </div>
                <div className="hidden md:block text-left max-w-[150px]">
                  <div className="text-xs font-semibold text-slate-900 truncate">
                    {userProfile?.displayName}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {userProfile?.roles?.[0] ? ROLE_LABELS[userProfile.roles[0]] : 'บุคลากร'}
                  </div>
                </div>
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              {userMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 bg-white border border-slate-200 rounded-xl shadow-lg p-3 z-40">
                  <div className="pb-2.5 mb-2.5 border-b border-slate-100">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {userProfile?.displayName}
                    </p>
                    <p className="text-xs text-slate-500 truncate">{userProfile?.position}</p>
                    <p className="text-xs text-slate-400 truncate mt-0.5">{userProfile?.email}</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {userProfile?.roles.map((r) => (
                        <span
                          key={r}
                          className="text-[11px] px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded border border-slate-200"
                        >
                          {ROLE_LABELS[r]}
                        </span>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      navigate('/staff');
                    }}
                    className="w-full text-left px-2.5 py-2 text-sm text-slate-700 hover:bg-slate-50 rounded-lg"
                  >
                    ข้อมูลส่วนตัว / ทำเนียบบุคลากร
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full text-left px-2.5 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg flex items-center gap-2 mt-1"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>ออกจากระบบ</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
