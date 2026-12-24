import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

export function PersonaMemoryStudioPage() {
  const { activeProjectId } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [memories, setMemories] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[] | null>(null);
  const [newContent, setNewContent] = useState('');
  const [newType, setNewType] = useState('PREFERENCE');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeProjectId) return;
    apiRequest<{ syntheticUsers: any[] }>(`/projects/${activeProjectId}/synthetic-users`)
      .then((res) => {
        setUsers(res.syntheticUsers);
        if (res.syntheticUsers.length > 0) {
          setSelectedUserId(res.syntheticUsers[0].id);
        }
      })
      .catch((err) => setError(err.message));
  }, [activeProjectId]);

  const loadMemories = async (userId: string) => {
    if (!userId) return;
    try {
      const res = await apiRequest<{ memories: any[] }>(`/synthetic-users/${userId}/memories`);
      setMemories(res.memories);
      setSearchResults(null);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    if (selectedUserId) void loadMemories(selectedUserId);
  }, [selectedUserId]);

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) return;
    setError(null);
    try {
      await apiRequest(`/synthetic-users/${selectedUserId}/memories`, {
        method: 'POST',
        body: JSON.stringify({ content: newContent, memoryType: newType }),
      });
      setNewContent('');
      await loadMemories(selectedUserId);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId || !searchQuery.trim()) return;
    setError(null);
    try {
      const res = await apiRequest<{ results: any[] }>(
        `/synthetic-users/${selectedUserId}/memories/search`,
        {
          method: 'POST',
          body: JSON.stringify({ query: searchQuery, topK: 5 }),
        }
      );
      setSearchResults(res.results);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteMemory = async (memoryId: string) => {
    try {
      await apiRequest(`/memories/${memoryId}`, { method: 'DELETE' });
      await loadMemories(selectedUserId);
    } catch (err: any) {
      setError(err.message);
    }
  };

  if (!activeProjectId) {
    return <div className="empty-state">Select a research project first.</div>;
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Persona & Memory Studio</h1>
          <p className="page-subtitle">
            Inspect persistent per-user memories and test semantic vector retrieval across experiments.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card" style={{ marginBottom: 20 }}>
        <label className="form-label">Select Synthetic User</label>
        <select
          className="select"
          style={{ maxWidth: 420 }}
          value={selectedUserId}
          onChange={(e) => setSelectedUserId(e.target.value)}
        >
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.simulationCode} — {u.displayName} ({u.occupation})
            </option>
          ))}
        </select>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">Semantic Memory Search</h3>
          <form onSubmit={handleSemanticSearch} style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
            <input
              className="input"
              placeholder="e.g., reaction to annual pricing"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <button className="btn btn-primary">Search</button>
          </form>

          {searchResults && (
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
                Top Semantic Matches ({searchResults.length})
              </div>
              {searchResults.map((m) => (
                <div key={m.id} style={{ padding: 10, border: '1px solid #e2e8f0', borderRadius: 6, marginBottom: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span className="badge badge-blue">{m.memoryType}</span>
                    <span>Similarity: {(m.similarity * 100).toFixed(1)}%</span>
                  </div>
                  <div style={{ marginTop: 6 }}>{m.content}</div>
                </div>
              ))}
            </div>
          )}

          <h3 className="card-title" style={{ marginTop: 20 }}>Add Persistent Memory</h3>
          <form onSubmit={handleAddMemory}>
            <div className="form-group">
              <label className="form-label">Memory Type</label>
              <select className="select" value={newType} onChange={(e) => setNewType(e.target.value)}>
                <option value="PREFERENCE">PREFERENCE</option>
                <option value="LONG_TERM">LONG_TERM</option>
                <option value="EPISODIC">EPISODIC</option>
                <option value="SHORT_TERM">SHORT_TERM</option>
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Memory Content</label>
              <textarea
                className="textarea"
                rows={3}
                value={newContent}
                onChange={(e) => setNewContent(e.target.value)}
                placeholder="e.g., Rejected $99/mo tier due to lack of team seat sharing."
                required
              />
            </div>
            <button className="btn btn-secondary">Store & Embed Memory</button>
          </form>
        </div>

        <div className="card">
          <h3 className="card-title">Stored Memories ({memories.length})</h3>
          {memories.length === 0 ? (
            <div className="empty-state">No memories stored for this persona yet.</div>
          ) : (
            memories.map((m) => (
              <div key={m.id} style={{ padding: '10px 0', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 10 }}>
                <div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                    <span className="badge badge-blue">{m.memoryType}</span>
                    <span className="badge">{m.sourceType}</span>
                    <span style={{ fontSize: 11, color: '#64748b' }}>
                      Importance: {m.importance}
                    </span>
                  </div>
                  <div>{m.content}</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => void handleDeleteMemory(m.id)}>
                  Delete
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
