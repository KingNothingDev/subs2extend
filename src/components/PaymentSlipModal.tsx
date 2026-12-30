import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, Loader2, X } from 'lucide-react';
import type { SubmissionRecord } from '../types';
import { fetchSubmissionFileBlob } from '../lib/submissions';
import { formatFileSize, triggerBlobDownload } from '../lib/files';

interface PaymentSlipModalProps {
  submission: SubmissionRecord | null;
  onClose: () => void;
}

export function PaymentSlipModal({ submission, onClose }: PaymentSlipModalProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [blobRef, setBlobRef] = useState<Blob | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!submission) return;
    let active = true;
    let createdUrl: string | null = null;

    setLoading(true);
    setError(null);
    setImageUrl(null);
    setBlobRef(null);

    fetchSubmissionFileBlob(
      submission.id,
      'payment_slip',
      submission.paymentSlipMime,
      submission.paymentSlipChunkCount,
    )
      .then((blob) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobRef(blob);
        setImageUrl(createdUrl);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load payment slip image.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [submission]);

  useEffect(() => {
    if (!submission) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submission, onClose]);

  return (
    <AnimatePresence>
      {submission && (
        <motion.div
          key="payment-slip-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 dark:bg-black/65 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="payment-slip-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            key="payment-slip-sheet"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="w-full max-w-2xl ios-glass-modal rounded-[28px] overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-900/[0.06] dark:border-white/[0.08]">
              <div className="min-w-0">
                <h2
                  id="payment-slip-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  Payment Slip · <span className="font-mono">{submission.schoolCode}</span> ({submission.schoolShortName})
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                  {submission.paymentSlipName} · {formatFileSize(submission.paymentSlipSize)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {blobRef && (
                  <button
                    type="button"
                    onClick={() => triggerBlobDownload(blobRef, submission.paymentSlipName)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 ios-btn-glass rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[38px]"
                  >
                    <Download className="w-3.5 h-3.5 text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
                    Save Image
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close payment slip viewer"
                  className="w-9 h-9 rounded-full bg-slate-900/[0.06] hover:bg-slate-900/[0.12] dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-slate-900/[0.03] dark:bg-black/25 p-6 flex items-center justify-center min-h-[340px]">
              {loading && (
                <div className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-300">
                  <Loader2 className="w-4 h-4 animate-spin text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
                  Loading payment slip…
                </div>
              )}
              {!loading && error && (
                <p className="text-sm text-[#D70015] dark:text-[#FF453A] text-center max-w-md">{error}</p>
              )}
              {!loading && !error && imageUrl && (
                <img
                  src={imageUrl}
                  alt={`Payment slip for ${submission.schoolCode} ${submission.schoolShortName}`}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[68vh] object-contain rounded-2xl border border-white/90 dark:border-white/15 shadow-lg bg-white"
                />
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
