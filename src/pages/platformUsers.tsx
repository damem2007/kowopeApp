import React from 'react';
import { state } from '../modules/store.ts';
import { hdr } from '../ui/layout.tsx';
import { renderPill } from '../modules/format.tsx';
import { Pagination, paginate } from '../components/Pagination.tsx';
import { render } from '../ui/render.tsx';
import { matchesPlatformUserStatus, platformUserStatus } from '../modules/platformUserStatus.js';
import { closeEllipsisMenu, toggleEllipsisMenu } from '../modules/ellipsisMenus.ts';
import { resendUserVerification, setUserBusinessProfileLimit, setUserSuspended } from '../actions/auth.ts';

function UserRow({ user }: { user: any }) {
  const [editing, setEditing] = React.useState(false);
  const [limit, setLimit] = React.useState(String(user.max_business_profiles_override ?? ''));
  const [saving, setSaving] = React.useState(false);
  const status = platformUserStatus(user);
  const saveLimit = async () => {
    setSaving(true);
    try {
      if (await setUserBusinessProfileLimit(String(user.id), limit)) setEditing(false);
    } finally { setSaving(false); }
  };
  return <tr>
    <td><div className="platform-user-identity"><span className="platform-user-avatar" aria-hidden="true">{String(user.email || '?').charAt(0).toUpperCase()}</span><b>{user.email}</b></div></td>
    <td>{renderPill(status, status === 'Active' ? 'Active' : 'Draft')}</td>
    <td><div className="platform-user-limit">
      <span>{user.max_business_profiles_override ?? 'Default'}</span>
      <button className="btn s sm" type="button" aria-label={`Edit business limit for ${user.email}`} onClick={() => { setLimit(String(user.max_business_profiles_override ?? '')); setEditing(!editing); }}>Edit</button>
      {editing && <div className="platform-user-limit-editor">
        <label>Business limit<input aria-label={`Business profile limit for ${user.email}`} type="number" min="1" max="200" placeholder="Default" value={limit} onChange={event => setLimit(event.currentTarget.value)} autoFocus /></label>
        <small>Leave blank to use the platform default.</small>
        <div><button className="btn s sm" type="button" disabled={saving} onClick={() => setEditing(false)}>Cancel</button><button className="btn sm" type="button" disabled={saving} onClick={() => void saveLimit()}>{saving ? 'Saving…' : 'Save'}</button></div>
      </div>}
    </div></td>
    <td><div className="platform-user-actions">
      <button className="btn s sm" type="button" onClick={() => void resendUserVerification(String(user.id))} disabled={Boolean(user.email_verified_at)}>Resend verification</button>
      <details className="platform-user-menu" open={state.openEllipsisMenu === `user:${user.id}`}><summary aria-label={`More actions for ${user.email}`} onClick={event => { event.preventDefault(); toggleEllipsisMenu(`user:${user.id}`); }}>⋯</summary><div className="platform-user-menu-content"><button type="button" onClick={() => {
        closeEllipsisMenu();
        void setUserSuspended(String(user.id), !user.suspended_at);
      }}>{user.suspended_at ? 'Reactivate' : 'Suspend'}</button></div></details>
    </div></td>
  </tr>;
}

export function platformUsers() {
  if (state.authUserRole !== 'owner') return <>{hdr('Users', 'Owner access is required.', null)}<div className="card"><p className="mut">You do not have permission to manage platform users.</p></div></>;
  const users = state.platformUsers || [];
  const emailQuery = String(state.platformUsersEmailFilter || '').trim().toLowerCase();
  const statusFilter = state.platformUsersStatusFilter || '';
  const filteredUsers = users.filter(user => (!emailQuery || String(user.email || '').toLowerCase().includes(emailQuery)) && matchesPlatformUserStatus(user, statusFilter));
  const userPagination = paginate(filteredUsers, 'platformUsers');
  const tabs = [{ value: '', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }, { value: 'unverified', label: 'Unverified' }];
  return <div className="platform-users-page">
    {hdr('Platform users', 'Manage ordinary users in this Kowope workspace.', null)}
    <div className="platform-users-toolbar">
      <nav className="platform-users-tabs" aria-label="Filter users by status">{tabs.map(tab => <button key={tab.label} type="button" className={statusFilter === tab.value ? 'on' : ''} aria-pressed={statusFilter === tab.value} onClick={() => { state.platformUsersStatusFilter = tab.value; state.platformUsersPage = 1; render(); }}>{tab.label} <span>{users.filter(user => matchesPlatformUserStatus(user, tab.value)).length}</span></button>)}</nav>
      <input aria-label="Search by email" type="search" placeholder="Search by email" value={state.platformUsersEmailFilter || ''} onChange={event => { state.platformUsersEmailFilter = event.currentTarget.value; state.platformUsersPage = 1; render(); }} />
    </div>
    <div className="card platform-users-card"><div className="tbw platform-users-table-wrap">
      <table><thead><tr><th>User</th><th>Status</th><th>Business limit</th><th><span className="platform-users-sr-only">Actions</span></th></tr></thead>
      <tbody>{userPagination.rows.length ? userPagination.rows.map(user => <UserRow key={user.id} user={user} />) : <tr><td colSpan={4} className="platform-users-empty">No users match these filters. {(emailQuery || statusFilter) && <button className="text-action" onClick={() => { state.platformUsersEmailFilter = ''; state.platformUsersStatusFilter = ''; state.platformUsersPage = 1; render(); }}>Clear filters</button>}</td></tr>}</tbody></table>
      <div className="clients-table-footer">
        <span className="mut">Showing {userPagination.rows.length} of {filteredUsers.length} users</span>
        <Pagination paginationKey="platformUsers" {...userPagination} />
      </div>
    </div></div>
  </div>;
}
