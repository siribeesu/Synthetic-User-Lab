import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

export function SimulationsPage() {
  const { activeProjectId } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [simulations, setSimulations] = useState<any[]>([]);
  const [activeSim, setActiveSim] = useState<any>(null);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [targetUrl, setTargetUrl] = useState('https://example.com');
  const [objective, setObjective] = useState('Evaluate product value proposition and pricing clarity');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    if (!activeProjectId) return;
    try {
      const [uRes, sRes] = await Promise.all([
        apiRequest<{ syntheticUsers: any[] }>(`/projects/${activeProjectId}/synthetic-users`),
        apiRequest<{ simulations: any[] }>(`/projects/${activeProjectId}/simulations`),
      ]);
      setUsers(uRes.syntheticUsers);
      setSimulations(sRes.simulations);
      if (uRes.syntheticUsers.length > 0 && !selectedUserId) {
        setSelectedUserId(uRes.syntheticUsers[0].id);
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    setActiveSim(null);
    void loadData();
  }, [activeProjectId]);

  const openSim = async (id: string) => {
    const res = await apiRequest<{ simulation: any }>(`/simulations/${id}`);
    setActiveSim(res.simulation);
  };

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !selectedUserId) return;
    setRunning(true);
    setError(null);
    try {
      const res = await apiRequest<{ simulation: any }>(
        `/projects/${activeProjectId}/simulations`,
        {
          method: 'POST',
          body: JSON.stringify({ syntheticUserId: selectedUserId, targetUrl, objective }),
        }
      );
      setActiveSim(res.simulation);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  };

  const handleApproval = async (approved: boolean) => {
    if (!activeSim) return;
    setRunning(true);
    try {
      const res = await apiRequest<{ simulation: any }>(
        `/simulations/${activeSim.id}/approve`,
        {
          method: 'POST',
          body: JSON.stringify({ approved }),
        }
      );
      setActiveSim(res.simulation);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  };

  if (!activeProjectId) return <div className="empty-state">Select a research project first.</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Product Interaction Testing</h1>
          <p className="page-subtitle">
            Sandboxed Playwright browser simulations separating observed browser events from inferred user intentions.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-title">Launch Sandboxed Browser Simulation</h3>
        <form onSubmit={handleRun} className="grid-3" style={{ alignItems: 'end' }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Synthetic User</label>
            <select
              className="select"
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.simulationCode} — {u.displayName}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">Target Website URL</label>
            <input
              type="url"
              className="input"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              required
            />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label className="form-label">User Objective</label>
            <input
              className="input"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              required
            />
          </div>
          <div>
            <button className="btn btn-primary" disabled={running || !selectedUserId}>
              {running ? 'Running Playwright Sandbox...' : 'Run Browser Simulation'}
            </button>
          </div>
        </form>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">Simulation Sessions ({simulations.length})</h3>
          {simulations.length === 0 ? (
            <div className="empty-state">No browser simulations run yet.</div>
          ) : (
            simulations.map((s) => (
              <div
                key={s.id}
                onClick={() => void openSim(s.id)}
                style={{
                  padding: '10px 8px',
                  borderBottom: '1px solid #e2e8f0',
                  cursor: 'pointer',
                  background: activeSim?.id === s.id ? '#eff6ff' : undefined,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{s.targetUrl}</strong>
                  <span
                    className={`badge ${
                      s.status === 'COMPLETED'
                        ? 'badge-green'
                        : s.status === 'AWAITING_APPROVAL'
                        ? 'badge-amber'
                        : 'badge-red'
                    }`}
                  >
                    {s.status}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  {s.syntheticUser?.displayName} · {s.objective}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="card">
          {!activeSim ? (
            <div className="empty-state">Select a simulation session to inspect its event trace.</div>
          ) : (
            <div>
              <h3 className="card-title">Session Event Trace</h3>
              <p style={{ fontSize: 13, marginTop: 0 }}>{activeSim.summary}</p>

              {activeSim.status === 'AWAITING_APPROVAL' && (
                <div className="alert alert-info">
                  <strong>Human Approval Required:</strong>{' '}
                  {activeSim.pendingAction?.reason || 'Consequential external action detected.'}
                  <div style={{ marginTop: 10, display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={running}
                      onClick={() => handleApproval(true)}
                    >
                      Approve Action
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      disabled={running}
                      onClick={() => handleApproval(false)}
                    >
                      Decline & Abort
                    </button>
                  </div>
                </div>
              )}

              <div>
                {activeSim.events?.map((ev: any) => (
                  <div
                    key={ev.id}
                    style={{
                      padding: 10,
                      border: '1px solid #e2e8f0',
                      borderRadius: 6,
                      marginBottom: 8,
                      background:
                        ev.category === 'OBSERVED_BROWSER_EVENT' ? '#ffffff' : '#f8fafc',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                      <span
                        className={`badge ${
                          ev.category === 'OBSERVED_BROWSER_EVENT' ? 'badge-green' : 'badge-blue'
                        }`}
                      >
                        {ev.category === 'OBSERVED_BROWSER_EVENT'
                          ? 'OBSERVED BROWSER EVENT'
                          : 'INFERRED INTENTION'}
                      </span>
                      <span style={{ fontSize: 11, color: '#64748b' }}>
                        Step {ev.stepIndex} · {ev.eventType}
                      </span>
                    </div>
                    <div style={{ fontSize: 13 }}>{ev.description}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
