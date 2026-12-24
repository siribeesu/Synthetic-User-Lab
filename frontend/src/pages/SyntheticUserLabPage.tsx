import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

export function SyntheticUserLabPage() {
  const { activeProjectId } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [segments, setSegments] = useState<any[]>([]);
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<any>({});
  const [count, setCount] = useState(3);
  const [segmentId, setSegmentId] = useState('');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const loadData = async (selectId?: string) => {
    if (!activeProjectId) return;
    try {
      const [uRes, sRes] = await Promise.all([
        apiRequest<{ syntheticUsers: any[] }>(`/projects/${activeProjectId}/synthetic-users`),
        apiRequest<{ segments: any[] }>(`/projects/${activeProjectId}/segments`),
      ]);
      setUsers(uRes.syntheticUsers);
      setSegments(sRes.segments);
      if (selectId) {
        const found = uRes.syntheticUsers.find((u) => u.id === selectId);
        if (found) setSelectedUser(found);
      } else if (uRes.syntheticUsers.length > 0 && !selectedUser) {
        setSelectedUser(uRes.syntheticUsers[0]);
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    setSelectedUser(null);
    setEditing(false);
    void loadData();
  }, [activeProjectId]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    setGenerating(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiRequest<{
        syntheticUsers: any[];
        modelUsed: string;
        isMock: boolean;
      }>(`/projects/${activeProjectId}/synthetic-users/generate`, {
        method: 'POST',
        body: JSON.stringify({ count, segmentId: segmentId || undefined }),
      });
      setInfo(
        `Generated ${res.syntheticUsers.length} synthetic users using ${res.modelUsed}${
          res.isMock ? ' (Development Mock Mode)' : ''
        }.`
      );
      await loadData(res.syntheticUsers[0]?.id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setGenerating(false);
    }
  };

  const handleRegenerate = async (id: string) => {
    setGenerating(true);
    setError(null);
    setInfo(null);
    try {
      const res = await apiRequest<{ syntheticUser: any; isMock: boolean }>(
        `/synthetic-users/${id}/regenerate`,
        { method: 'POST' }
      );
      setSelectedUser(res.syntheticUser);
      setInfo(`Regenerated ${res.syntheticUser.simulationCode}.`);
      await loadData(id);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setGenerating(false);
    }
  };

  const startEdit = () => {
    if (!selectedUser) return;
    setEditForm({
      displayName: selectedUser.displayName,
      ageGroup: selectedUser.ageGroup,
      location: selectedUser.location,
      occupation: selectedUser.occupation,
      incomeRange: selectedUser.incomeRange || '',
      techFamiliarity: selectedUser.techFamiliarity,
      spendingHabits: selectedUser.spendingHabits,
      decisionPatterns: selectedUser.decisionPatterns,
    });
    setEditing(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    try {
      const res = await apiRequest<{ syntheticUser: any }>(
        `/synthetic-users/${selectedUser.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify(editForm),
        }
      );
      setSelectedUser(res.syntheticUser);
      setEditing(false);
      setInfo('Persona updated.');
      await loadData(selectedUser.id);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/synthetic-users/${id}`, { method: 'DELETE' });
      if (selectedUser?.id === id) setSelectedUser(null);
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  if (!activeProjectId) {
    return <div className="empty-state">Select or create a research project first.</div>;
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Synthetic User Lab</h1>
          <p className="page-subtitle">
            Generate, inspect, edit, and regenerate behaviorally diverse synthetic user cohorts.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-success">{info}</div>}

      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-title">Batch Generate Synthetic Users</h3>
        <form
          onSubmit={handleGenerate}
          style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}
        >
          <div style={{ width: 140 }}>
            <label className="form-label">Batch Size</label>
            <input
              type="number"
              min={1}
              max={20}
              className="input"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
            />
          </div>
          <div style={{ width: 260 }}>
            <label className="form-label">Target Segment (Optional)</label>
            <select
              className="select"
              value={segmentId}
              onChange={(e) => setSegmentId(e.target.value)}
            >
              <option value="">General / Cross-segment</option>
              {segments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary" disabled={generating}>
            {generating ? 'Generating Personas...' : 'Generate Synthetic Users'}
          </button>
        </form>
      </div>

      {users.length === 0 ? (
        <div className="empty-state">
          No synthetic users generated for this project yet. Use the generator above to create your first cohort.
        </div>
      ) : (
        <div className="grid-2">
          <div className="card">
            <h3 className="card-title">Cohort ({users.length})</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Persona</th>
                    <th>Segment</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr
                      key={u.id}
                      style={{
                        background: selectedUser?.id === u.id ? '#eff6ff' : undefined,
                        cursor: 'pointer',
                      }}
                      onClick={() => {
                        setSelectedUser(u);
                        setEditing(false);
                      }}
                    >
                      <td>
                        <span className="badge badge-blue">{u.simulationCode}</span>
                      </td>
                      <td>
                        <strong>{u.displayName}</strong>
                        <div style={{ fontSize: 12, color: '#64748b' }}>
                          {u.occupation} · {u.ageGroup}
                        </div>
                      </td>
                      <td>{u.segment?.name || 'General'}</td>
                      <td>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDelete(u.id);
                          }}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {selectedUser && (
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <h3 className="card-title" style={{ margin: 0 }}>
                  {selectedUser.displayName} ({selectedUser.simulationCode})
                </h3>
                <div style={{ display: 'flex', gap: 6 }}>
                  {selectedUser.isMock && <span className="badge badge-amber">Mock</span>}
                  <button className="btn btn-secondary btn-sm" onClick={startEdit}>
                    Edit
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={generating}
                    onClick={() => void handleRegenerate(selectedUser.id)}
                  >
                    Regenerate
                  </button>
                </div>
              </div>
              <p style={{ fontSize: 12, color: '#64748b', marginTop: 6 }}>
                {selectedUser.disclaimer}
              </p>

              {editing ? (
                <form onSubmit={handleSaveEdit}>
                  <div className="grid-2">
                    <div className="form-group">
                      <label className="form-label">Display Name</label>
                      <input
                        className="input"
                        value={editForm.displayName}
                        onChange={(e) => setEditForm({ ...editForm, displayName: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Occupation</label>
                      <input
                        className="input"
                        value={editForm.occupation}
                        onChange={(e) => setEditForm({ ...editForm, occupation: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Age Group</label>
                      <input
                        className="input"
                        value={editForm.ageGroup}
                        onChange={(e) => setEditForm({ ...editForm, ageGroup: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Location</label>
                      <input
                        className="input"
                        value={editForm.location}
                        onChange={(e) => setEditForm({ ...editForm, location: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Income Range</label>
                      <input
                        className="input"
                        value={editForm.incomeRange}
                        onChange={(e) => setEditForm({ ...editForm, incomeRange: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label className="form-label">Tech Familiarity</label>
                      <input
                        className="input"
                        value={editForm.techFamiliarity}
                        onChange={(e) => setEditForm({ ...editForm, techFamiliarity: e.target.value })}
                      />
                    </div>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Spending Habits</label>
                    <input
                      className="input"
                      value={editForm.spendingHabits}
                      onChange={(e) => setEditForm({ ...editForm, spendingHabits: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Decision Patterns</label>
                    <input
                      className="input"
                      value={editForm.decisionPatterns}
                      onChange={(e) => setEditForm({ ...editForm, decisionPatterns: e.target.value })}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn btn-primary btn-sm">Save Profile</button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(false)}>
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 13 }}>
                    <div><strong>Age Group:</strong> {selectedUser.ageGroup}</div>
                    <div><strong>Location:</strong> {selectedUser.location}</div>
                    <div><strong>Occupation:</strong> {selectedUser.occupation}</div>
                    <div><strong>Income:</strong> {selectedUser.incomeRange || 'N/A'}</div>
                    <div><strong>Tech Familiarity:</strong> {selectedUser.techFamiliarity}</div>
                    <div><strong>Spending Habits:</strong> {selectedUser.spendingHabits}</div>
                  </div>

                  <div style={{ marginTop: 14, fontSize: 13 }}>
                    <p><strong>Decision Patterns:</strong> {selectedUser.decisionPatterns}</p>
                    <p><strong>Goals:</strong> {(selectedUser.goals || []).join(', ')}</p>
                    <p><strong>Frustrations:</strong> {(selectedUser.frustrations || []).join(', ')}</p>
                    <p><strong>Brand Preferences:</strong> {(selectedUser.brandPreferences || []).join(', ') || 'None specified'}</p>
                    <p><strong>Purchase Motivations:</strong> {(selectedUser.purchaseMotivations || []).join(', ') || 'None specified'}</p>
                    <p><strong>Behavioral Constraints:</strong> {(selectedUser.behavioralConstraints || []).join(', ')}</p>
                    <p><strong>Personality Traits:</strong> {JSON.stringify(selectedUser.personalityTraits)}</p>
                    <p><strong>Preferences:</strong> {JSON.stringify(selectedUser.preferences)}</p>
                  </div>

                  <div
                    style={{
                      marginTop: 14,
                      padding: 10,
                      background: '#f8fafc',
                      borderRadius: 6,
                      border: '1px solid #e2e8f0',
                      fontSize: 12,
                    }}
                  >
                    <strong>Provenance (User-Provided vs AI Assumptions):</strong>
                    <pre style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>
                      {JSON.stringify(
                        {
                          userProvided: selectedUser.userProvidedContext,
                          aiAssumptions: selectedUser.aiAssumptions,
                        },
                        null,
                        2
                      )}
                    </pre>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
