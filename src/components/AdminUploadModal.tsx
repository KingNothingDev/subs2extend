import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  FileCode2,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { VALIDATION, type SubmissionRecord } from '../types';
import { fetchSubmissionFileBlob, fulfillAdminSubmission } from '../lib/submissions';
import { formatFileSize, triggerBlobDownload } from '../lib/files';

interface AdminUploadModalProps {
  submission: SubmissionRecord | null;
  onClose: () => void;
  onViewPaymentSlip: (submission: SubmissionRecord) => void;
  onCompleted: () => void;
}

export function AdminUploadModal({
  submission,
  onClose,
  onViewPaymentSlip,
  onCompleted,
}: AdminUploadModalProps) {
  const [splFile, setSplFile] = useState<File | null>(null);
  const [roxFile, setRoxFile] = useState<File | null>(null);
  const [adminNote, setAdminNote] = useState('');
  const [draggingSpl, setDraggingSpl] = useState(false);
  const [draggingRox, setDraggingRox] = useState(false);

  const [downloadingRoz, setDownloadingRoz] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ label: string; percent: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const splInputRef = useRef<HTMLInputElement | null>(null);
  const roxInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!submission) return;
    setSplFile(null);
    setRoxFile(null);
    setAdminNote(submission.adminNote ?? '');
    setError(null);
    setProgress(null);
  }, [submission?.id]);

  useEffect(() => {
    if (!submission) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !uploading) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submission, uploading, onClose]);

  const handleSelectSpl = (file: File | null) => {
    setError(null);
    if (!file) {
      setSplFile(null);
      return;
    }
    if (!VALIDATION.SPL_FILE_REGEX.test(file.name)) {
      setError('First upload must be a .spl file (expected: main.spl).');
      return;
    }
    if (file.size <= 0 || file.size > VALIDATION.MAX_BINARY_FILE_BYTES) {
      setError('The main.spl file must be between 1 byte and 10 MB.');
      return;
    }
    setSplFile(file);
  };

  const handleSelectRox = (file: File | null) => {
    setError(null);
    if (!file) {
      setRoxFile(null);
      return;
    }
    if (!VALIDATION.ROX_FILE_REGEX.test(file.name)) {
      setError('Second upload must end with the .rox extension.');
      return;
    }
    if (file.size <= 0 || file.size > VALIDATION.MAX_BINARY_FILE_BYTES) {
      setError('The .rox file must be between 1 byte and 10 MB.');
      return;
    }
    setRoxFile(file);
  };

  const handleDownloadTeacherRoz = async () => {
    if (!submission) return;
    setError(null);
    setDownloadingRoz(true);
    try {
      const blob = await fetchSubmissionFileBlob(
        submission.id,
        'roz',
        'application/octet-stream',
        submission.rozChunkCount,
      );
      triggerBlobDownload(blob, submission.rozFileName);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to download teacher .roz file.');
    } finally {
      setDownloadingRoz(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submission) return;
    setError(null);

    if (!splFile) {
      setError('Please select the main.spl file.');
      return;
    }
    if (!roxFile) {
      setError('Please select the *.rox file.');
      return;
    }

    setUploading(true);
    setProgress({ label: 'Preparing files…', percent: 5 });
    try {
      await fulfillAdminSubmission({
        submission,
        splFile,
        roxFile,
        adminNote,
        onProgress: (label, percent) => setProgress({ label, percent }),
      });
      onCompleted();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to upload admin files.');
    } finally {
      setUploading(false);
      setProgress(null);
    }
  };

  const splNameNotice =
    splFile && splFile.name.toLowerCase() !== 'main.spl'
      ? 'Filename is not literally main.spl — it will still upload as a valid .spl file.'
      : null;

  return (
    <AnimatePresence>
      {submission && (
        <motion.div
          key="admin-upload-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 dark:bg-black/65 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-upload-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !uploading) onClose();
          }}
        >
          <motion.div
            key="admin-upload-sheet"
            initial={{ opacity: 0, scale: 0.93, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="w-full max-w-2xl ios-glass-modal rounded-[28px] overflow-hidden flex flex-col max-h-[92vh]"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-900/[0.06] dark:border-white/[0.08]">
              <div className="min-w-0">
                <h2
                  id="admin-upload-modal-title"
                  className="text-lg font-semibold text-slate-900 dark:text-slate-100 tracking-tight"
                >
                  Admin Upload · <span className="font-mono">{submission.schoolCode}</span>
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{submission.schoolShortName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{submission.teacherName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{submission.teacherEmail}</span>
                </div>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={onClose}
                aria-label="Close admin upload window"
                className="w-9 h-9 rounded-full bg-slate-900/[0.06] hover:bg-slate-900/[0.12] dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Scrollable Body */}
            <form onSubmit={handlePublish} className="overflow-y-auto divide-y divide-slate-900/[0.06] dark:divide-white/[0.08]">
              {/* Teacher Submitted Assets Strip */}
              <div className="px-6 py-4 bg-slate-900/[0.025] dark:bg-white/[0.03] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Teacher Submitted Files</p>
                  <p className="mt-0.5 text-xs text-slate-800 dark:text-slate-200 font-mono truncate">
                    {submission.rozFileName} ({formatFileSize(submission.rozFileSize)}) ·{' '}
                    {submission.paymentSlipName}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={downloadingRoz}
                    onClick={handleDownloadTeacherRoz}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 ios-btn-glass rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[38px]"
                  >
                    {downloadingRoz ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
                    ) : (
                      <Download className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
                    )}
                    Download .roz
                  </button>
                  <button
                    type="button"
                    onClick={() => onViewPaymentSlip(submission)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 ios-btn-glass rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[38px]"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
                    View Slip
                  </button>
                </div>
              </div>

              {/* Dual Dropzones for main.spl and *.rox */}
              <div className="p-6 space-y-5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Upload 2 Extension Files for Teacher Download
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Drop or browse both <span className="font-mono text-slate-800 dark:text-slate-200">main.spl</span> and the processed <span className="font-mono text-slate-800 dark:text-slate-200">*.rox</span> file.
                  </p>
                </div>

                {submission.status === 'completed' && (
                  <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-900/[0.035] dark:bg-white/[0.05] rounded-2xl px-4 py-3">
                    Currently live:{' '}
                    <span className="font-mono text-slate-900 dark:text-slate-100">{submission.splFileName}</span> and{' '}
                    <span className="font-mono text-slate-900 dark:text-slate-100">{submission.roxFileName}</span>.
                    Uploading replaces both files for the teacher.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {/* Slot 1: main.spl */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      File 1 · <span className="font-mono text-slate-900 dark:text-slate-100">main.spl</span>
                    </label>
                    <input
                      ref={splInputRef}
                      id="admin-spl-input"
                      type="file"
                      accept=".spl,.SPL"
                      className="sr-only"
                      disabled={uploading}
                      onChange={(e) => handleSelectSpl(e.target.files?.[0] ?? null)}
                    />
                    {!splFile ? (
                      <label
                        htmlFor="admin-spl-input"
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDraggingSpl(true);
                        }}
                        onDragLeave={() => setDraggingSpl(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDraggingSpl(false);
                          handleSelectSpl(e.dataTransfer.files?.[0] ?? null);
                        }}
                        className={`flex flex-col items-center justify-center text-center px-4 py-7 rounded-[20px] border border-dashed cursor-pointer transition-all ${
                          draggingSpl
                            ? 'border-[#007AFF] bg-[#007AFF]/[0.08] dark:bg-[#0A84FF]/[0.14] scale-[1.01]'
                            : 'border-slate-900/15 dark:border-white/15 bg-white/60 dark:bg-white/[0.04] hover:bg-white/90 dark:hover:bg-white/[0.08] hover:border-[#007AFF]/50 dark:hover:border-[#409CFF]/60'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-2xl bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 flex items-center justify-center mb-2.5">
                          <Upload className="w-5 h-5 text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
                        </div>
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          Choose <span className="font-mono">main.spl</span>
                        </span>
                        <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">Drop file or browse</span>
                      </label>
                    ) : (
                      <div className="p-4 bg-emerald-500/[0.08] dark:bg-emerald-500/[0.14] border border-emerald-600/25 dark:border-emerald-400/30 rounded-[20px]">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <CheckCircle2
                              className="w-4 h-4 text-[#1E8E3E] dark:text-[#30D158] shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                                {splFile.name}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                {formatFileSize(splFile.size)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => {
                              setSplFile(null);
                              if (splInputRef.current) splInputRef.current.value = '';
                            }}
                            aria-label="Remove main.spl file"
                            className="w-7 h-7 rounded-full bg-white/80 hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        {splNameNotice && (
                          <p className="mt-2 text-xs text-[#C26D00] dark:text-[#FF9F0A]">{splNameNotice}</p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Slot 2: *.rox */}
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      File 2 · <span className="font-mono text-slate-900 dark:text-slate-100">*.rox</span>
                    </label>
                    <input
                      ref={roxInputRef}
                      id="admin-rox-input"
                      type="file"
                      accept=".rox,.ROX"
                      className="sr-only"
                      disabled={uploading}
                      onChange={(e) => handleSelectRox(e.target.files?.[0] ?? null)}
                    />
                    {!roxFile ? (
                      <label
                        htmlFor="admin-rox-input"
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDraggingRox(true);
                        }}
                        onDragLeave={() => setDraggingRox(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDraggingRox(false);
                          handleSelectRox(e.dataTransfer.files?.[0] ?? null);
                        }}
                        className={`flex flex-col items-center justify-center text-center px-4 py-7 rounded-[20px] border border-dashed cursor-pointer transition-all ${
                          draggingRox
                            ? 'border-[#007AFF] bg-[#007AFF]/[0.08] dark:bg-[#0A84FF]/[0.14] scale-[1.01]'
                            : 'border-slate-900/15 dark:border-white/15 bg-white/60 dark:bg-white/[0.04] hover:bg-white/90 dark:hover:bg-white/[0.08] hover:border-[#007AFF]/50 dark:hover:border-[#409CFF]/60'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-2xl bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 flex items-center justify-center mb-2.5">
                          <FileCode2 className="w-5 h-5 text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
                        </div>
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          Choose <span className="font-mono">*.rox</span>
                        </span>
                        <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">Drop file or browse</span>
                      </label>
                    ) : (
                      <div className="p-4 bg-emerald-500/[0.08] dark:bg-emerald-500/[0.14] border border-emerald-600/25 dark:border-emerald-400/30 rounded-[20px]">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <CheckCircle2
                              className="w-4 h-4 text-[#1E8E3E] dark:text-[#30D158] shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                                {roxFile.name}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                {formatFileSize(roxFile.size)}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={uploading}
                            onClick={() => {
                              setRoxFile(null);
                              if (roxInputRef.current) roxInputRef.current.value = '';
                            }}
                            aria-label="Remove .rox file"
                            className="w-7 h-7 rounded-full bg-white/80 hover:bg-white dark:bg-white/10 dark:hover:bg-white/20 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Optional Admin Note */}
                <div>
                  <label
                    htmlFor="admin-note"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Note for Teacher (Optional)
                  </label>
                  <input
                    id="admin-note"
                    type="text"
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    maxLength={VALIDATION.MAX_ADMIN_NOTE_LENGTH}
                    disabled={uploading}
                    placeholder="e.g. Extended license valid through December 2027"
                    className="w-full h-11 px-4 text-sm text-slate-900 dark:text-slate-100 bg-white/80 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/12 rounded-2xl placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-4 focus:ring-[#007AFF]/15 dark:focus:ring-[#0A84FF]/25 focus:border-[#007AFF] dark:focus:border-[#409CFF] transition-all"
                  />
                </div>

                {error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 text-sm text-[#D70015] dark:text-[#FF453A] bg-red-500/[0.08] dark:bg-red-500/[0.15] border border-red-500/20 dark:border-red-400/25 rounded-2xl px-4 py-3"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                {progress && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                      <span>{progress.label}</span>
                      <span className="font-mono tabular-nums">{progress.percent}%</span>
                    </div>
                    <div className="h-2 w-full bg-slate-900/[0.08] dark:bg-white/[0.1] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#007AFF] dark:bg-[#0A84FF] rounded-full transition-all duration-150"
                        style={{ width: `${progress.percent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Footer Actions */}
              <div className="px-6 py-4 bg-slate-900/[0.02] dark:bg-white/[0.03] flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={onClose}
                  className="px-5 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 ios-btn-glass rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[42px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading || !splFile || !roxFile}
                  className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-medium text-white ios-btn-primary disabled:opacity-45 rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[42px]"
                >
                  {uploading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  {uploading
                    ? 'Uploading…'
                    : submission.status === 'completed'
                      ? 'Replace & Publish Files'
                      : 'Upload & Release to Teacher'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
