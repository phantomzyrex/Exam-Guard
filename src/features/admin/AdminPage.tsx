import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Users,
  Layers,
  ShieldCheck,
  Settings,
  BarChart3,
  Plus,
  Upload,
  Trash2,
  UserPlus,
  UserMinus,
  RefreshCw,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Button, Input, Select, Surface, Modal, Textarea, EmptyState, SkeletonRows } from '../../components/ui/Primitives';
import { api } from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { useUiStore } from '../../store/uiStore';
import type { PublicUser, SystemSettings, UserRole } from '../../shared/types';
import { cn } from '../../lib/cn';

interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entity: string;
  entityId: string;
  after?: Record<string, unknown>;
  createdAt: string;
}

type AdminTab = 'OVERVIEW' | 'USERS' | 'BATCHES' | 'AUDIT' | 'SETTINGS';

interface BatchWithMembers {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  memberCount: number;
  members: PublicUser[];
}

interface AdminAnalyticsData {
  totalUsers: number;
  totalBatches: number;
  totalQuestions: number;
  totalExams: number;
  activeExamsCount: number;
  concurrentAttemptsCount: number;
  totalAttempts: number;
  totalProctorEvents: number;
  totalSnapshots: number;
  storageBytes: number;
  retentionDays: number;
  roleBreakdown: Array<{ role: string; count: number }>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminPage({ batchesOnly = false }: { batchesOnly?: boolean }) {
  const { user } = useAuthStore();
  const addToast = useUiStore((s) => s.addToast);
  const pushToast = (kind: 'success' | 'error' | 'info', message: string) =>
    addToast({ title: message, variant: kind === 'error' ? 'danger' : kind === 'success' ? 'success' : 'default' });
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<AdminTab>(batchesOnly ? 'BATCHES' : 'OVERVIEW');
  const isAdmin = user?.role === 'ADMIN';

  // Filters
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditEntityFilter, setAuditEntityFilter] = useState('');
  const [auditActorFilter, setAuditActorFilter] = useState('');

  // Modals
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [importCsvOpen, setImportCsvOpen] = useState(false);
  const [createBatchOpen, setCreateBatchOpen] = useState(false);
  const [manageBatchId, setManageBatchId] = useState<string | null>(null);

  // Create user form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('STUDENT');
  const [newPassword, setNewPassword] = useState('Welcome@1234');
  const [newMustChange, setNewMustChange] = useState(true);
  const [newBatchId, setNewBatchId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Bulk CSV form
  const [csvText, setCsvText] = useState(
    'name,email,role,batch\nAanya Verma,aanya.verma@examguard.edu,STUDENT,CSE-A 2026\nRohan Iyer,rohan.iyer@examguard.edu,STUDENT,CSE-B 2026'
  );

  // Create batch form
  const [batchName, setBatchName] = useState('');
  const [batchDesc, setBatchDesc] = useState('');
  const [selectedStudentToAdd, setSelectedStudentToAdd] = useState('');

  // Queries
  const analyticsQuery = useQuery({
    queryKey: ['admin-analytics'],
    queryFn: () => api.get<AdminAnalyticsData>('/api/admin/analytics'),
    enabled: isAdmin && !batchesOnly && tab === 'OVERVIEW',
  });

  const usersQuery = useQuery({
    queryKey: ['admin-users', roleFilter, userSearch],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (roleFilter) qs.set('role', roleFilter);
      if (userSearch.trim()) qs.set('search', userSearch.trim());
      return api.get<{ users: PublicUser[] }>(`/api/users?${qs.toString()}`);
    },
    enabled: tab === 'USERS' || tab === 'BATCHES' || batchesOnly,
  });

  const batchesQuery = useQuery({
    queryKey: ['admin-batches'],
    queryFn: () => api.get<{ batches: BatchWithMembers[] }>('/api/batches'),
    enabled: tab === 'BATCHES' || tab === 'USERS' || batchesOnly,
  });

