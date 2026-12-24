import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';

export function ProjectsPage() {
  const { projects, activeProjectId, setActiveProjectId, refreshProjects } = useAuth();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [projectDetail, setProjectDetail] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Sub-forms
  const [prodName, setProdName] = useState('');
  const [prodDesc, setProdDesc] = useState('');
  const [objTitle, setObjTitle] = useState('');
  const [objDesc, setObjDesc] = useState('');
  const [segName, setSegName] = useState('');
  const [segDesc, setSegDesc] = useState('');

  const loadDetail = async (id: string) => {
    try {
      const res = await apiRequest<{ project: any }>(`/projects/${id}`);
      setProjectDetail(res.project);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    if (activeProjectId) void loadDetail(activeProjectId);
  }, [activeProjectId]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      const res = await apiRequest<{ project: any }>('/projects', {
        method: 'POST',
        body: JSON.stringify({ name, description, targetAudience, websiteUrl }),
      });
      setName('');
      setDescription('');
      setTargetAudience('');
      setWebsiteUrl('');
      await refreshProjects();
      setActiveProjectId(res.project.id);
      setSuccess(`Project "${res.project.name}" created.`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    try {
      await apiRequest(`/projects/${activeProjectId}/products`, {
        method: 'POST',
        body: JSON.stringify({ name: prodName, description: prodDesc }),
      });
      setProdName('');
      setProdDesc('');
      await loadDetail(activeProjectId);
      setSuccess('Product added.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAddObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    try {
      await apiRequest(`/projects/${activeProjectId}/objectives`, {
        method: 'POST',
        body: JSON.stringify({ title: objTitle, description: objDesc }),
      });
      setObjTitle('');
      setObjDesc('');
      await loadDetail(activeProjectId);
      setSuccess('Research objective added.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAddSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    try {
      await apiRequest(`/projects/${activeProjectId}/segments`, {
        method: 'POST',
        body: JSON.stringify({ name: segName, description: segDesc }),
      });
      setSegName('');
      setSegDesc('');
      await loadDetail(activeProjectId);
      setSuccess('Customer segment added.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!activeProjectId || !e.target.files?.[0]) return;
    const form = new FormData();
    form.append('file', e.target.files[0]);
    try {
      await apiRequest(`/projects/${activeProjectId}/documents`, {
        method: 'POST',
        body: form,
      });
      await loadDetail(activeProjectId);
      setSuccess('Document uploaded and sanitized.');
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleArchiveToggle = async (proj: any) => {
    const nextStatus = proj.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
    try {
      await apiRequest(`/projects/${proj.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      await refreshProjects();
      if (activeProjectId === proj.id) await loadDetail(proj.id);
      setSuccess(`Project ${nextStatus === 'ARCHIVED' ? 'archived' : 'restored'}.`);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeleteSubItem = async (kind: 'products' | 'objectives' | 'documents', itemId: string) => {
    if (!activeProjectId) return;
    try {
      await apiRequest(`/projects/${activeProjectId}/${kind}/${itemId}`, { method: 'DELETE' });
      await loadDetail(activeProjectId);
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Research Projects</h1>
          <p className="page-subtitle">
            Manage product context, research objectives, customer segments, and uploaded documents.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="card">
          <h3 className="card-title">Create Research Project</h3>
          <form onSubmit={handleCreateProject}>
            <div className="form-group">
              <label className="form-label">Project Name</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="form-group">
              <label className="form-label">Product / Research Description</label>
              <textarea
                className="textarea"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Target Audience</label>
              <input
                className="input"
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                placeholder="e.g., B2B SaaS product managers, SMB founders"
              />
            </div>
            <div className="form-group">
              <label className="form-label">Website URL (optional)</label>
              <input
                className="input"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://example.com"
              />
            </div>
            <button className="btn btn-primary">Create Project</button>
          </form>
        </div>

        <div className="card">
          <h3 className="card-title">Existing Projects ({projects.length})</h3>
          {projects.length === 0 ? (
            <div className="empty-state">No projects created yet.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Status</th>
                    <th>Users</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {projects.map((p) => (
                    <tr key={p.id}>
                      <td><strong>{p.name}</strong></td>
                      <td><span className="badge badge-green">{p.status}</span></td>
                      <td>{p._count?.syntheticUsers ?? 0}</td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setActiveProjectId(p.id)}
                          >
                            {p.id === activeProjectId ? 'Active' : 'Select'}
                          </button>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => void handleArchiveToggle(p)}
                          >
                            {p.status === 'ACTIVE' ? 'Archive' : 'Restore'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {projectDetail && (
        <div className="grid-2">
          <div className="card">
            <h3 className="card-title">Products ({projectDetail.products?.length || 0})</h3>
            <form onSubmit={handleAddProduct} style={{ marginBottom: 14 }}>
              <div className="form-group">
                <input
                  className="input"
                  placeholder="Product Name"
                  value={prodName}
                  onChange={(e) => setProdName(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <textarea
                  className="textarea"
                  rows={2}
                  placeholder="Product description, pricing, value prop"
                  value={prodDesc}
                  onChange={(e) => setProdDesc(e.target.value)}
                  required
                />
              </div>
              <button className="btn btn-secondary btn-sm">Add Product</button>
            </form>
            {projectDetail.products?.map((prod: any) => (
              <div key={prod.id} style={{ padding: '8px 0', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8 }}>
                <div>
                  <strong>{prod.name}</strong>
                  <div style={{ fontSize: 12, color: '#475569' }}>{prod.description}</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => void handleDeleteSubItem('products', prod.id)}>Delete</button>
              </div>
            ))}
          </div>

          <div className="card">
            <h3 className="card-title">Research Objectives ({projectDetail.objectives?.length || 0})</h3>
            <form onSubmit={handleAddObjective} style={{ marginBottom: 14 }}>
              <div className="form-group">
                <input
                  className="input"
                  placeholder="Objective title"
                  value={objTitle}
                  onChange={(e) => setObjTitle(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <textarea
                  className="textarea"
                  rows={2}
                  placeholder="What do you want to learn?"
                  value={objDesc}
                  onChange={(e) => setObjDesc(e.target.value)}
                  required
                />
              </div>
              <button className="btn btn-secondary btn-sm">Add Objective</button>
            </form>
            {projectDetail.objectives?.map((o: any) => (
              <div key={o.id} style={{ padding: '8px 0', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 8 }}>
                <div>
                  <strong>{o.title}</strong>
                  <div style={{ fontSize: 12, color: '#475569' }}>{o.description}</div>
                </div>
                <button className="btn btn-secondary btn-sm" onClick={() => void handleDeleteSubItem('objectives', o.id)}>Delete</button>
              </div>
            ))}
          </div>

          <div className="card">
            <h3 className="card-title">Customer Segments ({projectDetail.segments?.length || 0})</h3>
            <form onSubmit={handleAddSegment} style={{ marginBottom: 14 }}>
              <div className="form-group">
                <input
                  className="input"
                  placeholder="Segment name (e.g., Price-Sensitive SMBs)"
                  value={segName}
                  onChange={(e) => setSegName(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <textarea
                  className="textarea"
                  rows={2}
                  placeholder="Segment characteristics"
                  value={segDesc}
                  onChange={(e) => setSegDesc(e.target.value)}
                  required
                />
              </div>
              <button className="btn btn-secondary btn-sm">Add Segment</button>
            </form>
            {projectDetail.segments?.map((s: any) => (
              <div key={s.id} style={{ padding: '8px 0', borderTop: '1px solid #e2e8f0' }}>
                <strong>{s.name}</strong> ({s._count?.syntheticUsers ?? 0} users)
                <div style={{ fontSize: 12, color: '#475569' }}>{s.description}</div>
              </div>
            ))}
          </div>

          <div className="card">
            <h3 className="card-title">Uploaded Documents ({projectDetail.documents?.length || 0})</h3>
            <p style={{ fontSize: 12, color: '#64748b' }}>
              Supports PDF, DOCX, CSV, Excel, TXT, and Images. Content is sanitized against prompt injection.
            </p>
            <input type="file" onChange={handleFileUpload} style={{ marginBottom: 12 }} />
            {projectDetail.documents?.map((d: any) => (
              <div key={d.id} style={{ padding: '8px 0', borderTop: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong>{d.fileName}</strong>{' '}
                    <span className="badge badge-green">Sanitized</span>
                    <span style={{ fontSize: 12, color: '#64748b', marginLeft: 8 }}>
                      {(d.fileSize / 1024).toFixed(1)} KB
                    </span>
                  </div>
                  <button className="btn btn-secondary btn-sm" onClick={() => void handleDeleteSubItem('documents', d.id)}>Delete</button>
                </div>
                {d.extractedText && (
                  <div style={{ fontSize: 11, color: '#475569', marginTop: 4, maxHeight: 60, overflow: 'hidden' }}>
                    {d.extractedText.slice(0, 220)}{d.extractedText.length > 220 ? '...' : ''}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
