import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

export function InsightsPage() {
  const { activeProjectId } = useAuth();
  const [findings, setFindings] = useState<any[]>([]);
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [biasReport, setBiasReport] = useState<any>(null);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadInsights = async () => {
    if (!activeProjectId) return;
    try {
      const res = await apiRequest<{ findings: any[]; recommendations: any[] }>(
        `/projects/${activeProjectId}/insights`
      );
      setFindings(res.findings);
      setRecommendations(res.recommendations);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    setBiasReport(null);
    void loadInsights();
  }, [activeProjectId]);

  const handleGenerate = async () => {
    if (!activeProjectId) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await apiRequest<{
        findings: any[];
        recommendations: any[];
        biasReport: any;
      }>(`/projects/${activeProjectId}/insights/generate`, { method: 'POST' });
      setBiasReport(res.biasReport);
      await loadInsights();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setGenerating(false);
    }
  };

  if (!activeProjectId) return <div className="empty-state">Select a research project first.</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Insights & Recommendations</h1>
          <p className="page-subtitle">
            Evidence-traceable product recommendations, uncertainty disclosures, and cohort bias detection.
          </p>
        </div>
        <button className="btn btn-primary" onClick={handleGenerate} disabled={generating}>
          {generating ? 'Synthesizing Insights...' : 'Generate Insights & Bias Audit'}
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {biasReport && (
        <div className="card" style={{ marginBottom: 20 }}>
          <h3 className="card-title">Bias & Representation Gap Audit</h3>
          <p style={{ margin: '0 0 8px' }}>
            <strong>Behavioral Diversity Score:</strong> {biasReport.behavioral_diversity_score} ·{' '}
            <strong>Demographic Skew:</strong> {biasReport.demographic_skew}
          </p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {(biasReport.representation_gaps || []).map((g: string, i: number) => (
              <li key={i}>{g}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">Research Findings ({findings.length})</h3>
          {findings.length === 0 ? (
            <div className="empty-state">No findings generated yet.</div>
          ) : (
            findings.map((f) => (
              <div key={f.id} style={{ padding: '10px 0', borderBottom: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{f.title}</strong>
                  <span className="badge badge-amber">{f.severity}</span>
                </div>
                <p style={{ margin: '6px 0', fontSize: 13 }}>{f.description}</p>
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  Confidence: {(f.confidence * 100).toFixed(0)}%
                </div>
              </div>
            ))
          )}
        </div>

        <div className="card">
          <h3 className="card-title">AI Recommendations ({recommendations.length})</h3>
          {recommendations.length === 0 ? (
            <div className="empty-state">No recommendations generated yet.</div>
          ) : (
            recommendations.map((r) => (
              <div key={r.id} style={{ padding: '12px 0', borderBottom: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{r.identifiedProblem}</strong>
                  <span className="badge badge-blue">{r.confidenceLevel} confidence</span>
                </div>
                <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                  <strong>Segment:</strong> {r.relevantSegment}
                </div>
                <p style={{ margin: '6px 0', fontSize: 13 }}>
                  <strong>Suggested Improvement:</strong> {r.suggestedImprovement}
                </p>
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  <strong>Uncertainty:</strong> {r.uncertaintyNotes}
                </div>
                <div style={{ fontSize: 12, color: '#2563eb', marginTop: 4 }}>
                  <strong>Next Experiment:</strong> {r.followUpExperiment}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