  const auditQuery = useQuery({
    queryKey: ['admin-audit', auditActionFilter, auditEntityFilter, auditActorFilter],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (auditActionFilter.trim()) qs.set('action', auditActionFilter.trim());
      if (auditEntityFilter.trim()) qs.set('entity', auditEntityFilter.trim());
      if (auditActorFilter.trim()) qs.set('actor', auditActorFilter.trim());
      return api.get<{ auditLogs: AuditLogEntry[] }>(`/api/audit-logs?${qs.toString()}`);
    },
    enabled: isAdmin && !batchesOnly && tab === 'AUDIT',
  });

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => api.get<{ settings: SystemSettings }>('/api/settings'),
    enabled: isAdmin && !batchesOnly && tab === 'SETTINGS',
  });

  const [settingsDraft, setSettingsDraft] = useState<SystemSettings | null>(null);
  const currentSettings = settingsDraft ?? settingsQuery.data?.settings ?? null;

  const studentsList = useMemo(
    () => (usersQuery.data?.users ?? []).filter((u) => u.role === 'STUDENT'),
    [usersQuery.data?.users]
  );

  const managedBatch = useMemo(
    () => (batchesQuery.data?.batches ?? []).find((b) => b.id === manageBatchId) ?? null,
    [batchesQuery.data?.batches, manageBatchId]
  );

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/api/users', {
        name: newName.trim(),
        email: newEmail.trim(),
        role: newRole,
        password: newPassword,
        mustChangePassword: newMustChange,
        batchIds: newBatchId ? [newBatchId] : [],
      });
      pushToast('success', 'User created successfully.');
      setCreateUserOpen(false);
      setNewName('');
      setNewEmail('');
      setNewBatchId('');
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-batches'] });
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] });
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.post<{ created: number; skipped: string[] }>('/api/users/import', { csv: csvText });
      pushToast(
        'success',
        `Imported ${res.created} user${res.created === 1 ? '' : 's'}${res.skipped.length ? ` (${res.skipped.length} skipped)` : ''}.`
      );
      setImportCsvOpen(false);
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-batches'] });
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] });
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleUserActive = async (target: PublicUser) => {
    try {
      await api.patch(`/api/users/${target.id}`, { isActive: !target.isActive });
      pushToast('info', `${target.name} ${target.isActive ? 'deactivated' : 'activated'}.`);
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Could not update user.');
    }
  };

  const handleDeleteUser = async (target: PublicUser) => {
    try {
      await api.delete(`/api/users/${target.id}`);
      pushToast('success', `Deleted ${target.name}.`);
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-batches'] });
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] });
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Could not delete user.');
    }
  };

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/api/batches', { name: batchName.trim(), description: batchDesc.trim() || undefined });
      pushToast('success', 'Batch created.');
      setCreateBatchOpen(false);
      setBatchName('');
      setBatchDesc('');
      queryClient.invalidateQueries({ queryKey: ['admin-batches'] });
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] });
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to create batch.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddMemberToBatch = async () => {
    if (!managedBatch || !selectedStudentToAdd) return;
    try {
      await api.post(`/api/batches/${managedBatch.id}/members`, { userId: selectedStudentToAdd });
      pushToast('success', 'Student added to batch.');
      setSelectedStudentToAdd('');
      queryClient.invalidateQueries({ queryKey: ['admin-batches'] });
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to add student.');
    }
  };

  const handleRemoveMemberFromBatch = async (batchId: string, userId: string) => {
    try {
      await api.delete(`/api/batches/${batchId}/members/${userId}`);
      pushToast('info', 'Student removed from batch.');
      queryClient.invalidateQueries({ queryKey: ['admin-batches'] });
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to remove student.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSettings) return;
    setSubmitting(true);
    try {
      const res = await api.put<{ settings: SystemSettings }>('/api/settings', currentSettings);
      setSettingsDraft(res.settings);
      pushToast('success', 'System settings saved.');
      queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRunRetentionCleanup = async () => {
    try {
      const res = await api.post<{ deletedSnapshots: number; prunedEvents: number }>('/api/admin/retention/run', {
        days: currentSettings?.retentionDays,
      });
      pushToast(
        'success',
        `Retention cleanup complete: ${res.deletedSnapshots} snapshots deleted, ${res.prunedEvents} events pruned.`
      );
      queryClient.invalidateQueries({ queryKey: ['admin-analytics'] });
    } catch (err: unknown) {
      pushToast('error', err instanceof Error ? err.message : 'Retention cleanup failed.');
    }
  };

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = batchesOnly
    ? [{ id: 'BATCHES', label: 'Batches & Cohorts', icon: Layers }]
    : [
        { id: 'OVERVIEW', label: 'Overview', icon: BarChart3 },
        { id: 'USERS', label: 'Users', icon: Users },
        { id: 'BATCHES', label: 'Batches', icon: Layers },
        { id: 'AUDIT', label: 'Audit Logs', icon: ShieldCheck },
        { id: 'SETTINGS', label: 'Settings & Retention', icon: Settings },
      ];

  const primaryAction =
    tab === 'USERS' && isAdmin ? (
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => setImportCsvOpen(true)}>
          <Upload className="w-4 h-4" />
          Import CSV
        </Button>
        <Button size="sm" onClick={() => setCreateUserOpen(true)}>
          <Plus className="w-4 h-4" />
          New User
        </Button>
      </div>
    ) : tab === 'BATCHES' ? (
      <Button size="sm" onClick={() => setCreateBatchOpen(true)}>
        <Plus className="w-4 h-4" />
        New Batch
      </Button>
    ) : undefined;

  return (
    <AppShell
      title={batchesOnly ? 'Student Batches' : 'Administration Console'}
      breadcrumb={batchesOnly ? 'Academic Management · Cohorts' : 'System Operations · Governance & Compliance'}
      primaryAction={primaryAction}
    >
      <div className="space-y-6">
        {!batchesOnly && (
          <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
            {tabs.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer',
                    active
                      ? 'border-[#0E7C5D] text-[#0E7C5D] dark:border-[#47E2B5] dark:text-[#47E2B5]'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  )}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* OVERVIEW TAB */}
        {tab === 'OVERVIEW' && isAdmin && (
          <div className="space-y-6">
            {analyticsQuery.isLoading ? (
              <SkeletonRows count={4} />
            ) : analyticsQuery.data ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <Surface className="p-5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Concurrent Attempts
                    </div>
                    <div className="mt-2 font-mono tabular-nums text-3xl font-bold text-slate-900 dark:text-white">
                      {analyticsQuery.data.concurrentAttemptsCount}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {analyticsQuery.data.activeExamsCount} published exams · {analyticsQuery.data.totalAttempts} total attempts
                    </div>
                  </Surface>

                  <Surface className="p-5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Registered Users
                    </div>
                    <div className="mt-2 font-mono tabular-nums text-3xl font-bold text-slate-900 dark:text-white">
                      {analyticsQuery.data.totalUsers}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Across {analyticsQuery.data.totalBatches} student batches
                    </div>
                  </Surface>

                  <Surface className="p-5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Question Bank & Events
                    </div>
                    <div className="mt-2 font-mono tabular-nums text-3xl font-bold text-slate-900 dark:text-white">
                      {analyticsQuery.data.totalQuestions}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Active items · {analyticsQuery.data.totalProctorEvents} logged integrity events
                    </div>
                  </Surface>

                  <Surface className="p-5">
                    <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Snapshot Storage
                    </div>
                    <div className="mt-2 font-mono tabular-nums text-3xl font-bold text-slate-900 dark:text-white">
                      {formatBytes(analyticsQuery.data.storageBytes)}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {analyticsQuery.data.totalSnapshots} snapshots · {analyticsQuery.data.retentionDays}d retention policy
                    </div>
                  </Surface>
                </div>

                <Surface className="p-6">
                  <div className="flex items-center justify-between gap-4 mb-4">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">Directory Composition</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Account distribution by role across the platform
                      </p>
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => setTab('USERS')}>
                      Manage Users
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    {analyticsQuery.data.roleBreakdown.map((item) => (
                      <div
                        key={item.role}
                        className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40"
                      >
                        <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{item.role}</div>
                        <div className="mt-1 font-mono tabular-nums text-2xl font-bold text-slate-900 dark:text-white">
                          {item.count}
                        </div>
                      </div>
                    ))}
                  </div>
                </Surface>
              </>
            ) : null}
          </div>
        )}

        {/* USERS TAB */}
        {tab === 'USERS' && isAdmin && (
          <div className="space-y-4">
            <Surface className="p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="flex-1">
                <Input
                  placeholder="Search by name or email..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                />
              </div>
              <div className="w-full sm:w-48">
                <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                  <option value="">All Roles</option>
                  <option value="ADMIN">Admin</option>
                  <option value="TEACHER">Teacher</option>
                  <option value="PROCTOR">Proctor</option>
                  <option value="STUDENT">Student</option>
                </Select>
              </div>
            </Surface>

            <Surface className="overflow-hidden">
              {usersQuery.isLoading ? (
                <div className="p-6">
                  <SkeletonRows count={6} />
                </div>
              ) : (usersQuery.data?.users ?? []).length === 0 ? (
                <EmptyState title="No users found" description="Adjust your search filter or create a new user." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3 font-semibold">User</th>
                        <th className="px-4 py-3 font-semibold">Role</th>
                        <th className="px-4 py-3 font-semibold">Batches</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {(usersQuery.data?.users ?? []).map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{u.name}</div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">{u.email}</div>
                          </td>
                          <td className="px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300">
                            {u.role}
                            {u.mustChangePassword ? ' · Reset pending' : ''}
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                            {u.batchNames && u.batchNames.length > 0 ? u.batchNames.join(' · ') : '—'}
                          </td>
                          <td className="px-4 py-3 text-xs font-medium">
                            <span className={u.isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
                              {u.isActive ? 'Active' : 'Disabled'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={u.id === user?.id}
                                onClick={() => handleToggleUserActive(u)}
                              >
                                {u.isActive ? 'Disable' : 'Enable'}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={u.id === user?.id}
                                onClick={() => handleDeleteUser(u)}
                                aria-label={`Delete ${u.name}`}
                              >
                                <Trash2 className="w-4 h-4 text-red-600 dark:text-red-400" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Surface>
          </div>
        )}

        {/* BATCHES TAB */}
        {tab === 'BATCHES' && (
          <div className="space-y-4">
            {batchesQuery.isLoading ? (
              <SkeletonRows count={4} />
            ) : (batchesQuery.data?.batches ?? []).length === 0 ? (
              <EmptyState
                title="No batches created yet"
                description="Create a student batch such as CSE-A 2026 to assign exams to cohorts."
                action={
                  <Button onClick={() => setCreateBatchOpen(true)}>
                    <Plus className="w-4 h-4" />
                    New Batch
                  </Button>
                }
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(batchesQuery.data?.batches ?? []).map((batch) => (
                  <Surface key={batch.id} className="p-5 flex flex-col justify-between gap-4">
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-base font-bold text-slate-900 dark:text-white">{batch.name}</h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {batch.description || 'Academic student cohort'} ·{' '}
                            <span className="font-mono tabular-nums">{batch.memberCount}</span> members
                          </p>
                        </div>
                        <Button variant="secondary" size="sm" onClick={() => setManageBatchId(batch.id)}>
                          <UserPlus className="w-4 h-4" />
                          Manage Roster
                        </Button>
                      </div>

                      <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
                        {batch.members.length === 0 ? (
                          <div className="text-xs text-slate-500 dark:text-slate-400 py-3">
                            No students enrolled in this batch yet.
                          </div>
                        ) : (
                          batch.members.map((m) => (
                            <div key={m.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0">
                                <div className="font-medium text-slate-800 dark:text-slate-200 truncate">{m.name}</div>
                                <div className="text-slate-500 dark:text-slate-400 truncate">{m.email}</div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRemoveMemberFromBatch(batch.id, m.id)}
                                className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                                aria-label={`Remove ${m.name} from ${batch.name}`}
                              >
                                <UserMinus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </Surface>
                ))}
              </div>
            )}
          </div>
        )}

        {/* AUDIT LOGS TAB */}
        {tab === 'AUDIT' && isAdmin && (
          <div className="space-y-4">
            <Surface className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                placeholder="Filter by action (e.g. PROCTOR, LOGIN)..."
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
              />
              <Input
                placeholder="Filter by entity (e.g. Exam, Attempt)..."
                value={auditEntityFilter}
                onChange={(e) => setAuditEntityFilter(e.target.value)}
              />
              <Input
                placeholder="Filter by actor name..."
                value={auditActorFilter}
                onChange={(e) => setAuditActorFilter(e.target.value)}
              />
            </Surface>

            <Surface className="overflow-hidden">
              {auditQuery.isLoading ? (
                <div className="p-6">
                  <SkeletonRows count={6} />
                </div>
              ) : (auditQuery.data?.auditLogs ?? []).length === 0 ? (
                <EmptyState title="No audit events match" description="Try clearing one of your filters." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Timestamp</th>
                        <th className="px-4 py-3 font-semibold">Actor</th>
                        <th className="px-4 py-3 font-semibold">Action</th>
                        <th className="px-4 py-3 font-semibold">Target</th>
                        <th className="px-4 py-3 font-semibold">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {(auditQuery.data?.auditLogs ?? []).map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">{log.actorName}</span>
                            <span className="text-slate-500 dark:text-slate-400"> · {log.actorRole}</span>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-800 dark:text-slate-200">{log.action}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                            {log.entity} · <span className="font-mono">{log.entityId}</span>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-500 dark:text-slate-400 max-w-xs truncate">
                            {log.after ? JSON.stringify(log.after) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Surface>
          </div>
        )}

        {/* SETTINGS & RETENTION TAB */}
        {tab === 'SETTINGS' && isAdmin && currentSettings && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Surface className="p-6 lg:col-span-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white mb-1">Platform Configuration</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mb-5">
                Institution branding, default proctoring policy, and submission grace window.
              </p>

              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Institution Name"
                    value={currentSettings.institutionName}
                    onChange={(e) => setSettingsDraft({ ...currentSettings, institutionName: e.target.value })}
                  />
                  <Input
                    label="Header Brand Text"
                    value={currentSettings.logoText}
                    onChange={(e) => setSettingsDraft({ ...currentSettings, logoText: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input
                    label="Media Retention (Days)"
                    type="number"
                    min={1}
                    max={365}
                    value={currentSettings.retentionDays}
                    onChange={(e) =>
                      setSettingsDraft({ ...currentSettings, retentionDays: Math.max(1, Number(e.target.value) || 30) })
                    }
                  />
                  <Input
                    label="Grace Window (Seconds)"
                    type="number"
                    min={0}
                    max={120}
                    value={currentSettings.graceWindowSeconds}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...currentSettings,
                        graceWindowSeconds: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                  <Select
                    label="Default Proctor Preset"
                    value={currentSettings.defaultProctorPreset}
                    onChange={(e) =>
                      setSettingsDraft({
                        ...currentSettings,
                        defaultProctorPreset: e.target.value as SystemSettings['defaultProctorPreset'],
                      })
                    }
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                  </Select>
                </div>

                <div className="space-y-2.5 pt-2">
                  <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentSettings.allowStudentSelfRegistration}
                      onChange={(e) =>
                        setSettingsDraft({ ...currentSettings, allowStudentSelfRegistration: e.target.checked })
                      }
                      className="rounded border-slate-300 text-[#0E7C5D] focus:ring-[#47E2B5]"
                    />
                    <span>Allow student self-registration on the sign-in screen</span>
                  </label>

                  <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentSettings.requireAdminApprovalForRegistration}
                      onChange={(e) =>
                        setSettingsDraft({ ...currentSettings, requireAdminApprovalForRegistration: e.target.checked })
                      }
                      className="rounded border-slate-300 text-[#0E7C5D] focus:ring-[#47E2B5]"
                    />
                    <span>Require administrator activation before newly registered students can sign in</span>
                  </label>
                </div>

                <div className="pt-2">
                  <Button type="submit" disabled={submitting}>
                    Save System Settings
                  </Button>
                </div>
              </form>
            </Surface>

            <Surface className="p-6 flex flex-col justify-between gap-5">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Automated Data Retention</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                  ExamGuard automatically deletes webcam snapshots and prunes detailed proctor metadata older than{' '}
                  <strong className="font-mono text-slate-900 dark:text-slate-100">
                    {currentSettings.retentionDays} days
                  </strong>{' '}
                  via a daily scheduled job. Every manual override is logged to the immutable audit trail.
                </p>
              </div>
              <Button variant="secondary" onClick={handleRunRetentionCleanup}>
                <RefreshCw className="w-4 h-4" />
                Run Retention Cleanup Now
              </Button>
            </Surface>
          </div>
        )}
      </div>

      {/* Create User Modal */}
      <Modal open={createUserOpen} onClose={() => setCreateUserOpen(false)} title="Create New Account">
        <form onSubmit={handleCreateUser} className="space-y-4">
          <Input label="Full Name" required value={newName} onChange={(e) => setNewName(e.target.value)} />
          <Input label="Email Address" type="email" required value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select label="Role" value={newRole} onChange={(e) => setNewRole(e.target.value as UserRole)}>
              <option value="STUDENT">Student</option>
              <option value="TEACHER">Teacher</option>
              <option value="PROCTOR">Proctor</option>
              <option value="ADMIN">Admin</option>
            </Select>
            <Input
              label="Temporary Password"
              type="text"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          {newRole === 'STUDENT' && (
            <Select label="Initial Batch (Optional)" value={newBatchId} onChange={(e) => setNewBatchId(e.target.value)}>
              <option value="">None</option>
              {(batchesQuery.data?.batches ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          )}
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={newMustChange}
              onChange={(e) => setNewMustChange(e.target.checked)}
              className="rounded border-slate-300 text-[#0E7C5D] focus:ring-[#47E2B5]"
            />
            <span>Force password change on first login</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setCreateUserOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              Create Account
            </Button>
          </div>
        </form>
      </Modal>

      {/* Bulk CSV Import Modal */}
      <Modal open={importCsvOpen} onClose={() => setImportCsvOpen(false)} title="Bulk Import Users (CSV)" maxWidth="max-w-2xl">
        <form onSubmit={handleBulkImport} className="space-y-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Provide CSV columns <span className="font-mono">name,email,role,batch</span>. New batches are created
            automatically; imported accounts receive temporary password <span className="font-mono">Welcome@1234</span>{' '}
            with mandatory first-login reset.
          </p>
          <Textarea rows={7} value={csvText} onChange={(e) => setCsvText(e.target.value)} className="font-mono text-xs" />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" type="button" onClick={() => setImportCsvOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              Import Accounts
            </Button>
          </div>
        </form>
      </Modal>

      {/* Create Batch Modal */}
      <Modal open={createBatchOpen} onClose={() => setCreateBatchOpen(false)} title="Create Student Batch">
        <form onSubmit={handleCreateBatch} className="space-y-4">
          <Input
            label="Batch Name"
            placeholder="e.g. CSE-C 2027"
            required
            value={batchName}
            onChange={(e) => setBatchName(e.target.value)}
          />
          <Input
            label="Description (Optional)"
            placeholder="Semester 6 Computer Science Cohort"
            value={batchDesc}
            onChange={(e) => setBatchDesc(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setCreateBatchOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              Create Batch
            </Button>
          </div>
        </form>
      </Modal>

      {/* Manage Batch Roster Modal */}
      <Modal
        open={Boolean(managedBatch)}
        onClose={() => setManageBatchId(null)}
        title={managedBatch ? `Manage Roster · ${managedBatch.name}` : 'Manage Roster'}
      >
        {managedBatch && (
          <div className="space-y-4">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Select
                  label="Add Student to Batch"
                  value={selectedStudentToAdd}
                  onChange={(e) => setSelectedStudentToAdd(e.target.value)}
                >
                  <option value="">Select a student...</option>
                  {studentsList
                    .filter((s) => !managedBatch.members.some((m) => m.id === s.id))
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.email})
                      </option>
                    ))}
                </Select>
              </div>
              <Button onClick={handleAddMemberToBatch} disabled={!selectedStudentToAdd}>
                Add
              </Button>
            </div>

            <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                Current Members ({managedBatch.members.length})
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                {managedBatch.members.map((m) => (
                  <div key={m.id} className="py-2 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{m.name}</div>
                      <div className="text-slate-500 dark:text-slate-400">{m.email}</div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemoveMemberFromBatch(managedBatch.id, m.id)}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
