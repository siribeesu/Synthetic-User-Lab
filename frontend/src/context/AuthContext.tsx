import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, getToken, setToken } from '../lib/api';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  jobTitle?: string | null;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  description?: string | null;
  targetAudience?: string | null;
  websiteUrl?: string | null;
  status: 'ACTIVE' | 'ARCHIVED';
  _count?: {
    syntheticUsers: number;
    experiments: number;
    interviewSessions: number;
    simulations: number;
  };
}

interface AuthContextValue {
  user: UserProfile | null;
  organization: Organization | null;
  role: string | null;
  loading: boolean;
  projects: ProjectSummary[];
  activeProjectId: string | null;
  setActiveProjectId: (id: string | null) => void;
  refreshProjects: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    email: string;
    password: string;
    fullName: string;
    organizationName?: string;
    jobTitle?: string;
  }) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectIdState] = useState<string | null>(
    () => localStorage.getItem('sui_active_project')
  );

  const setActiveProjectId = useCallback((id: string | null) => {
    setActiveProjectIdState(id);
    if (id) localStorage.setItem('sui_active_project', id);
    else localStorage.removeItem('sui_active_project');
  }, []);

  const refreshProjects = useCallback(async () => {
    if (!getToken()) return;
    const res = await apiRequest<{ projects: ProjectSummary[] }>('/projects');
    setProjects(res.projects);
    if (res.projects.length > 0) {
      setActiveProjectIdState((prev) => {
        const exists = res.projects.some((p) => p.id === prev);
        const next = exists ? prev : res.projects[0].id;
        if (next) localStorage.setItem('sui_active_project', next);
        return next;
      });
    }
  }, []);

  const loadSession = useCallback(async () => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    try {
      const me = await apiRequest<{
        user: UserProfile;
        currentOrganization: Organization | null;
        role: string;
      }>('/auth/me');
      setUser(me.user);
      setOrganization(me.currentOrganization);
      setRole(me.role);
      await refreshProjects();
    } catch {
      setToken(null);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [refreshProjects]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  const login = async (email: string, password: string) => {
    const res = await apiRequest<{
      token: string;
      user: UserProfile;
      organization: Organization;
      role: string;
    }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setToken(res.token);
    setUser(res.user);
    setOrganization(res.organization);
    setRole(res.role);
    await refreshProjects();
  };

  const register = async (payload: {
    email: string;
    password: string;
    fullName: string;
    organizationName?: string;
    jobTitle?: string;
  }) => {
    const res = await apiRequest<{
      token: string;
      user: UserProfile;
      organization: Organization;
      role: string;
    }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setToken(res.token);
    setUser(res.user);
    setOrganization(res.organization);
    setRole(res.role);
    await refreshProjects();
  };

  const logout = () => {
    setToken(null);
    setUser(null);
    setOrganization(null);
    setRole(null);
    setProjects([]);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        organization,
        role,
        loading,
        projects,
        activeProjectId,
        setActiveProjectId,
        refreshProjects,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
