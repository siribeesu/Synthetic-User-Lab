import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, getDownloadUrl, getToken } from '../lib/api';

export function ReportsPage() {
  const { activeProjectId } = useAuth();
  const [reports, setReports] = useState<any[]>([]);
  const [title, setTitle] = useState('Product Research Synthesis Report');
  const [format, setFormat] = useState<'PDF' | 'CSV'>('PDF');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReports = async () => {
    if (!activeProjectId) return;
    try {
      const res = await apiRequest<{ reports: any[] }>(`/projects/${activeProjectId}/reports`);
      setReports(res.reports);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    void loadReports();
  }, [activeProjectId]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/projects/${activeProjectId}/reports`, {
        method: 'POST',
        body: JSON.stringify({ title, format }),
      });
      await loadReports();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async (report: any) => {
    const res = await fetch(getDownloadUrl(`/reports/${report.id}/download`), {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `report-${report.id.slice(0, 8)}.${report.format.toLowerCase()}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!activeProjectId) return <div className="empty-state">Select a research project first.</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Research Reports</h1>
          <p className="page-subtitle">
            Generate structured PDF and CSV research reports with objectives, findings, recommendations, and limitations.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="card" style={{ marginBottom: 20 }}>
        <h3 className="card-title">Generate New Report</h3>
        <form onSubmit={handleGenerate} style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 260 }}>
            <label className="form-label">Report Title</label>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </div>
          <div style={{ width: 140 }}>
            <label className="form-label">Export Format</label>
            <select className="select" value={format} onChange={(e) => setFormat(e.target.value as 'PDF' | 'CSV')}>
              <option value="PDF">PDF</option>
              <option value="CSV">CSV</option>
            </select>
          </div>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Generating...' : 'Generate Report'}
          </button>
        </form>
      </div>

      <div className="card">
        <h3 className="card-title">Generated Reports ({reports.length})</h3>
        {reports.length === 0 ? (
          <div className="empty-state">No reports generated yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Format</th>
                  <th>Created</th>
                  <th>Download</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.title}</strong></td>
                    <td><span className="badge badge-blue">{r.format}</span></td>
                    <td style={{ fontSize: 12, color: '#64748b' }}>
                      {new Date(r.createdAt).toLocaleString()}
                    </td>
                    <td>
                      <button className="btn btn-secondary btn-sm" onClick={() => void handleDownload(r)}>
                        Download {r.format}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
