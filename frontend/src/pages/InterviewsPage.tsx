import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, getDownloadUrl, getToken } from '../lib/api';

export function InterviewsPage() {
  const { activeProjectId } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [segments, setSegments] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [activeSession, setActiveSession] = useState<any>(null);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [selectedSegmentId, setSelectedSegmentId] = useState('');
  const [batchTopic, setBatchTopic] = useState('');
  const [topic, setTopic] = useState('');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    if (!activeProjectId) return;
    try {
      const [uRes, sRes, iRes] = await Promise.all([
        apiRequest<{ syntheticUsers: any[] }>(`/projects/${activeProjectId}/synthetic-users`),
        apiRequest<{ segments: any[] }>(`/projects/${activeProjectId}/segments`),
        apiRequest<{ sessions: any[] }>(`/projects/${activeProjectId}/interviews`),
      ]);
      setUsers(uRes.syntheticUsers);
      setSegments(sRes.segments);
      setSessions(iRes.sessions);
      if (uRes.syntheticUsers.length > 0 && !selectedUserId) {
        setSelectedUserId(uRes.syntheticUsers[0].id);
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    setActiveSession(null);
    void loadData();
  }, [activeProjectId]);

  const openSession = async (id: string) => {
    try {
      const res = await apiRequest<{ session: any }>(`/interviews/${id}`);
      setActiveSession(res.session);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !selectedUserId) return;
    setError(null);
    try {
      const res = await apiRequest<{ session: any }>(
        `/projects/${activeProjectId}/interviews`,
        {
          method: 'POST',
          body: JSON.stringify({ syntheticUserId: selectedUserId, topic }),
        }
      );
      setTopic('');
      setActiveSession(res.session);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleBatchSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/projects/${activeProjectId}/interviews/batch-segment`, {
        method: 'POST',
        body: JSON.stringify({
          segmentId: selectedSegmentId || undefined,
          topic: batchTopic,
          maxUsers: 5,
        }),
      });
      setBatchTopic('');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleNextTurn = async (autoGenerateQuestion: boolean) => {
    if (!activeSession) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/interviews/${activeSession.id}/turn`, {
        method: 'POST',
        body: JSON.stringify({
          interviewerPrompt: prompt || undefined,
          autoGenerateQuestion,
        }),
      });
      setPrompt('');
      await openSession(activeSession.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async () => {
    if (!activeSession) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ session: any }>(`/interviews/${activeSession.id}/complete`, {
        method: 'POST',
      });
      setActiveSession(res.session);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async () => {
    if (!activeSession) return;
    const res = await fetch(getDownloadUrl(`/interviews/${activeSession.id}/export`), {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `interview-${activeSession.id.slice(0, 8)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!activeProjectId) return <div className="empty-state">Select a research project first.</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Research Interviewer</h1>
          <p className="page-subtitle">
            Conduct adaptive, memory-aware qualitative interviews with synthetic personas.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <div>
          <div className="card" style={{ marginBottom: 16 }}>
            <h3 className="card-title">Start New Interview</h3>
            <form onSubmit={handleStart}>
              <div className="form-group">
                <label className="form-label">Synthetic Participant</label>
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
              <div className="form-group">
                <label className="form-label">Interview Topic</label>
                <input
                  className="input"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g., Onboarding friction & annual pricing reaction"
                  required
                />
              </div>
              <button className="btn btn-primary" disabled={!selectedUserId}>
                Create Interview Session
              </button>
            </form>
          </div>

          <div className="card" style={{ marginBottom: 16 }}>
            <h3 className="card-title">Batch Segment Interview</h3>
            <form onSubmit={handleBatchSegment}>
              <div className="form-group">
                <label className="form-label">Target Segment</label>
                <select
                  className="select"
                  value={selectedSegmentId}
                  onChange={(e) => setSelectedSegmentId(e.target.value)}
                >
                  <option value="">All Segments (up to 5 users)</option>
                  {segments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Segment Interview Topic</label>
                <input
                  className="input"
                  value={batchTopic}
                  onChange={(e) => setBatchTopic(e.target.value)}
                  placeholder="e.g., Feature prioritization for Q2"
                  required
                />
              </div>
              <button className="btn btn-secondary" disabled={busy || users.length === 0}>
                {busy ? 'Running Segment Interviews...' : 'Run Segment Interviews'}
              </button>
            </form>
          </div>

          <div className="card">
            <h3 className="card-title">Sessions ({sessions.length})</h3>
            {sessions.map((s) => (
              <div
                key={s.id}
                onClick={() => openSession(s.id)}
                style={{
                  padding: '10px 8px',
                  borderBottom: '1px solid #e2e8f0',
                  cursor: 'pointer',
                  background: activeSession?.id === s.id ? '#eff6ff' : undefined,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{s.topic}</strong>
                  <span className={`badge ${s.status === 'COMPLETED' ? 'badge-green' : 'badge-blue'}`}>
                    {s.status}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  {s.syntheticUser?.displayName} · {s._count?.messages ?? 0} messages
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          {!activeSession ? (
            <div className="empty-state">Select or start an interview session to begin.</div>
          ) : (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div>
                  <h3 className="card-title" style={{ margin: 0 }}>{activeSession.topic}</h3>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    Participant: {activeSession.syntheticUser?.displayName} ({activeSession.syntheticUser?.simulationCode})
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-secondary btn-sm" onClick={handleExport}>
                    Export MD
                  </button>
                  {activeSession.status !== 'COMPLETED' && (
                    <button className="btn btn-primary btn-sm" onClick={handleComplete} disabled={busy}>
                      Complete & Analyze
                    </button>
                  )}
                </div>
              </div>

              <div style={{ maxHeight: 380, overflowY: 'auto', padding: 10, background: '#f8fafc', borderRadius: 6, marginBottom: 14 }}>
                {activeSession.messages?.length === 0 && (
                  <p style={{ color: '#64748b', margin: 0 }}>Click "Ask Adaptive Question" to start the conversation.</p>
                )}
                {activeSession.messages?.map((m: any) => (
                  <div
                    key={m.id}
                    style={{
                      marginBottom: 12,
                      padding: 10,
                      borderRadius: 6,
                      background: m.role === 'interviewer' ? '#ffffff' : '#eff6ff',
                      border: '1px solid #e2e8f0',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 4 }}>
                      {m.role === 'interviewer' ? 'AI INTERVIEWER' : activeSession.syntheticUser?.displayName?.toUpperCase()}
                      {m.sentiment && <span className="badge" style={{ marginLeft: 8 }}>{m.sentiment}</span>}
                    </div>
                    <div>{m.content}</div>
                    {m.extractedThemes?.length > 0 && (
                      <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {m.extractedThemes.map((t: string) => (
                          <span key={t} className="badge badge-blue">{t}</span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {activeSession.status !== 'COMPLETED' && (
                <div>
                  <div className="form-group">
                    <input
                      className="input"
                      placeholder="Optional custom question or follow-up direction..."
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() => handleNextTurn(true)}
                    >
                      {busy ? 'Running Turn...' : 'Ask Adaptive Question'}
                    </button>
                    {prompt.trim() && (
                      <button
                        className="btn btn-secondary"
                        disabled={busy}
                        onClick={() => handleNextTurn(false)}
                      >
                        Ask Exact Question
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeSession.summary && (
                <div style={{ marginTop: 16, padding: 12, background: '#ecfdf5', borderRadius: 6 }}>
                  <strong>Session Synthesis:</strong>
                  <p style={{ margin: '6px 0' }}>{activeSession.summary}</p>
                  <div style={{ fontSize: 12 }}>
                    <strong>Frustrations:</strong> {(activeSession.frustrations || []).join(', ')}
                  </div>
                  <div style={{ fontSize: 12 }}>
                    <strong>Themes:</strong> {(activeSession.themes || []).join(', ')}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
