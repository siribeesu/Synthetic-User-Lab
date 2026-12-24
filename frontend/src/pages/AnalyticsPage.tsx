import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

const PIE_COLORS = ['#059669', '#64748b', '#dc2626', '#d97706'];

export function AnalyticsPage() {
  const { activeProjectId } = useAuth();
  const [analytics, setAnalytics] = useState<any>(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = async () => {
    if (!activeProjectId) return;
    const params = new URLSearchParams();
    if (fromDate) params.set('from', fromDate);
    if (toDate) params.set('to', toDate);
    const qs = params.toString() ? `?${params.toString()}` : '';
    try {
      const res = await apiRequest<{ analytics: any }>(
        `/projects/${activeProjectId}/analytics${qs}`
      );
      setAnalytics(res.analytics);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    void loadAnalytics();
  }, [activeProjectId]);

  if (!activeProjectId) return <div className="empty-state">Select a research project first.</div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Research Analytics</h1>
          <p className="page-subtitle">
            All metrics and charts are computed directly from stored experiments, interviews, and simulations.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            type="date"
            className="input"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            aria-label="From date"
          />
          <input
            type="date"
            className="input"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            aria-label="To date"
          />
          <button className="btn btn-secondary" onClick={() => void loadAnalytics()}>
            Apply Filter
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {analytics && (
        <>
          <div className="grid-4" style={{ marginBottom: 20 }}>
            <div className="card">
              <div className="stat-label">Total Synthetic Users</div>
              <div className="stat-value">{analytics.totals.syntheticUsers}</div>
            </div>
            <div className="card">
              <div className="stat-label">Completed Experiments</div>
              <div className="stat-value">{analytics.totals.completedExperiments}</div>
            </div>
            <div className="card">
              <div className="stat-label">Task Completion Rate</div>
              <div className="stat-value">{(analytics.taskCompletionRate * 100).toFixed(1)}%</div>
            </div>
            <div className="card">
              <div className="stat-label">Simulated Abandonment</div>
              <div className="stat-value">{(analytics.abandonmentRate * 100).toFixed(1)}%</div>
            </div>
          </div>

          <div className="grid-2" style={{ marginBottom: 20 }}>
            <div className="card">
              <h3 className="card-title">Sentiment Distribution</h3>
              <div style={{ width: '100%', height: 260 }}>
                <ResponsiveContainer>
                  <PieChart>
                    <Pie
                      data={analytics.sentimentDistribution}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={90}
                      label
                    >
                      {analytics.sentimentDistribution.map((_: any, idx: number) => (
                        <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card">
              <h3 className="card-title">Common Pain Points</h3>
              {analytics.commonPainPoints.length === 0 ? (
                <div className="empty-state">No pain points recorded yet.</div>
              ) : (
                <div style={{ width: '100%', height: 260 }}>
                  <ResponsiveContainer>
                    <BarChart data={analytics.commonPainPoints}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          <div className="grid-2" style={{ marginBottom: 20 }}>
            <div className="card">
              <h3 className="card-title">Pricing Sensitivity (WTP Buckets)</h3>
              <div style={{ width: '100%', height: 240 }}>
                <ResponsiveContainer>
                  <BarChart data={analytics.pricingSensitivity || []}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#d97706" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="card">
              <h3 className="card-title">Customer Preference Distribution</h3>
              <div style={{ width: '100%', height: 240 }}>
                <ResponsiveContainer>
                  <BarChart data={analytics.preferenceDistribution || []}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="decision" />
                    <YAxis allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#2563eb" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <h3 className="card-title">Segment Comparisons</h3>
              {analytics.segmentComparison.length === 0 ? (
                <div className="empty-state">No segments configured.</div>
              ) : (
                <div style={{ width: '100%', height: 240 }}>
                  <ResponsiveContainer>
                    <BarChart data={analytics.segmentComparison}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="segment" />
                      <YAxis />
                      <Tooltip />
                      <Bar dataKey="userCount" fill="#059669" name="Users" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="card">
              <h3 className="card-title">Experiment Comparisons</h3>
              {analytics.experimentComparison.length === 0 ? (
                <div className="empty-state">Complete an experiment to compare results.</div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Experiment</th>
                        <th>Type</th>
                        <th>Completion</th>
                        <th>Avg WTP</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.experimentComparison.map((e: any) => (
                        <tr key={e.id}>
                          <td><strong>{e.name}</strong></td>
                          <td>{e.type}</td>
                          <td>{(e.completionRate * 100).toFixed(0)}%</td>
                          <td>{(e.averageWillingnessToPay * 100).toFixed(0)}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
