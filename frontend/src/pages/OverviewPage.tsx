import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

export function OverviewPage() {
  const { activeProjectId, projects } = useAuth();
  const [analytics, setAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeProject = projects.find((p) => p.id === activeProjectId);

  useEffect(() => {
    if (!activeProjectId) return;
    setLoading(true);
    setError(null);
    apiRequest<{ analytics: any }>(`/projects/${activeProjectId}/analytics`)
      .then((res) => setAnalytics(res.analytics))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [activeProjectId]);

  if (!activeProjectId) {
    return (
      <div className="empty-state">
        <h3>Welcome to the Synthetic User Intelligence Platform</h3>
        <p>Create your first research project to begin generating synthetic users and running experiments.</p>
        <Link to="/projects" className="btn btn-primary" style={{ marginTop: 10 }}>
          Create Research Project
        </Link>
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">{activeProject?.name || 'Research Overview'}</h1>
          <p className="page-subtitle">
            {activeProject?.description || 'Central command for synthetic user research and behavioural simulation.'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link to="/synthetic-users" className="btn btn-secondary">
            Generate Synthetic Users
          </Link>
          <Link to="/experiments" className="btn btn-primary">
            Run Experiment
          </Link>
        </div>
      </div>

      <div className="alert alert-info">
        <strong>Research Integrity Notice:</strong> Synthetic users are AI-simulated personas. They accelerate hypothesis testing and usability discovery, and do not replace real human research participants.
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <div className="card">Loading project telemetry...</div>
      ) : (
        <>
          <div className="grid-4" style={{ marginBottom: 20 }}>
            <div className="card">
              <div className="stat-label">Synthetic Users</div>
              <div className="stat-value">{analytics?.totals?.syntheticUsers ?? 0}</div>
            </div>
            <div className="card">
              <div className="stat-label">Completed Experiments</div>
              <div className="stat-value">
                {analytics?.totals?.completedExperiments ?? 0} / {analytics?.totals?.totalExperiments ?? 0}
              </div>
            </div>
            <div className="card">
              <div className="stat-label">Task Completion Rate</div>
              <div className="stat-value">
                {((analytics?.taskCompletionRate ?? 0) * 100).toFixed(1)}%
              </div>
            </div>
            <div className="card">
              <div className="stat-label">Browser Simulations</div>
              <div className="stat-value">{analytics?.totals?.simulations ?? 0}</div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <h3 className="card-title">Workflow Checklist</h3>
              <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9, color: '#334155' }}>
                <li>
                  <Link to="/projects">1. Configure products, objectives & documents</Link>
                </li>
                <li>
                  <Link to="/synthetic-users">2. Generate diverse synthetic user cohorts</Link>
                </li>
                <li>
                  <Link to="/interviews">3. Conduct adaptive AI qualitative interviews</Link>
                </li>
                <li>
                  <Link to="/simulations">4. Run Playwright website interaction tests</Link>
                </li>
                <li>
                  <Link to="/experiments">5. Execute pricing & A/B experiments</Link>
                </li>
                <li>
                  <Link to="/validation">6. Validate against real human survey data</Link>
                </li>
              </ul>
            </div>

            <div className="card">
              <h3 className="card-title">Top Observed Pain Points</h3>
              {analytics?.commonPainPoints?.length ? (
                <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
                  {analytics.commonPainPoints.slice(0, 5).map((p: any) => (
                    <li key={p.name}>
                      <strong>{p.name}</strong> ({p.count} mentions)
                    </li>
                  ))}
                </ul>
              ) : (
                <p style={{ color: '#64748b', margin: 0 }}>
                  No pain points recorded yet. Generate personas or run interviews to populate signals.
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
