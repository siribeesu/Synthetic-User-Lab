import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

const REGISTERED_AGENTS = [
  { name: 'UserGenerationAgent', role: 'Creates diverse synthetic user profiles' },
  { name: 'ResearchPlanningAgent', role: 'Converts research objectives into experiment plans' },
  { name: 'InterviewerAgent', role: 'Conducts adaptive qualitative interviews' },
  { name: 'SimulationAgent', role: 'Coordinates Playwright browser-based interactions' },
  { name: 'BehaviourAnalysisAgent', role: 'Analyzes decisions and user journeys' },
  { name: 'SentimentAnalysisAgent', role: 'Identifies expressed sentiment and recurring themes' },
  { name: 'BiasDetectionAgent', role: 'Detects demographic and behavioural representation gaps' },
  { name: 'RecommendationAgent', role: 'Generates evidence-based product recommendations' },
  { name: 'ReportGenerationAgent', role: 'Creates structured research reports' },
];

export function AgentsPage() {
  const { activeProjectId } = useAuth();
  const [executions, setExecutions] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeProjectId) return;
    apiRequest<{ executions: any[] }>(`/projects/${activeProjectId}/agents/executions`)
      .then((res) => setExecutions(res.executions))
      .catch((err) => setError(err.message));
  }, [activeProjectId]);

  if (!activeProjectId) return <div className="empty-state">Select a research project first.</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Agent Control Center</h1>
          <p className="page-subtitle">
            Monitor LangGraph multi-agent orchestration, execution latency, model provenance, and human-approval gates.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <div className="grid-3" style={{ marginBottom: 20 }}>
        {REGISTERED_AGENTS.map((ag) => {
          const runs = executions.filter((e) => e.agentName === ag.name);
          return (
            <div key={ag.name} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 13 }}>{ag.name}</strong>
                <span className="badge badge-blue">{runs.length} runs</span>
              </div>
              <p style={{ fontSize: 12, color: '#64748b', margin: '6px 0 0' }}>{ag.role}</p>
            </div>
          );
        })}
      </div>

      <div className="card">
        <h3 className="card-title">Execution Logs ({executions.length})</h3>
        {executions.length === 0 ? (
          <div className="empty-state">No agent executions recorded for this project yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Status</th>
                  <th>Model</th>
                  <th>Latency</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {executions.map((ex) => (
                  <tr key={ex.id}>
                    <td><strong>{ex.agentName}</strong></td>
                    <td>
                      <span
                        className={`badge ${
                          ex.status === 'COMPLETED'
                            ? 'badge-green'
                            : ex.status === 'FAILED'
                            ? 'badge-red'
                            : 'badge-amber'
                        }`}
                      >
                        {ex.status}
                      </span>
                    </td>
                    <td>
                      {ex.modelUsed || 'N/A'}{' '}
                      {ex.isMock && <span className="badge badge-amber">Mock</span>}
                    </td>
                    <td>{ex.latencyMs ? `${ex.latencyMs} ms` : '—'}</td>
                    <td style={{ fontSize: 12, color: '#64748b' }}>
                      {new Date(ex.createdAt).toLocaleString()}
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
