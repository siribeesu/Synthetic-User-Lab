import React, { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function TeamPage() {
  const { role } = useAuth();
  const [org, setOrg] = useState<any>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('RESEARCHER');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const loadOrg = async () => {
    try {
      const res = await apiRequest<{ organization: any }>('/organizations/current');
      setOrg(res.organization);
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

      <div className="card">
        <h3 className="card-title">Organization Members ({org?.members?.length || 0})</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Joined</th>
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
