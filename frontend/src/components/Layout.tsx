import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bot,
  Brain,
  FileText,
  FlaskConical,
  FolderKanban,
  GitCompare,
  Globe,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  MessageSquare,
  Settings,
  Users,
  UsersRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const NAV_ITEMS = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/projects', label: 'Research Projects', icon: FolderKanban },
  { to: '/synthetic-users', label: 'Synthetic User Lab', icon: Users },
  { to: '/persona-memory', label: 'Persona & Memory Studio', icon: Brain },
  { to: '/interviews', label: 'AI Interviews', icon: MessageSquare },
  { to: '/simulations', label: 'Product Interaction Testing', icon: Globe },
  { to: '/experiments', label: 'Experiment Center', icon: FlaskConical },
  { to: '/agents', label: 'AI Agent Control Center', icon: Bot },
  { to: '/analytics', label: 'Research Analytics', icon: BarChart3 },
  { to: '/insights', label: 'AI Insights', icon: Lightbulb },
  { to: '/validation', label: 'Synthetic-to-Real Validation', icon: GitCompare },
  { to: '/reports', label: 'Research Reports', icon: FileText },
  { to: '/team', label: 'Team Management', icon: UsersRound },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Layout() {
  const { user, organization, role, projects, activeProjectId, setActiveProjectId, logout } =
    useAuth();

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="sidebar-brand-title">Synthetic User Lab</div>
          <div className="sidebar-brand-sub">Intelligence Platform</div>
        </div>
        <nav className="sidebar-nav" aria-label="Main Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}
              >
                <Icon size={16} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <Activity size={16} color="#2563eb" />
            <span style={{ fontWeight: 600, fontSize: 13 }}>Active Project:</span>
            <select
              className="select"
              style={{ width: 260, padding: '5px 8px', fontSize: 13 }}
              value={activeProjectId || ''}
              onChange={(e) => setActiveProjectId(e.target.value || null)}
              aria-label="Select active research project"
            >
              {projects.length === 0 && <option value="">No projects yet</option>}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="topbar-right">
            {organization && (
              <span className="badge badge-blue">
                {organization.name} ({role})
              </span>
            )}
            <span style={{ fontSize: 13, color: '#475569' }}>{user?.fullName}</span>
            <button
              className="btn btn-secondary btn-sm"
              onClick={logout}
              title="Sign out"
            >
              <LogOut size={14} />
              Sign out
            </button>
          </div>
        </header>

        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
