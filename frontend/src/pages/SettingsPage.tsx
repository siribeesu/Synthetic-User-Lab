import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

export function SettingsPage() {
  const { user, organization, role } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [jobTitle, setJobTitle] = useState(user?.jobTitle || '');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(false);
    setError(null);
    try {
      await apiRequest('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, jobTitle }),
      });
      setSaved(true);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">Manage your profile, organization context, and privacy controls.</p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {saved && <div className="alert alert-success">Profile updated.</div>}

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">User Profile</h3>
          <form onSubmit={handleSave}>
            <div className="form-group">
              <label className="form-label">Email</label>
              <input className="input" value={user?.email || ''} disabled />
            </div>
            <div className="form-group">
              <label className="form-label">Full Name</label>
              <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">Job Title</label>
              <input className="input" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
            </div>
            <button className="btn btn-primary">Save Changes</button>
          </form>
        </div>

        <div className="card">
          <h3 className="card-title">Governance & Safety Controls</h3>
          <p style={{ fontSize: 13, color: '#475569' }}>
            <strong>Organization:</strong> {organization?.name} ({role})
          </p>
          <ul style={{ paddingLeft: 18, fontSize: 13, lineHeight: 1.8, color: '#334155' }}>
            <li>All uploaded documents are sanitized against prompt injection directives.</li>
            <li>Playwright browser simulations run in isolated contexts and pause for human approval before external submissions or checkout actions.</li>
            <li>Synthetic user profiles are explicitly labeled as AI-generated simulations.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
