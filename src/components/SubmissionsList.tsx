import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  Loader2,
  PlayCircle,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { FileKind, SubmissionRecord } from '../types';
import { deleteSubmissionWithFiles, fetchSubmissionFileBlob } from '../lib/submissions';
import { formatFileSize, triggerBlobDownload } from '../lib/files';

interface SubmissionsListProps {
  mode: 'teacher' | 'admin';
  submissions: SubmissionRecord[];
  loading: boolean;
  onViewPaymentSlip: (submission: SubmissionRecord) => void;
  onOpenAdminUpload?: (submission: SubmissionRecord) => void;
  onCreateNew?: () => void;
}

type StatusFilter = 'all' | 'pending' | 'completed';

const ROWS_PER_PAGE = 20;

function formatTimestamp(ts: SubmissionRecord['createdAt']): string {
  if (!ts) return 'Just now';
  try {
    const date = ts.toDate();
    return new Intl.DateTimeFormat('en-MY', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  } catch {
    return '—';
  }
}

export function SubmissionsList({
  mode,
  submissions,
  loading,
  onViewPaymentSlip,
  onOpenAdminUpload,
  onCreateNew,
}: SubmissionsListProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return submissions.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.schoolCode.toLowerCase().includes(q) ||
        item.schoolShortName.toLowerCase().includes(q) ||
        item.rozFileName.toLowerCase().includes(q) ||
        item.teacherName.toLowerCase().includes(q) ||
        (item.roxFileName && item.roxFileName.toLowerCase().includes(q))
      );
    });
  }, [submissions, statusFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ROWS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusFilter, searchQuery, mode]);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginated = useMemo(() => {
    const start = (safePage - 1) * ROWS_PER_PAGE;
    return filtered.slice(start, start + ROWS_PER_PAGE);
  }, [filtered, safePage]);

  const rangeStart = filtered.length === 0 ? 0 : (safePage - 1) * ROWS_PER_PAGE + 1;
  const rangeEnd = Math.min(safePage * ROWS_PER_PAGE, filtered.length);

  const counts = useMemo(() => {
    let pending = 0;
    let completed = 0;
    for (const s of submissions) {
      if (s.status === 'completed') completed++;
      else pending++;
    }
    return { total: submissions.length, pending, completed };
  }, [submissions]);

  const handleDownload = async (
    submissionId: string,
    fileKind: FileKind,
    filename: string,
    expectedChunkCount?: number,
  ) => {
    const key = `${submissionId}:${fileKind}`;
    setActionError(null);
    setDownloadingKey(key);
    try {
      const blob = await fetchSubmissionFileBlob(
        submissionId,
        fileKind,
        'application/octet-stream',
        expectedChunkCount,
      );
      triggerBlobDownload(blob, filename);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : `Failed to download ${filename}.`);
    } finally {
      setDownloadingKey(null);
    }
  };

  const handleDelete = async (item: SubmissionRecord) => {
    setActionError(null);
    setDeletingId(item.id);
    try {
      await deleteSubmissionWithFiles(item.id, item);
      setConfirmDeleteId(null);
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete submission.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Liquid Glass KPI Summary Strip */}
      <div className="grid grid-cols-3 ios-glass-surface rounded-[22px] divide-x divide-slate-900/[0.06] dark:divide-white/[0.08]">
        <div className="px-5 py-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Requests</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
            {counts.total}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Pending Upload</p>
          <p className="mt-1 text-2xl font-semibold text-[#C26D00] dark:text-[#FF9F0A] font-mono tabular-nums">
            {counts.pending}
          </p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Ready to Download</p>
          <p className="mt-1 text-2xl font-semibold text-[#1E8E3E] dark:text-[#30D158] font-mono tabular-nums">
            {counts.completed}
          </p>
        </div>
      </div>

      {/* Sliding Liquid Glass Segmented Control + iOS Search Field */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08] backdrop-blur-md self-start">
          {(
            [
              { id: 'all', label: `All (${counts.total})` },
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'completed', label: `Ready (${counts.completed})` },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`relative px-4 py-1.5 text-xs font-medium rounded-full transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums min-h-[34px] ${
                  active
                    ? 'text-slate-950 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId={`ios-status-segment-${mode}`}
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 bg-white dark:bg-white/[0.16] rounded-full shadow-xs"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search school code or name…"
            className="w-full h-10 pl-10 pr-4 text-sm text-slate-900 dark:text-slate-100 bg-white/80 dark:bg-white/[0.07] backdrop-blur-md border border-white/90 dark:border-white/12 shadow-xs rounded-full placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-4 focus:ring-[#007AFF]/15 dark:focus:ring-[#0A84FF]/25 focus:border-[#007AFF] dark:focus:border-[#409CFF] transition-all"
          />
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="text-sm text-[#D70015] dark:text-[#FF453A] bg-red-500/[0.08] dark:bg-red-500/[0.15] border border-red-500/20 dark:border-red-400/25 rounded-2xl px-4 py-3"
        >
          {actionError}
        </div>
      )}

      {/* Inset Grouped Liquid Glass List */}
      <div className="ios-glass-surface rounded-[24px] overflow-hidden">
        {loading ? (
          <div className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.08]">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="px-6 py-5 animate-pulse flex items-center justify-between gap-4"
              >
                <div className="space-y-2.5 flex-1">
                  <div className="h-4 w-40 bg-slate-900/10 dark:bg-white/10 rounded-full" />
                  <div className="h-3 w-64 bg-slate-900/[0.06] dark:bg-white/[0.06] rounded-full" />
                </div>
                <div className="h-9 w-32 bg-slate-900/10 dark:bg-white/10 rounded-full" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {submissions.length === 0
                ? mode === 'admin'
                  ? 'No school submissions yet'
                  : 'No requests submitted yet'
                : 'No matching submissions'}
            </p>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              {submissions.length === 0
                ? mode === 'admin'
                  ? 'Teacher submissions with school codes, .roz files, and payment slips will appear here live.'
                  : 'Submit your school code, short name, .roz file, and payment slip to unlock main.spl and .rox downloads.'
                : 'Try adjusting your search or switching back to All.'}
            </p>
            {submissions.length === 0 && mode === 'teacher' && onCreateNew && (
              <button
                type="button"
                onClick={onCreateNew}
                className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white ios-btn-primary rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[42px]"
              >
                Create First Request
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.08]">
            {paginated.map((item) => {
              const isReady = item.status === 'completed';
              const rozBusy = downloadingKey === `${item.id}:roz`;
              const splBusy = downloadingKey === `${item.id}:main_spl`;
              const roxBusy = downloadingKey === `${item.id}:rox`;
              const canDelete = mode === 'admin' || !isReady;

              return (
                <div
                  key={item.id}
                  className="px-5 py-4 md:px-6 hover:bg-white/60 dark:hover:bg-white/[0.04] transition-colors"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    {/* Left: School Identity & Submitted Files */}
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="text-base font-mono font-semibold text-slate-900 dark:text-slate-100 tracking-tight">
                          {item.schoolCode}
                        </span>
                        <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                          {item.schoolShortName}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                          ·
                        </span>
                        {isReady ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1E8E3E] dark:text-[#30D158]">
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            Files Ready
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-[#C26D00] dark:text-[#FF9F0A]">
                            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                            Pending Admin Upload
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        {mode === 'admin' && (
                          <>
                            <span className="text-slate-700 dark:text-slate-200 font-medium">{item.teacherName}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="tabular-nums">{formatTimestamp(item.createdAt)}</span>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          disabled={rozBusy}
                          onClick={() =>
                            handleDownload(item.id, 'roz', item.rozFileName, item.rozChunkCount)
                          }
                          className="inline-flex items-center gap-1 font-mono text-[#007AFF] dark:text-[#409CFF] hover:text-[#005EC4] dark:hover:text-[#70B5FF] cursor-pointer"
                        >
                          {rozBusy && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                          {item.rozFileName}
                        </button>
                        <span className="tabular-nums">({formatFileSize(item.rozFileSize)})</span>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => onViewPaymentSlip(item)}
                          className="inline-flex items-center gap-1 text-[#007AFF] dark:text-[#409CFF] hover:text-[#005EC4] dark:hover:text-[#70B5FF] cursor-pointer"
                        >
                          <Eye className="w-3 h-3" aria-hidden="true" />
                          Payment Slip
                        </button>
                      </div>

                      {item.adminNote && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 pt-0.5">
                          Admin note: <span className="text-slate-800 dark:text-slate-200">{item.adminNote}</span>
                        </p>
                      )}
                    </div>

                    {/* Right: Tactile Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isReady && item.splFileName && item.roxFileName && (
                        <>
                          <button
                            type="button"
                            disabled={splBusy}
                            onClick={() =>
                              handleDownload(
                                item.id,
                                'main_spl',
                                item.splFileName!,
                                item.splChunkCount,
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white ios-btn-primary disabled:opacity-55 rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[38px]"
                          >
                            {splBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span className="font-mono">{item.splFileName}</span>
                          </button>

                          <button
                            type="button"
                            disabled={roxBusy}
                            onClick={() =>
                              handleDownload(item.id, 'rox', item.roxFileName!, item.roxChunkCount)
                            }
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white ios-btn-green disabled:opacity-55 rounded-full transition-all cursor-pointer max-w-full sm:whitespace-nowrap min-h-[38px]"
                          >
                            {roxBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                            ) : (
                              <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span className="font-mono break-all sm:break-normal">
                              {item.roxFileName}
                            </span>
                          </button>
                        </>
                      )}

                      {mode === 'admin' && onOpenAdminUpload && (
                        <button
                          type="button"
                          onClick={() => onOpenAdminUpload(item)}
                          className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[38px] ${
                            isReady
                              ? 'text-slate-800 dark:text-slate-100 ios-btn-glass'
                              : 'text-white ios-btn-primary'
                          }`}
                        >
                          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                          {isReady ? 'Replace Files' : 'Upload main.spl & .rox'}
                        </button>
                      )}

                      {canDelete &&
                        (confirmDeleteId === item.id ? (
                          <div className="inline-flex items-center gap-1.5 pl-2 border-l border-slate-900/10 dark:border-white/15">
                            <button
                              type="button"
                              disabled={deletingId === item.id}
                              onClick={() => handleDelete(item)}
                              className="px-3 py-1.5 text-xs font-medium text-white bg-[#D70015] hover:bg-[#B80012] rounded-full cursor-pointer whitespace-nowrap min-h-[34px]"
                            >
                              {deletingId === item.id ? 'Removing…' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === item.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            aria-label={`Delete submission ${item.schoolCode}`}
                            title={
                              mode === 'teacher'
                                ? 'Cancel pending submission'
                                : 'Delete submission'
                            }
                            className="w-9 h-9 rounded-full text-slate-400 dark:text-slate-500 hover:text-[#D70015] dark:hover:text-[#FF453A] hover:bg-red-500/10 dark:hover:bg-red-500/20 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!loading && filtered.length > 0 && (
          <div className="border-t border-slate-900/[0.06] dark:border-white/[0.08] px-5 py-3 md:px-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Showing <span className="font-medium text-slate-800 dark:text-slate-200">{rangeStart}–{rangeEnd}</span> of{' '}
              <span className="font-medium text-slate-800 dark:text-slate-200">{filtered.length}</span> · 20 rows per page
            </p>
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 ios-btn-glass rounded-full disabled:opacity-40 transition-all cursor-pointer disabled:cursor-not-allowed whitespace-nowrap min-h-[34px]"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Prev
              </button>
              <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 px-1.5 whitespace-nowrap">
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 ios-btn-glass rounded-full disabled:opacity-40 transition-all cursor-pointer disabled:cursor-not-allowed whitespace-nowrap min-h-[34px]"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        <div className="border-t border-slate-900/[0.06] dark:border-white/[0.08] bg-slate-900/[0.02] dark:bg-white/[0.03] px-5 py-3.5 md:px-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Perlukan panduan cara guna fail <span className="font-mono text-slate-700 dark:text-slate-200">main.spl</span> &amp; <span className="font-mono text-slate-700 dark:text-slate-200">*.rox</span>?
          </p>
          <a
            href="https://drive.google.com/drive/folders/15LM_tDQOuOEG1G1FusC2NefIZVkFeAtp?usp=sharing"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-white ios-btn-primary rounded-full transition-all whitespace-nowrap shrink-0 min-h-[38px]"
          >
            <PlayCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Lihat Video</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );
}
