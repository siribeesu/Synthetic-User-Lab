import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

const EXPERIMENT_TYPES = [
  'PRODUCT_CONCEPT',
  'PRICING',
  'AB_TEST',
  'CUSTOMER_JOURNEY',
  'WEBSITE_USABILITY',
  'FEATURE_PREFERENCE',
  'FEEDBACK_ANALYSIS',
];

export function ExperimentsPage() {
  const { activeProjectId } = useAuth();
  const [experiments, setExperiments] = useState<any[]>([]);
  const [segments, setSegments] = useState<any[]>([]);
  const [activeExp, setActiveExp] = useState<any>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState('PRICING');
  const [hypothesis, setHypothesis] = useState('');
  const [sampleSize, setSampleSize] = useState(5);
  const [segmentId, setSegmentId] = useState('');
  const [configText, setConfigText] = useState('{"variantA": "$29/mo", "variantB": "$49/mo"}');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const loadExperiments = async () => {
    if (!activeProjectId) return;
    try {
      const [eRes, sRes] = await Promise.all([
        apiRequest<{ experiments: any[] }>(`/projects/${activeProjectId}/experiments`),
        apiRequest<{ segments: any[] }>(`/projects/${activeProjectId}/segments`),
      ]);
      setExperiments(eRes.experiments);
      setSegments(sRes.segments);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    setActiveExp(null);
    void loadExperiments();
  }, [activeProjectId]);

  useEffect(() => {
    const isRunning =
      activeExp?.status === 'QUEUED' ||
      activeExp?.status === 'RUNNING' ||
      experiments.some((exp) => exp.status === 'QUEUED' || exp.status === 'RUNNING');
    if (!isRunning || !activeProjectId) return;

    const timer = setInterval(() => {
      void loadExperiments();
      if (activeExp?.id) {
        void openExperiment(activeExp.id);
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [activeExp?.id, activeExp?.status, experiments, activeProjectId]);

  const openExperiment = async (id: string) => {
    const res = await apiRequest<{ experiment: any }>(`/experiments/${id}`);
    setActiveExp(res.experiment);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    setError(null);
    setInfo(null);
    try {
      let parsedConfig: Record<string, unknown> = {};
      if (configText.trim()) {
        parsedConfig = JSON.parse(configText);
      }
      const res = await apiRequest<{ experiment: any }>(
        `/projects/${activeProjectId}/experiments`,
        {
          method: 'POST',
          body: JSON.stringify({
            name,
            type,
            hypothesis,
            sampleSize,
            segmentId: segmentId || undefined,
            configuration: parsedConfig,
          }),
        }
      );
      setName('');
      setHypothesis('');
      setActiveExp(res.experiment);
      await loadExperiments();
      setInfo('Experiment created. Click "Run Experiment" to execute.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRun = async (id: string) => {
    setError(null);
    try {
      await apiRequest(`/experiments/${id}/run`, { method: 'POST' });
      setInfo('Experiment execution queued. Refreshing status...');
      setTimeout(() => {
        void loadExperiments();
        void openExperiment(id);
      }, 1500);
    } catch (err: any) {
      setError(err.message);
    }
  };

  if (!activeProjectId) return <div className="empty-state">Select a research project first.</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Experiment Center</h1>
          <p className="page-subtitle">
            Design and execute reproducible pricing, A/B, concept, and usability experiments.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-success">{info}</div>}

      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <h3 className="card-title">Create Experiment</h3>
          <form onSubmit={handleCreate}>
            <div className="form-group">
              <label className="form-label">Experiment Name</label>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Annual vs Monthly Tier Pricing Test"
                required
              />
            </div>
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label">Experiment Type</label>
                <select className="select" value={type} onChange={(e) => setType(e.target.value)}>
                  {EXPERIMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Sample Size</label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  className="input"
                  value={sampleSize}
                  onChange={(e) => setSampleSize(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="form-group">
              <label className="form-label">Target Segment (Optional)</label>
              <select className="select" value={segmentId} onChange={(e) => setSegmentId(e.target.value)}>
                <option value="">All Project Synthetic Users</option>
                {segments.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Configuration JSON (Variants / Pricing / Features)</label>
              <textarea
                className="textarea"
                rows={2}
                value={configText}
                onChange={(e) => setConfigText(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Research Hypothesis</label>
              <textarea
                className="textarea"
                rows={3}
                value={hypothesis}
                onChange={(e) => setHypothesis(e.target.value)}
                placeholder="Offering a transparent starter tier increases conversion among SMB personas."
                required
              />
            </div>
            <button className="btn btn-primary">Create Experiment</button>
          </form>
        </div>

        <div className="card">
          <h3 className="card-title">Experiments ({experiments.length})</h3>
          {experiments.length === 0 ? (
            <div className="empty-state">No experiments created yet.</div>
          ) : (
            experiments.map((exp) => (
              <div
                key={exp.id}
                onClick={() => void openExperiment(exp.id)}
                style={{
                  padding: '10px 8px',
                  borderBottom: '1px solid #e2e8f0',
                  cursor: 'pointer',
                  background: activeExp?.id === exp.id ? '#eff6ff' : undefined,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{exp.name}</strong>
                  <span
                    className={`badge ${
                      exp.status === 'COMPLETED'
                        ? 'badge-green'
                        : exp.status === 'FAILED'
                        ? 'badge-red'
                        : 'badge-blue'
                    }`}
                  >
                    {exp.status}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  {exp.type} · Sample: {exp.sampleSize}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {activeExp && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h3 className="card-title" style={{ margin: 0 }}>{activeExp.name}</h3>
              <p style={{ margin: '4px 0', fontSize: 13, color: '#475569' }}>
                <strong>Hypothesis:</strong> {activeExp.hypothesis}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => void openExperiment(activeExp.id)}
              >
                Refresh
              </button>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => void handleRun(activeExp.id)}
              >
                Run Experiment
              </button>
            </div>
          </div>

          {activeExp.resultsSummary && (
            <div className="grid-3" style={{ margin: '16px 0' }}>
              <div className="card">
                <div className="stat-label">Completion Rate</div>
                <div className="stat-value">
                  {((activeExp.resultsSummary.completionRate || 0) * 100).toFixed(1)}%
                </div>
              </div>
              <div className="card">
                <div className="stat-label">Avg Willingness to Pay</div>
                <div className="stat-value">
                  {((activeExp.resultsSummary.averageWillingnessToPay || 0) * 100).toFixed(0)}%
                </div>
              </div>
              <div className="card">
                <div className="stat-label">Model Version</div>
                <div style={{ fontWeight: 600, marginTop: 8 }}>
                  {activeExp.resultsSummary.modelUsed || activeExp.modelVersion}
                </div>
              </div>
            </div>
          )}

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Synthetic User</th>
                  <th>Variant</th>
                  <th>Completed</th>
                  <th>Decision & Reasoning</th>
                </tr>
              </thead>
              <tbody>
                {activeExp.participants?.map((p: any) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.syntheticUser?.displayName}</strong>
                      <div style={{ fontSize: 12, color: '#64748b' }}>
                        {p.syntheticUser?.simulationCode}
                      </div>
                    </td>
                    <td>{p.assignedVariant || 'Pending'}</td>
                    <td>
                      <span className={`badge ${p.completed ? 'badge-green' : 'badge-amber'}`}>
                        {p.completed ? 'Yes' : 'No'}
                      </span>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {p.outcome ? (
                        <>
                          <strong>{p.outcome.decision}</strong> ({p.outcome.sentiment}) —{' '}
                          {p.outcome.reasoning}
                        </>
                      ) : (
                        'Not yet executed'
                      )}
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
