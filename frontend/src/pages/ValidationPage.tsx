import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

export function ValidationPage() {
  const { activeProjectId } = useAuth();
  const [validations, setValidations] = useState<any[]>([]);
  const [datasetName, setDatasetName] = useState('Q4 Real User Survey');
  const [realSampleSize, setRealSampleSize] = useState(50);
  const [adoptCount, setAdoptCount] = useState(28);
  const [rejectCount, setRejectCount] = useState(22);
  const [realCompletionRate, setRealCompletionRate] = useState(0.62);
  const [realThemesText, setRealThemesText] = useState('Pricing transparency, Onboarding speed');
  const [error, setError] = useState<string | null>(null);

  const loadValidations = async () => {
    if (!activeProjectId) return;
    try {
      const res = await apiRequest<{ validations: any[] }>(
        `/projects/${activeProjectId}/validations`
      );
      setValidations(res.validations);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    void loadValidations();
  }, [activeProjectId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    setError(null);
    try {
      await apiRequest(`/projects/${activeProjectId}/validations`, {
        method: 'POST',
        body: JSON.stringify({
          datasetName,
          realSampleSize,
          realPreferenceDistribution: { adopt: adoptCount, reject: rejectCount },
          realSentimentDistribution: { positive: adoptCount, negative: rejectCount },
          realTaskCompletionRate: realCompletionRate,
          realThemes: realThemesText
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        }),
      });
      await loadValidations();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!activeProjectId || !e.target.files?.[0]) return;
    setError(null);
    const form = new FormData();
    form.append('file', e.target.files[0]);
    form.append('datasetName', e.target.files[0].name);
    try {
      await apiRequest(`/projects/${activeProjectId}/validations/upload-csv`, {
        method: 'POST',
        body: form,
      });
      await loadValidations();
    } catch (err: any) {
      setError(err.message);
    }
  };

  if (!activeProjectId) return <div className="empty-state">Select a research project first.</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Synthetic-to-Real Validation</h1>
          <p className="page-subtitle">
            Benchmark synthetic simulation outputs against real human research data using Jensen-Shannon divergence and agreement rates.
          </p>
        </div>
      </div>

      <div className="alert alert-info">
        Synthetic users augment early product discovery and never replace real human participants. Use this module to measure calibration and divergence.
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">Upload Real Survey CSV</h3>
          <p style={{ fontSize: 12, color: '#64748b', marginTop: 0 }}>
            Columns supported: <code>preference</code> (or <code>decision</code>), <code>sentiment</code>, <code>completed</code>, <code>theme</code>.
          </p>
          <input type="file" accept=".csv" onChange={handleCsvUpload} style={{ marginBottom: 18 }} />

          <h3 className="card-title">Or Enter Distribution Manually</h3>
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label">Dataset Name</label>
              <input
                className="input"
                value={datasetName}
                onChange={(e) => setDatasetName(e.target.value)}
                required
              />
            </div>
            <div className="grid-3">
              <div className="form-group">
                <label className="form-label">Real Sample Size</label>
                <input
                  type="number"
                  min={1}
                  className="input"
                  value={realSampleSize}
                  onChange={(e) => setRealSampleSize(Number(e.target.value))}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Real Adopt Count</label>
                <input
                  type="number"
                  min={0}
                  className="input"
                  value={adoptCount}
                  onChange={(e) => setAdoptCount(Number(e.target.value))}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Real Reject Count</label>
                <input
                  type="number"
                  min={0}
                  className="input"
                  value={rejectCount}
                  onChange={(e) => setRejectCount(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Real Task Completion Rate (0 - 1)</label>
              <input
                type="number"
                step="0.01"
                min={0}
                max={1}
                className="input"
                value={realCompletionRate}
                onChange={(e) => setRealCompletionRate(Number(e.target.value))}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Real Research Themes (comma-separated)</label>
              <input
                className="input"
                value={realThemesText}
                onChange={(e) => setRealThemesText(e.target.value)}
              />
            </div>
            <button className="btn btn-primary">Run Validation Comparison</button>
          </form>
        </div>

        <div className="card">
          <h3 className="card-title">Validation Reports ({validations.length})</h3>
          {validations.length === 0 ? (
            <div className="empty-state">No validation comparisons run yet.</div>
          ) : (
            validations.map((v) => (
              <div key={v.id} style={{ padding: '12px 0', borderBottom: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{v.datasetName}</strong>
                  <span className="badge badge-blue">
                    Agreement: {(v.preferenceAgreementRate * 100).toFixed(1)}%
                  </span>
                </div>
                <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                  JSD: <strong>{v.jensenShannonDivergence}</strong> · Real n={v.realSampleSize} vs Synthetic n={v.syntheticSampleSize}
                </div>
                <p style={{ margin: '6px 0', fontSize: 13 }}>{v.summary}</p>
                <div style={{ fontSize: 11, color: '#64748b' }}>{v.limitations}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
