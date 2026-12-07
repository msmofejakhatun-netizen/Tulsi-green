'use client';

import React, { useState } from 'react';
import {
  LogOut,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Database,
} from 'lucide-react';
import PWAInstallButton from '@/components/PWAInstallButton';
import type { UserProfile } from '@/types/database';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badgeCount?: number;
}

interface DashboardShellProps {
  profile: UserProfile;
  navItems: NavItem[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  onSignOut: () => void;
  onOpenSetupGuide?: () => void;
  children: React.ReactNode;
}

export default function DashboardShell({
  profile,
  navItems,
  activeTab,
  onTabChange,
  onSignOut,
  onOpenSetupGuide,
  children,
}: DashboardShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const activeNav = navItems.find((n) => n.id === activeTab) || navItems[0];

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col bg-white border-r border-slate-200 transition-all duration-200 shrink-0 ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center min-w-0">
            {collapsed ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src="/tulsi-leaf-mark.png"
                alt="Tulsi Greens"
                className="w-8 h-8 object-contain shrink-0"
              />
            ) : (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src="/assets/aistudio/1000392896-removebg-preview_e41dcb37.png"
                alt="Tulsi Greens"
                className="h-8 w-auto max-w-[160px] object-contain"
              />
            )}
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors shrink-0"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Dashboard Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeTab;
            const hasBadge = typeof item.badgeCount === 'number' && item.badgeCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                title={collapsed ? item.label : undefined}
                className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-emerald-50 text-[#0F5132]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                } ${collapsed ? 'justify-center px-2' : ''}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && (
                  <>
                    <span className="truncate flex-1 text-left">{item.label}</span>
                    {hasBadge && (
                      <span className="px-1.5 py-0.5 min-w-[20px] text-center rounded-md bg-amber-100 text-amber-900 font-mono text-[11px] font-bold tabular-nums">
                        {item.badgeCount}
                      </span>
                    )}
                  </>
                )}
                {collapsed && hasBadge && (
                  <span className="w-2 h-2 rounded-full bg-amber-500 absolute top-2 right-2" />
                )}
              </button>
            );
          })}
        </nav>

        {onOpenSetupGuide && (
          <div className="p-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onOpenSetupGuide}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors whitespace-nowrap ${
                collapsed ? 'justify-center px-2' : ''
              }`}
              title="SQL Schema & Setup"
            >
              <Database className="w-4 h-4 shrink-0" />
              {!collapsed && <span>SQL &amp; Storage Setup</span>}
            </button>
          </div>
        )}
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-16 px-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/assets/aistudio/1000392896-removebg-preview_e41dcb37.png"
                  alt="Tulsi Greens"
                  className="h-8 w-auto max-w-[160px] object-contain"
                />
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close navigation drawer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = item.id === activeTab;
                const hasBadge = typeof item.badgeCount === 'number' && item.badgeCount > 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onTabChange(item.id);
                      setMobileOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-emerald-50 text-[#0F5132]'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="flex-1 text-left">{item.label}</span>
                    {hasBadge && (
                      <span className="px-1.5 py-0.5 min-w-[20px] text-center rounded-md bg-amber-100 text-amber-900 font-mono text-[11px] font-bold tabular-nums">
                        {item.badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            {onOpenSetupGuide && (
              <div className="p-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onOpenSetupGuide();
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100"
                >
                  <Database className="w-4 h-4 shrink-0" />
                  <span>SQL &amp; Storage Setup</span>
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/aistudio/1000392896-removebg-preview_e41dcb37.png"
              alt="Tulsi Greens"
              className="lg:hidden h-7 w-auto object-contain shrink-0"
            />
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 capitalize hidden sm:inline">
                {profile.role} Console
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 truncate">
                {activeNav?.label || 'Dashboard'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden sm:flex items-center gap-2.5 pr-3 border-r border-slate-200">
              <div className="w-8 h-8 rounded-full bg-slate-900 text-white text-xs font-semibold flex items-center justify-center">
                {profile.full_name.slice(0, 2).toUpperCase()}
              </div>
              <div className="text-right leading-tight">
                <p className="text-xs font-semibold text-slate-900 whitespace-nowrap">
                  {profile.full_name}
                </p>
                <p className="text-[11px] text-slate-500 capitalize whitespace-nowrap">
                  {profile.role}
                  {profile.branches?.name ? ` · ${profile.branches.name}` : ''}
                </p>
              </div>
            </div>
            <PWAInstallButton variant="compact" />
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1400px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
