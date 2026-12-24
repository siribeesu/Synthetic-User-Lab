import React, { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function TeamPage() {
  const { role } = useAuth();
  const [org, setOrg] = useState<any>(null);
  const [logs, setLogs] = useState<any[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('RESEARCHER');
  const [acceptToken, setAcceptToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const loadOrg = async () => {
    try {
      const res = await apiRequest<{ organization: any }>('/organizations/current');
      setOrg(res.organization);
      if (role === 'OWNER' || role === 'ADMIN') {
        const logRes = await apiRequest<{ logs: any[] }>('/organizations/audit-logs');
        setLogs(logRes.logs);
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    void loadOrg();
  }, []);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    try {
      const res = await apiRequest<{ invitation: any }>('/organizations/invitations', {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      });
      setInviteEmail('');
      setInfo(`Invitation created for ${res.invitation.email} (Token: ${res.invitation.token})`);
      await loadOrg();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRoleChange = async (memberId: string, newRole: string) => {
    try {
      await apiRequest(`/organizations/members/${memberId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: newRole }),
      });
      await loadOrg();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    try {
      await apiRequest(`/organizations/members/${memberId}`, { method: 'DELETE' });
      await loadOrg();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/organizations/invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token: acceptToken }),
      });
      setAcceptToken('');
      setInfo('Invitation accepted.');
      await loadOrg();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const isAdmin = role === 'OWNER' || role === 'ADMIN';

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Team Management</h1>
          <p className="page-subtitle">
            Manage organization members, role-based access control, and team invitations.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-success">{info}</div>}

      {isAdmin && (
        <div className="card" style={{ marginBottom: 20 }}>
          <h3 className="card-title">Invite Team Member</h3>
          <form onSubmit={handleInvite} style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 240 }}>
              <label className="form-label">Email Address</label>
              <input
                type="email"
                className="input"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                required
              />
            </div>
            <div style={{ width: 160 }}>
              <label className="form-label">Role</label>
              <select className="select" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
                <option value="ADMIN">ADMIN</option>
                <option value="RESEARCHER">RESEARCHER</option>
                <option value="VIEWER">VIEWER</option>
              </select>
            </div>
            <button className="btn btn-primary">Send Invitation</button>
          </form>
        </div>
      )}

      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-title">Accept Invitation Token</h3>
        <form onSubmit={handleAcceptInvite} style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <input
            className="input"
            style={{ maxWidth: 360 }}
            placeholder="Paste invitation token..."
            value={acceptToken}
            onChange={(e) => setAcceptToken(e.target.value)}
            required
          />
          <button className="btn btn-secondary">Accept Invitation</button>
        </form>
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-title">Organization Members ({org?.members?.length || 0})</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Joined</th>
                {isAdmin && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {org?.members?.map((m: any) => (
                <tr key={m.id}>
                  <td><strong>{m.user.fullName}</strong></td>
                  <td>{m.user.email}</td>
                  <td>
                    {isAdmin && m.role !== 'OWNER' ? (
                      <select
                        className="select"
                        style={{ width: 140, padding: '4px 6px' }}
                        value={m.role}
                        onChange={(e) => void handleRoleChange(m.id, e.target.value)}
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="RESEARCHER">RESEARCHER</option>
                        <option value="VIEWER">VIEWER</option>
                      </select>
                    ) : (
                      <span className="badge badge-blue">{m.role}</span>
                    )}
                  </td>
                  <td style={{ fontSize: 12, color: '#64748b' }}>
                    {new Date(m.joinedAt).toLocaleDateString()}
                  </td>
                  {isAdmin && (
                    <td>
                      {m.role !== 'OWNER' && (
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => void handleRemoveMember(m.id)}
                        >
                          Remove
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {isAdmin && logs.length > 0 && (
        <div className="card">
          <h3 className="card-title">Organization Audit Logs (Latest {logs.length})</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>User</th>
                  <th>Resource</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {logs.slice(0, 20).map((l) => (
                  <tr key={l.id}>
                    <td><span className="badge">{l.action}</span></td>
                    <td>{l.user?.email || 'System'}</td>
                    <td style={{ fontSize: 12 }}>{l.resourceType}</td>
                    <td style={{ fontSize: 12, color: '#64748b' }}>
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
