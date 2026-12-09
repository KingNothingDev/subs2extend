import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileCode2,
  Image as ImageIcon,
  Loader2,
  QrCode,
  Upload,
  X,
} from 'lucide-react';
import { VALIDATION } from '../types';
import { createTeacherSubmission } from '../lib/submissions';
import { formatFileSize } from '../lib/files';

interface TeacherSubmitFormProps {
  onSubmitted: () => void;
}

export function TeacherSubmitForm({ onSubmitted }: TeacherSubmitFormProps) {
  const [schoolCode, setSchoolCode] = useState('');
  const [schoolShortName, setSchoolShortName] = useState('');
  const [rozFile, setRozFile] = useState<File | null>(null);
  const [paymentSlipFile, setPaymentSlipFile] = useState<File | null>(null);
  const [slipPreviewUrl, setSlipPreviewUrl] = useState<string | null>(null);

  const [draggingRoz, setDraggingRoz] = useState(false);
  const [draggingSlip, setDraggingSlip] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState<{ label: string; percent: number } | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const rozInputRef = useRef<HTMLInputElement | null>(null);
  const slipInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!paymentSlipFile) {
      setSlipPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(paymentSlipFile);
    setSlipPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [paymentSlipFile]);

  useEffect(() => {
    if (!qrModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQrModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [qrModalOpen]);

  const handleSelectRoz = (file: File | null) => {
    setError(null);
    setSuccessMessage(null);
    if (!file) {
      setRozFile(null);
      return;
    }
    if (!VALIDATION.ROZ_FILE_REGEX.test(file.name)) {
      setError('Invalid timetable file. Please upload a file ending with the .roz extension.');
      return;
    }
    if (file.size <= 0 || file.size > VALIDATION.MAX_BINARY_FILE_BYTES) {
      setError('The .roz file must be between 1 byte and 10 MB.');
      return;
    }
    setRozFile(file);
  };

  const handleSelectSlip = (file: File | null) => {
    setError(null);
    setSuccessMessage(null);
    if (!file) {
      setPaymentSlipFile(null);
      return;
    }
    if (!file.type.startsWith('image/')) {
      setError('Invalid payment slip. Please upload an image file (JPG, PNG, or WEBP).');
      return;
    }
    if (file.size <= 0 || file.size > 15 * 1024 * 1024) {
      setError('Image file is too large. Please select an image under 15 MB.');
      return;
    }
    setPaymentSlipFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    const normalizedCode = schoolCode.trim().toUpperCase();
    const normalizedName = schoolShortName.trim();

    if (
      normalizedCode.length < VALIDATION.SCHOOL_CODE_MIN ||
      normalizedCode.length > VALIDATION.SCHOOL_CODE_MAX ||
      !VALIDATION.SCHOOL_CODE_REGEX.test(normalizedCode)
    ) {
      setError('Enter a valid school code using letters and numbers (example: ABC1234).');
      return;
    }
    if (
      normalizedName.length < VALIDATION.SCHOOL_SHORT_NAME_MIN ||
      normalizedName.length > VALIDATION.SCHOOL_SHORT_NAME_MAX ||
      !VALIDATION.SCHOOL_SHORT_NAME_REGEX.test(normalizedName)
    ) {
      setError('Enter a valid school short name (example: SKAS).');
      return;
    }
    if (!rozFile) {
      setError('Please upload your school *.roz file before submitting.');
      return;
    }
    if (!paymentSlipFile) {
      setError('Please upload your payment slip image before submitting.');
      return;
    }

    setSubmitting(true);
    setProgress({ label: 'Starting upload…', percent: 5 });

    try {
      await createTeacherSubmission({
        schoolCode: normalizedCode,
        schoolShortName: normalizedName,
        rozFile,
        paymentSlipFile,
        onProgress: (label, percent) => setProgress({ label, percent }),
      });

      setSuccessMessage(
        `Request for ${normalizedCode} (${normalizedName}) submitted. Once the admin uploads main.spl and your .rox file, both downloads will appear in My Submissions.`,
      );
      setSchoolCode('');
      setSchoolShortName('');
      setRozFile(null);
      setPaymentSlipFile(null);
      if (rozInputRef.current) rozInputRef.current.value = '';
      if (slipInputRef.current) slipInputRef.current.value = '';
      onSubmitted();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to submit request. Please try again.');
    } finally {
      setSubmitting(false);
      setProgress(null);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Group 01: School Identification */}
      <section className="ios-glass-surface rounded-[24px] p-6 md:p-7">
        <div className="mb-5">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            01. School Identification
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Enter your official school code and short abbreviation.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label
              htmlFor="school-code"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2"
            >
              School Code
            </label>
            <input
              id="school-code"
              type="text"
              value={schoolCode}
              onChange={(e) => setSchoolCode(e.target.value.toUpperCase())}
              maxLength={VALIDATION.SCHOOL_CODE_MAX}
              placeholder="ABC1234"
              disabled={submitting}
              autoComplete="off"
              className="w-full h-12 px-4 text-sm font-mono uppercase text-slate-900 dark:text-slate-100 bg-white/85 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/12 rounded-2xl placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-4 focus:ring-[#007AFF]/15 dark:focus:ring-[#0A84FF]/25 focus:border-[#007AFF] dark:focus:border-[#409CFF] disabled:opacity-60 transition-all"
            />
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Example: <span className="font-mono text-slate-700 dark:text-slate-200">ABC1234</span>
            </p>
          </div>

          <div>
            <label
              htmlFor="school-short-name"
              className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2"
            >
              School Name (Short)
            </label>
            <input
              id="school-short-name"
              type="text"
              value={schoolShortName}
              onChange={(e) => setSchoolShortName(e.target.value)}
              maxLength={VALIDATION.SCHOOL_SHORT_NAME_MAX}
              placeholder="SKAS"
              disabled={submitting}
              autoComplete="off"
              className="w-full h-12 px-4 text-sm text-slate-900 dark:text-slate-100 bg-white/85 dark:bg-white/[0.06] border border-slate-900/10 dark:border-white/12 rounded-2xl placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-4 focus:ring-[#007AFF]/15 dark:focus:ring-[#0A84FF]/25 focus:border-[#007AFF] dark:focus:border-[#409CFF] disabled:opacity-60 transition-all"
            />
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Example: <span className="font-mono text-slate-700 dark:text-slate-200">SKAS</span>
            </p>
          </div>
        </div>
      </section>

      {/* Group 02 & 03 Side-by-Side on Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Group 02: Timetable Source File */}
        <section className="ios-glass-surface rounded-[24px] p-6 md:p-7 flex flex-col">
          <div className="mb-5">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              02. Timetable File (<span className="font-mono font-medium">*.roz</span>)
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Upload your school <span className="font-mono text-slate-700 dark:text-slate-200">.roz</span> file (up to 10 MB).
            </p>
          </div>

          <input
            ref={rozInputRef}
            type="file"
            accept=".roz,.ROZ"
            className="sr-only"
            id="roz-file-input"
            disabled={submitting}
            onChange={(e) => handleSelectRoz(e.target.files?.[0] ?? null)}
          />

          <div className="flex-1 flex flex-col justify-center">
            {!rozFile ? (
              <label
                htmlFor="roz-file-input"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingRoz(true);
                }}
                onDragLeave={() => setDraggingRoz(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDraggingRoz(false);
                  handleSelectRoz(e.dataTransfer.files?.[0] ?? null);
                }}
                className={`flex flex-col items-center justify-center text-center px-6 py-9 rounded-[20px] border border-dashed cursor-pointer transition-all ${
                  draggingRoz
                    ? 'border-[#007AFF] bg-[#007AFF]/[0.08] dark:bg-[#0A84FF]/[0.14] scale-[1.01]'
                    : 'border-slate-900/15 dark:border-white/15 bg-white/55 dark:bg-white/[0.04] hover:bg-white/90 dark:hover:bg-white/[0.08] hover:border-[#007AFF]/50 dark:hover:border-[#409CFF]/60'
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 flex items-center justify-center mb-3">
                  <Upload className="w-5 h-5 text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
                </div>
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Select <span className="font-mono">.roz</span> file or drop here
                </span>
                <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Accepted format: <span className="font-mono">*.roz</span> · Max 10 MB
                </span>
              </label>
            ) : (
              <div className="flex items-center justify-between gap-4 p-4 bg-white/85 dark:bg-white/[0.06] border border-emerald-600/25 dark:border-emerald-400/30 rounded-[20px]">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-emerald-500/12 dark:bg-emerald-500/20 flex items-center justify-center shrink-0">
                    <FileCode2 className="w-5 h-5 text-[#1E8E3E] dark:text-[#30D158]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                      {rozFile.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatFileSize(rozFile.size)} · Ready to submit
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setRozFile(null);
                    if (rozInputRef.current) rozInputRef.current.value = '';
                  }}
                  aria-label="Remove .roz file"
                  className="w-9 h-9 rounded-full bg-slate-900/[0.06] hover:bg-slate-900/[0.12] dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Group 03: Payment Slip Image */}
        <section className="ios-glass-surface rounded-[24px] p-6 md:p-7 flex flex-col">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                03. Payment Slip (Image)
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Attach a screenshot or photo of your transfer receipt.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setQrModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 ios-btn-glass rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 min-h-[38px]"
            >
              <QrCode className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
              QR Code
            </button>
          </div>

          <input
            ref={slipInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/*"
            className="sr-only"
            id="payment-slip-input"
            disabled={submitting}
            onChange={(e) => handleSelectSlip(e.target.files?.[0] ?? null)}
          />

          <div className="flex-1 flex flex-col justify-center">
            {!paymentSlipFile ? (
              <label
                htmlFor="payment-slip-input"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingSlip(true);
                }}
                onDragLeave={() => setDraggingSlip(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDraggingSlip(false);
                  handleSelectSlip(e.dataTransfer.files?.[0] ?? null);
                }}
                className={`flex flex-col items-center justify-center text-center px-6 py-9 rounded-[20px] border border-dashed cursor-pointer transition-all ${
                  draggingSlip
                    ? 'border-[#007AFF] bg-[#007AFF]/[0.08] dark:bg-[#0A84FF]/[0.14] scale-[1.01]'
                    : 'border-slate-900/15 dark:border-white/15 bg-white/55 dark:bg-white/[0.04] hover:bg-white/90 dark:hover:bg-white/[0.08] hover:border-[#007AFF]/50 dark:hover:border-[#409CFF]/60'
                }`}
              >
                <div className="w-11 h-11 rounded-2xl bg-[#007AFF]/10 dark:bg-[#0A84FF]/20 flex items-center justify-center mb-3">
                  <ImageIcon className="w-5 h-5 text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
                </div>
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Upload payment slip image or drop here
                </span>
                <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  PNG, JPG, or WEBP · Auto-optimized
                </span>
                <div className="mt-3.5 pt-3 border-t border-slate-900/[0.08] dark:border-white/[0.1] w-full max-w-[220px] space-y-0.5 text-xs font-medium text-slate-700 dark:text-slate-200 tabular-nums">
                  <p>Pay in 2026 - RM25</p>
                  <p>Pay in 2027 - RM30</p>
                </div>
              </label>
            ) : (
              <div className="flex items-center justify-between gap-4 p-4 bg-white/85 dark:bg-white/[0.06] border border-emerald-600/25 dark:border-emerald-400/30 rounded-[20px]">
                <div className="flex items-center gap-3.5 min-w-0">
                  {slipPreviewUrl && (
                    <img
                      src={slipPreviewUrl}
                      alt="Selected payment slip preview"
                      referrerPolicy="no-referrer"
                      className="w-14 h-14 object-cover rounded-xl border border-slate-900/10 dark:border-white/15 bg-white shrink-0"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-mono font-medium text-slate-900 dark:text-slate-100 truncate">
                      {paymentSlipFile.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatFileSize(paymentSlipFile.size)} · Receipt attached
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setPaymentSlipFile(null);
                    if (slipInputRef.current) slipInputRef.current.value = '';
                  }}
                  aria-label="Remove payment slip image"
                  className="w-9 h-9 rounded-full bg-slate-900/[0.06] hover:bg-slate-900/[0.12] dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Submission Action Bar */}
      <div className="ios-glass-surface rounded-[24px] p-5 md:px-7 space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 text-sm text-[#D70015] dark:text-[#FF453A] bg-red-500/[0.08] dark:bg-red-500/[0.15] border border-red-500/20 dark:border-red-400/25 rounded-2xl px-4 py-3"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="flex items-start gap-2.5 text-sm text-[#1E8E3E] dark:text-[#30D158] bg-emerald-500/[0.09] dark:bg-emerald-500/[0.15] border border-emerald-600/20 dark:border-emerald-400/25 rounded-2xl px-4 py-3"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{successMessage}</span>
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

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Once processed by Admin, both <span className="font-mono text-slate-800 dark:text-slate-200">main.spl</span> and{' '}
            <span className="font-mono text-slate-800 dark:text-slate-200">*.rox</span> will unlock in My Submissions.
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-medium text-white ios-btn-primary disabled:opacity-55 rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0 min-h-[44px]"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {submitting ? 'Submitting…' : 'Submit Extension Request'}
          </button>
        </div>
      </div>

      {/* Centered Liquid Glass Payment QR Popup Window */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {qrModalOpen && (
              <motion.div
                key="qr-modal-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 dark:bg-black/65 backdrop-blur-md"
                role="dialog"
                aria-modal="true"
                aria-labelledby="payment-qr-modal-title"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setQrModalOpen(false);
                }}
              >
                <motion.div
                  key="qr-modal-sheet"
                  initial={{ opacity: 0, scale: 0.93, y: 14 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 8 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="w-full max-w-md ios-glass-modal rounded-[28px] overflow-hidden flex flex-col max-h-[92vh]"
                >
                  <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-900/[0.06] dark:border-white/[0.08]">
                    <div className="min-w-0">
                      <h2
                        id="payment-qr-modal-title"
                        className="text-base font-semibold text-slate-900 dark:text-slate-100"
                      >
                        Payment QR Code
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Scan DuitNow QR to pay, then upload your slip
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQrModalOpen(false)}
                      aria-label="Close QR code window"
                      className="w-9 h-9 rounded-full bg-slate-900/[0.06] hover:bg-slate-900/[0.12] dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="p-5 overflow-auto bg-slate-900/[0.025] dark:bg-black/25 flex items-center justify-center">
                    <img
                      src="/assets/aistudio/IMG_2105_49c91e9f.JPG"
                      alt="AEON Bank DuitNow Payment QR Code for xKINGx"
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[65vh] object-contain rounded-2xl border border-white/90 dark:border-white/15 shadow-lg bg-white"
                    />
                  </div>

                  <div className="px-6 py-4 bg-slate-900/[0.02] dark:bg-white/[0.03] border-t border-slate-900/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-3">
                    <a
                      href="/assets/aistudio/IMG_2105_49c91e9f.JPG"
                      download="Subs2extender_DuitNow_QR.jpg"
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 ios-btn-glass rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[38px]"
                    >
                      <Download className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
                      Save QR Image
                    </a>
                    <button
                      type="button"
                      onClick={() => setQrModalOpen(false)}
                      className="px-5 py-2 text-xs font-medium text-white ios-btn-primary rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[38px]"
                    >
                      Done
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </form>
  );
}
