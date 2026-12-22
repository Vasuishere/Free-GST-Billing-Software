import { useEffect, useRef, useState } from 'react';
import { Edit3, Eye, EyeOff, Plus, Save, Shield, Trash2, UserCheck, X } from 'lucide-react';
import { APP_SECTIONS, normalizeEmail, sectionMeta } from '../utils/rbac';
import { confirmAction } from './ConfirmModal';
import { toast } from './Toast';

const emptyDraft = {
  id: '',
  name: '',
  email: '',
  password: '',
  permissions: ['dashboard'],
};

/**
 * Admin-only panel in Settings for adding, editing, and removing users with per-section access.
 */
export default function UserAccessSettings({ adminEmail = '' }) {
  const resolvedAdminEmail = normalizeEmail(adminEmail);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ ...emptyDraft });
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingKey, setDeletingKey] = useState('');
  const loadGenRef = useRef(0);
  const mutatingRef = useRef(false);
  const draftSessionRef = useRef(0);
  const busy = saving || Boolean(deletingKey);

  useEffect(() => {
    let active = true;
    const gen = ++loadGenRef.current;
    fetch('/api/auth/users', { credentials: 'include', cache: 'no-store' })
      .then((res) => res.json().catch(() => null).then((data) => ({ res, data })))
      .then(({ res, data }) => {
        if (!active || gen !== loadGenRef.current || mutatingRef.current) return;
        if (!res.ok || !data?.success) {
          setError(data?.error || `Could not load user list (HTTP ${res.status})`);
          return;
        }
        setError('');
        setUsers(Array.isArray(data.users) ? data.users : []);
      })
      .catch((err) => {
        if (active && gen === loadGenRef.current && !mutatingRef.current) {
          setError(err?.message || 'Could not load users.');
        }
      })
      .finally(() => {
        if (active && gen === loadGenRef.current) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const openAdd = () => {
    if (busy) return;
    draftSessionRef.current += 1;
    setDraft({ ...emptyDraft, permissions: ['dashboard'] });
    setShowPassword(false);
    setEditing(true);
  };

  const openEdit = (user) => {
    if (busy) return;
    draftSessionRef.current += 1;
    setDraft({
      id: user.id || user.email,
      name: user.name || '',
      email: user.email || '',
      password: '',
      permissions: Array.isArray(user.permissions) ? [...user.permissions] : [],
    });
    setShowPassword(false);
    setEditing(true);
  };

  const closeForm = () => {
    draftSessionRef.current += 1;
    setEditing(false);
    setDraft({ ...emptyDraft });
    setShowPassword(false);
  };

  const togglePermission = (sectionId) => {
    setDraft((prev) => {
      const has = prev.permissions.includes(sectionId);
      return {
        ...prev,
        permissions: has
          ? prev.permissions.filter((id) => id !== sectionId)
          : [...prev.permissions, sectionId],
      };
    });
  };

  const selectAllPermissions = (selectAll) => {
    setDraft((prev) => ({
      ...prev,
      permissions: selectAll ? APP_SECTIONS.map((s) => s.id) : [],
    }));
  };

  const handleSaveUser = async (e) => {
    e.preventDefault();
    if (saving || mutatingRef.current) return;
    const cleanEmail = String(draft.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      toast('Please enter a valid user email address.', 'warning');
      return;
    }
    if (resolvedAdminEmail && cleanEmail === resolvedAdminEmail) {
      toast(`${resolvedAdminEmail} is the main administrator and always has full access.`, 'warning');
      return;
    }
    if (!draft.id && draft.password.length < 6) {
      toast('Password must be at least 6 characters for a new user.', 'warning');
      return;
    }
    if (draft.id && draft.password && draft.password.length < 6) {
      toast('New password must be at least 6 characters.', 'warning');
      return;
    }
    if (draft.permissions.length === 0) {
      toast('Select at least one permitted section for this user.', 'warning');
      return;
    }
    const submitSession = draftSessionRef.current;
    mutatingRef.current = true;
    loadGenRef.current += 1;
    setSaving(true);
    try {
      const res = await fetch('/api/auth/users', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(draft.id ? { id: draft.id } : {}),
          name: draft.name.trim(),
          email: cleanEmail,
          ...(draft.password ? { password: draft.password } : {}),
          permissions: draft.permissions,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Failed to save user (HTTP ${res.status})`);
      }
      loadGenRef.current += 1;
      setLoading(false);
      setError('');
      setUsers(Array.isArray(data.users) ? data.users : []);
      toast(draft.id ? `Updated access for ${cleanEmail}` : `Added user ${cleanEmail}`, 'success');
      if (draftSessionRef.current === submitSession) closeForm();
    } catch (err) {
      toast(err?.message || 'Could not save user', 'error');
    } finally {
      mutatingRef.current = false;
      setSaving(false);
    }
  };

  const handleDeleteUser = async (user) => {
    if (mutatingRef.current || saving || deletingKey) return;
    const ok = await confirmAction({
      title: `Remove access for ${user.email}?`,
      message: 'This user will no longer be able to sign in or view any sections.',
      confirmLabel: 'Remove User',
      tone: 'danger',
    });
    if (!ok || mutatingRef.current || saving) return;
    const targetKey = user.id || user.email;
    const query = user.id
      ? `id=${encodeURIComponent(user.id)}`
      : `email=${encodeURIComponent(user.email)}`;
    mutatingRef.current = true;
    loadGenRef.current += 1;
    setDeletingKey(targetKey);
    try {
      const res = await fetch(`/api/auth/users?${query}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || `Failed to delete user (HTTP ${res.status})`);
      }
      loadGenRef.current += 1;
      setLoading(false);
      setError('');
      setUsers(Array.isArray(data.users) ? data.users : []);
      if (editing && draft.id && (draft.id === user.id || normalizeEmail(draft.email) === normalizeEmail(user.email))) {
        closeForm();
      }
      toast(`Removed ${user.email}`, 'success');
    } catch (err) {
      toast(err?.message || 'Could not remove user', 'error');
    } finally {
      mutatingRef.current = false;
      setDeletingKey('');
    }
  };

  return (
    <div id="section-users" className="glass-panel p-6 mb-6" style={{ order: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <div>
          <h3 className="section-title" style={{ marginBottom: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Shield size={18} /> User Access &amp; Roles
          </h3>
          <p className="save-note" style={{ marginBottom: 0 }}>
            Add team members with an email and password, and choose which sections each user is allowed to access.
            Only <strong>{resolvedAdminEmail || 'the primary administrator'}</strong> has full access and controls user rights.
          </p>
        </div>
        {!editing && (
          <button type="button" className="btn btn-primary" onClick={openAdd} disabled={busy}>
            <Plus size={16} /> Add User
          </button>
        )}
      </div>

      <div className="notice notice-info" style={{ marginBottom: '1rem', fontSize: '0.84rem' }}>
        <UserCheck size={16} style={{ flexShrink: 0 }} />
        <span>
          <strong>Main Administrator:</strong> {resolvedAdminEmail || 'Primary administrator'} — Full access to all pages and user management.
        </span>
      </div>

      {editing && (
        <form onSubmit={handleSaveUser} style={{
          border: '1px solid var(--border)',
          borderRadius: 10,
          padding: '1rem',
          marginBottom: '1.25rem',
          background: 'var(--bg-secondary)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
            <strong style={{ fontSize: '0.95rem' }}>{draft.id ? 'Edit User Access' : 'Add New User'}</strong>
            <button type="button" className="icon-btn" onClick={closeForm} disabled={busy} aria-label="Close user form">
              <X size={16} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="form-group">
              <label className="form-label" htmlFor="rbac-user-email">User Email *</label>
              <input
                id="rbac-user-email"
                type="email"
                className="form-input"
                value={draft.email}
                onChange={(e) => setDraft((prev) => ({ ...prev, email: e.target.value }))}
                placeholder="staff@company.com"
                disabled={Boolean(draft.id) || busy}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="rbac-user-name">Display Name (optional)</label>
              <input
                id="rbac-user-name"
                type="text"
                className="form-input"
                value={draft.name}
                onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="e.g. Store Manager"
                maxLength={80}
                disabled={busy}
              />
            </div>
            <div className="form-group" style={{ gridColumn: 'span 2' }}>
              <label className="form-label" htmlFor="rbac-user-password">
                {draft.id ? 'New Password (leave blank to keep existing password)' : 'Password * (min 6 characters)'}
              </label>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <input
                  id="rbac-user-password"
                  type={showPassword ? 'text' : 'password'}
                  className="form-input"
                  value={draft.password}
                  onChange={(e) => setDraft((prev) => ({ ...prev, password: e.target.value }))}
                  placeholder={draft.id ? 'Leave blank to keep unchanged' : 'Enter login password'}
                  autoComplete="new-password"
                  disabled={busy}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowPassword((v) => !v)}
                  disabled={busy}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
          </div>

          <div style={{ marginTop: '0.85rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
              <span className="form-label" style={{ margin: 0 }}>Permitted Sections *</span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => selectAllPermissions(true)} disabled={busy}>
                  Select all
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => selectAllPermissions(false)} disabled={busy}>
                  Clear all
                </button>
              </div>
            </div>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
              gap: '0.5rem',
            }}>
              {APP_SECTIONS.map((sec) => {
                const checked = draft.permissions.includes(sec.id);
                return (
                  <label
                    key={sec.id}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '0.55rem',
                      padding: '0.55rem 0.65rem',
                      borderRadius: 8,
                      border: `1px solid ${checked ? 'var(--primary)' : 'var(--border)'}`,
                      background: checked ? 'rgba(var(--primary-rgb), 0.08)' : 'var(--card-bg)',
                      cursor: busy ? 'not-allowed' : 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePermission(sec.id)}
                      disabled={busy}
                      style={{ marginTop: 3, width: 15, height: 15, accentColor: 'var(--primary)' }}
                    />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: '0.84rem', fontWeight: 600 }}>{sec.label}</span>
                      <span className="text-muted" style={{ display: 'block', fontSize: '0.72rem', lineHeight: 1.35 }}>
                        {sec.description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex gap-2 justify-end mt-4">
            <button type="button" className="btn btn-secondary" onClick={closeForm} disabled={saving}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={15} /> {saving ? 'Saving…' : (draft.id ? 'Update User' : 'Save User')}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="notice notice-danger" style={{ marginBottom: '0.75rem' }}>
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-muted" style={{ fontSize: '0.86rem' }}>Loading users…</p>
      ) : users.length === 0 ? (
        <p className="text-muted" style={{ fontSize: '0.86rem', margin: 0 }}>
          No additional users added yet. Click <strong>Add User</strong> above to create a login with restricted section access.
        </p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Permitted Sections</th>
                <th className="col-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id || user.email}>
                  <td>
                    <div className="font-medium">{user.name || user.email}</div>
                    {user.name && <div className="text-muted" style={{ fontSize: '0.76rem' }}>{user.email}</div>}
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                      {(user.permissions || []).length ? (
                        user.permissions.map((perm) => (
                          <span key={perm} className="badge" style={{ background: 'rgba(var(--primary-rgb), 0.12)', color: 'var(--primary)' }}>
                            {sectionMeta(perm)?.label || perm}
                          </span>
                        ))
                      ) : (
                        <span className="text-muted" style={{ fontSize: '0.78rem' }}>No sections assigned</span>
                      )}
                    </div>
                  </td>
                  <td className="col-center">
                    <div className="table-actions" style={{ justifyContent: 'center', gap: '0.35rem' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => openEdit(user)}
                        disabled={busy}
                        title={`Edit access for ${user.email}`}
                        aria-label={`Edit ${user.email}`}
                      >
                        <Edit3 size={14} /> Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }}
                        onClick={() => handleDeleteUser(user)}
                        disabled={busy}
                        title={`Remove ${user.email}`}
                        aria-label={`Remove ${user.email}`}
                      >
                        <Trash2 size={14} /> Remove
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
  );
}
