import { useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  onSnapshot,
  orderBy,
  query,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import {
  ExternalLink,
  FileUp,
  FolderDown,
  Loader2,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';
import type { SubmissionRecord } from './types';
import { checkIsAdmin } from './lib/submissions';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TeacherSubmitForm } from './components/TeacherSubmitForm';
import { SubmissionsList } from './components/SubmissionsList';
import { AdminUploadModal } from './components/AdminUploadModal';
import { PaymentSlipModal } from './components/PaymentSlipModal';

const VIDEO_GUIDE_URL =
  'https://drive.google.com/drive/folders/15LM_tDQOuOEG1G1FusC2NefIZVkFeAtp?usp=sharing';

const THEME_STORAGE_KEY = 'subs2extender-theme';
const SIDEBAR_STORAGE_KEY = 'subs2extender-sidebar-collapsed';

type ActiveTab = 'submit' | 'my-submissions' | 'admin-queue';

function mapSubmissionDoc(docSnap: QueryDocumentSnapshot): SubmissionRecord {
  const data = docSnap.data();
  return {
    id: docSnap.id,
    schoolCode: String(data.schoolCode ?? ''),
    schoolShortName: String(data.schoolShortName ?? ''),
    teacherUid: String(data.teacherUid ?? ''),
    teacherName: String(data.teacherName ?? ''),
    teacherEmail: String(data.teacherEmail ?? ''),
    status: data.status === 'completed' ? 'completed' : 'pending',
    rozFileName: String(data.rozFileName ?? ''),
    rozFileSize: Number(data.rozFileSize ?? 0),
    rozChunkCount: Number(data.rozChunkCount ?? 1),
    paymentSlipName: String(data.paymentSlipName ?? ''),
    paymentSlipMime:
      data.paymentSlipMime === 'image/png' || data.paymentSlipMime === 'image/webp'
        ? data.paymentSlipMime
        : 'image/jpeg',
    paymentSlipSize: Number(data.paymentSlipSize ?? 0),
    paymentSlipChunkCount: Number(data.paymentSlipChunkCount ?? 1),
    splFileName: typeof data.splFileName === 'string' ? data.splFileName : undefined,
    splFileSize: typeof data.splFileSize === 'number' ? data.splFileSize : undefined,
    splChunkCount: typeof data.splChunkCount === 'number' ? data.splChunkCount : undefined,
    roxFileName: typeof data.roxFileName === 'string' ? data.roxFileName : undefined,
    roxFileSize: typeof data.roxFileSize === 'number' ? data.roxFileSize : undefined,
    roxChunkCount: typeof data.roxChunkCount === 'number' ? data.roxChunkCount : undefined,
    adminNote: typeof data.adminNote === 'string' ? data.adminNote : undefined,
    processedByUid: typeof data.processedByUid === 'string' ? data.processedByUid : undefined,
    createdAt: data.createdAt ?? null,
    updatedAt: data.updatedAt ?? null,
    processedAt: data.processedAt ?? null,
  };
}

function sortByCreatedDesc(items: SubmissionRecord[]): SubmissionRecord[] {
  return [...items].sort((a, b) => {
    const aMs = a.createdAt ? a.createdAt.toMillis() : Date.now();
    const bMs = b.createdAt ? b.createdAt.toMillis() : Date.now();
    return bMs - aMs;
  });
}

function Subs2ExtenderWorkspace() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [roleChecked, setRoleChecked] = useState(false);

  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('submit');

  const [mySubmissions, setMySubmissions] = useState<SubmissionRecord[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);

  const [adminSubmissions, setAdminSubmissions] = useState<SubmissionRecord[]>([]);
  const [loadingAdmin, setLoadingAdmin] = useState(true);

  const [activeAdminModalSubmission, setActiveAdminModalSubmission] =
    useState<SubmissionRecord | null>(null);
  const [activeSlipSubmission, setActiveSlipSubmission] =
    useState<SubmissionRecord | null>(null);

  const [toastMessage, setToastMessage] = useState<string | null>(null);

  if (fatalError) {
    throw fatalError;
  }

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, String(sidebarCollapsed));
    } catch {
      // Ignore storage errors
    }
  }, [sidebarCollapsed]);

  const toggleDarkMode = () => setDarkMode((prev) => !prev);
  const toggleSidebar = () => setSidebarCollapsed((prev) => !prev);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setRoleChecked(false);
      if (!nextUser) {
        setIsAdmin(false);
        setRoleChecked(true);
        setMySubmissions([]);
        setAdminSubmissions([]);
        return;
      }

      try {
        const adminStatus = await checkIsAdmin(
          nextUser.uid,
          nextUser.email,
          nextUser.emailVerified,
        );
        setIsAdmin(adminStatus);
        setActiveTab(adminStatus ? 'admin-queue' : 'submit');
      } catch (err: unknown) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      } finally {
        setRoleChecked(true);
      }
    });
    return unsubscribe;
  }, []);

  // Live subscription for the signed-in teacher's own submissions
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !roleChecked || !uid) return;
    setLoadingMine(true);
    const path = 'submissions';
    const q = query(
      collection(db, path),
      where('teacherUid', '==', uid),
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const mapped = snapshot.docs.map(mapSubmissionDoc);
        setMySubmissions(sortByCreatedDesc(mapped));
        setLoadingMine(false);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch (wrapped) {
          setFatalError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      },
    );
    return unsubscribe;
  }, [authReady, roleChecked, uid]);

  // Live subscription for Admin Queue (all school submissions)
  useEffect(() => {
    if (!authReady || !roleChecked || !uid || !isAdmin) {
      setLoadingAdmin(false);
      return;
    }
    setLoadingAdmin(true);
    const path = 'submissions';
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const mapped = snapshot.docs.map(mapSubmissionDoc);
        setAdminSubmissions(mapped);
        setLoadingAdmin(false);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch (wrapped) {
          setFatalError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
        }
      },
    );
    return unsubscribe;
  }, [authReady, roleChecked, uid, isAdmin]);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const pendingAdminCount = useMemo(
    () => adminSubmissions.filter((s) => s.status === 'pending').length,
    [adminSubmissions],
  );

  const readyTeacherCount = useMemo(
    () => mySubmissions.filter((s) => s.status === 'completed').length,
    [mySubmissions],
  );

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Unable to sign in with Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  // Initial loading state
  if (!authReady || (user && !roleChecked)) {
    return (
      <div className="min-h-screen ios-canvas flex items-center justify-center">
        <div className="ios-glass-chrome px-5 py-3 rounded-full flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-200">
          <Loader2 className="w-4 h-4 animate-spin text-[#007AFF] dark:text-[#409CFF]" aria-hidden="true" />
          Loading Subs2extender…
        </div>
      </div>
    );
  }

  // Unauthenticated Sign-In Screen (Apple iOS 27 Liquid Glass)
  if (!user) {
    return (
      <div className="min-h-screen ios-canvas flex flex-col">
        <header className="sticky top-0 z-30 px-4 pt-3">
          <div className="max-w-5xl mx-auto h-14 px-5 ios-glass-chrome rounded-full flex items-center justify-between gap-8">
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 font-[var(--font-display)]">
              Subs2extender
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleDarkMode}
                aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                title={darkMode ? 'Light mode' : 'Dark mode'}
                className="w-9 h-9 rounded-full ios-btn-glass text-slate-700 dark:text-slate-200 flex items-center justify-center transition-all cursor-pointer shrink-0"
              >
                {darkMode ? (
                  <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
                ) : (
                  <Moon className="w-4 h-4 text-slate-700" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                disabled={signingIn}
                onClick={handleGoogleSignIn}
                className="px-4 py-2 text-xs font-medium text-white ios-btn-primary rounded-full transition-all cursor-pointer whitespace-nowrap shrink-0"
              >
                Sign In
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center">
          <div className="max-w-5xl w-full mx-auto px-6 py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-6">
              <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08]">
                School Timetable Extension &amp; File Delivery
              </h1>
              <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Submit your school code, timetable <span className="font-mono text-slate-900 dark:text-slate-100">.roz</span> file, and payment slip. Once processed by the administrator, download your <span className="font-mono text-slate-900 dark:text-slate-100">main.spl</span> and <span className="font-mono text-slate-900 dark:text-slate-100">*.rox</span> files directly.
              </p>

              <div className="ios-glass-surface rounded-[24px] divide-y divide-slate-900/[0.06] dark:divide-white/[0.08]">
                <div className="px-5 py-4 flex items-baseline gap-3.5">
                  <span className="text-xs font-mono font-semibold text-[#007AFF] dark:text-[#409CFF]">01</span>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">Teacher submits details</span> — Enter school code (<span className="font-mono text-slate-800 dark:text-slate-200">ABC1234</span>), short name (<span className="font-mono text-slate-800 dark:text-slate-200">SKAS</span>), upload <span className="font-mono text-slate-800 dark:text-slate-200">*.roz</span>, and attach payment slip.
                  </p>
                </div>
                <div className="px-5 py-4 flex items-baseline gap-3.5">
                  <span className="text-xs font-mono font-semibold text-[#007AFF] dark:text-[#409CFF]">02</span>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">Admin uploads 2 files</span> — Verifies slip and drops <span className="font-mono text-slate-800 dark:text-slate-200">main.spl</span> and <span className="font-mono text-slate-800 dark:text-slate-200">*.rox</span> inside the centered upload sheet.
                  </p>
                </div>
                <div className="px-5 py-4 flex items-baseline gap-3.5">
                  <span className="text-xs font-mono font-semibold text-[#007AFF] dark:text-[#409CFF]">03</span>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">Instant teacher download</span> — Grab both <span className="font-mono text-slate-800 dark:text-slate-200">main.spl</span> and <span className="font-mono text-slate-800 dark:text-slate-200">*.rox</span> from My Submissions.
                  </p>
                </div>
              </div>

              <div>
                <a
                  href={VIDEO_GUIDE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-800 dark:text-slate-100 ios-btn-glass rounded-full transition-all whitespace-nowrap min-h-[44px]"
                >
                  <PlayCircle className="w-4 h-4 text-[#007AFF] dark:text-[#409CFF] shrink-0" aria-hidden="true" />
                  <span>Lihat Video</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                </a>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="ios-glass-modal rounded-[30px] p-8 space-y-6">
                <div className="space-y-1.5">
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                    Sign in to Subs2extender
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                    Use your Google account to submit school files or access the admin upload queue.
                  </p>
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="text-xs text-[#D70015] dark:text-[#FF453A] bg-red-500/[0.08] dark:bg-red-500/[0.15] border border-red-500/20 dark:border-red-400/25 rounded-2xl px-4 py-3"
                  >
                    {authError}
                  </div>
                )}

                <button
                  type="button"
                  disabled={signingIn}
                  onClick={handleGoogleSignIn}
                  className="w-full h-12 inline-flex items-center justify-center gap-2.5 px-5 text-sm font-medium text-white ios-btn-primary disabled:opacity-55 rounded-full transition-all cursor-pointer"
                >
                  {signingIn && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  {signingIn ? 'Signing in…' : 'Continue with Google'}
                </button>

                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Teacher records are private to your account. Only authorized administrators can inspect incoming requests and upload output files.
                </p>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const breadcrumbTitle =
    activeTab === 'submit'
      ? 'Teacher Portal / New Request'
      : activeTab === 'my-submissions'
        ? 'Teacher Portal / My Submissions'
        : 'Administration / Queue';

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    shortLabel: string;
    icon: typeof FileUp;
    count?: number;
  }> = [
    ...(isAdmin
      ? [
          {
            id: 'admin-queue' as const,
            label: 'Admin Queue',
            shortLabel: 'Admin',
            icon: ShieldCheck,
            count: pendingAdminCount,
          },
        ]
      : []),
    {
      id: 'submit',
      label: 'Submit Request',
      shortLabel: 'Submit',
      icon: FileUp,
    },
    {
      id: 'my-submissions',
      label: 'My Submissions',
      shortLabel: 'Downloads',
      icon: FolderDown,
      count: readyTeacherCount > 0 ? readyTeacherCount : undefined,
    },
  ];

  const userInitial = (user.displayName || user.email || 'U').charAt(0).toUpperCase();

  return (
    <div className="min-h-screen ios-canvas flex">
      {/* Desktop Floating iPadOS 27 Liquid Glass Sidebar */}
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 p-4 sticky top-0 h-screen transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-[96px]' : 'w-[268px]'
        }`}
      >
        <div className="flex-1 ios-glass-chrome rounded-[28px] flex flex-col overflow-hidden">
          {sidebarCollapsed ? (
            <div className="py-3.5 px-2 flex flex-col items-center gap-2 border-b border-slate-900/[0.06] dark:border-white/[0.08]">
              <button
                type="button"
                onClick={toggleSidebar}
                aria-label="Expand sidebar"
                title="Expand sidebar"
                className="w-10 h-10 rounded-full ios-btn-glass text-slate-700 dark:text-slate-200 flex items-center justify-center transition-all cursor-pointer shrink-0"
              >
                <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={toggleDarkMode}
                aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="w-9 h-9 rounded-full ios-btn-glass text-slate-700 dark:text-slate-200 flex items-center justify-center transition-all cursor-pointer shrink-0"
              >
                {darkMode ? (
                  <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
                ) : (
                  <Moon className="w-4 h-4 text-slate-700" aria-hidden="true" />
                )}
              </button>
            </div>
          ) : (
            <div className="h-16 px-4 flex items-center justify-between gap-2 border-b border-slate-900/[0.06] dark:border-white/[0.08]">
              <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap font-[var(--font-display)] truncate">
                Subs2extender
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={toggleDarkMode}
                  aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                  title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  className="w-8 h-8 rounded-full ios-btn-glass text-slate-700 dark:text-slate-200 flex items-center justify-center transition-all cursor-pointer shrink-0"
                >
                  {darkMode ? (
                    <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  ) : (
                    <Moon className="w-3.5 h-3.5 text-slate-700" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={toggleSidebar}
                  aria-label="Minimise sidebar"
                  title="Minimise sidebar"
                  className="w-8 h-8 rounded-full ios-btn-glass text-slate-700 dark:text-slate-200 flex items-center justify-center transition-all cursor-pointer shrink-0"
                >
                  <PanelLeftClose className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          <nav
            className={`flex-1 min-h-0 flex flex-col overflow-hidden ${
              sidebarCollapsed ? 'p-2 items-center gap-1.5' : 'p-3 gap-1'
            }`}
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              const itemTitle =
                typeof item.count === 'number' && item.count > 0
                  ? `${item.label} (${item.count})`
                  : item.label;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-label={itemTitle}
                  title={sidebarCollapsed ? itemTitle : undefined}
                  className={`relative shrink-0 flex items-center text-sm font-medium rounded-2xl transition-colors cursor-pointer whitespace-nowrap min-h-[44px] ${
                    sidebarCollapsed
                      ? 'w-11 h-11 justify-center'
                      : 'w-full justify-between gap-3 px-3.5 py-2.5'
                  } ${
                    active
                      ? 'text-[#007AFF] dark:text-[#409CFF]'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.05]'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-active"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 bg-[#007AFF]/[0.1] dark:bg-[#0A84FF]/[0.18] rounded-2xl"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-3 min-w-0">
                    <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!sidebarCollapsed && typeof item.count === 'number' && item.count > 0 && (
                    <span className="relative z-10 text-xs font-mono tabular-nums font-semibold">
                      {item.count}
                    </span>
                  )}
                  {sidebarCollapsed && typeof item.count === 'number' && item.count > 0 && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 z-10 w-2 h-2 rounded-full bg-[#007AFF] dark:bg-[#409CFF]"
                    />
                  )}
                </button>
              );
            })}

            <div
              className={`pt-3 mt-2 border-t border-slate-900/[0.06] dark:border-white/[0.08] flex-1 min-h-0 flex flex-col ${
                sidebarCollapsed ? 'items-center w-full' : 'gap-2.5'
              }`}
            >
              <a
                href={VIDEO_GUIDE_URL}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Lihat Video"
                title={sidebarCollapsed ? 'Lihat Video' : undefined}
                className={`shrink-0 flex items-center text-sm font-medium text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05] rounded-2xl transition-colors whitespace-nowrap min-h-[44px] ${
                  sidebarCollapsed
                    ? 'w-11 h-11 justify-center'
                    : 'w-full justify-between gap-3 px-3.5 py-2.5'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <PlayCircle className="w-[18px] h-[18px] text-[#007AFF] dark:text-[#409CFF] shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && <span className="truncate">Lihat Video</span>}
                </span>
                {!sidebarCollapsed && (
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                )}
              </a>

              {!sidebarCollapsed && (
                <div className="flex-1 min-h-0 px-1 flex items-center justify-center">
                  <img
                    src="/assets/aistudio/ASC_SUBS_92a4342b.png"
                    alt="aSc Substitutions extended to 2027 preview"
                    referrerPolicy="no-referrer"
                    className="max-h-full max-w-full w-auto h-auto rounded-2xl border border-slate-900/[0.08] dark:border-white/[0.12] bg-white shadow-xs object-contain"
                  />
                </div>
              )}
            </div>
          </nav>

          <div
            className={`border-t border-slate-900/[0.06] dark:border-white/[0.08] ${
              sidebarCollapsed ? 'p-2.5 flex flex-col items-center gap-2.5' : 'p-4 space-y-3'
            }`}
          >
            <div
              className={`flex items-center min-w-0 ${sidebarCollapsed ? 'justify-center' : 'gap-3'}`}
              title={
                sidebarCollapsed
                  ? `${user.displayName || 'Signed-in User'} · ${user.email}`
                  : undefined
              }
            >
              <div className="w-9 h-9 rounded-full bg-slate-900/[0.08] dark:bg-white/[0.12] text-slate-800 dark:text-slate-100 font-semibold text-sm flex items-center justify-center shrink-0">
                {userInitial}
              </div>
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {user.displayName || 'Signed-in User'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {isAdmin ? 'Admin' : 'Teacher'} · {user.email}
                  </p>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign Out"
              title={sidebarCollapsed ? 'Sign Out' : undefined}
              className={`inline-flex items-center justify-center text-xs font-medium text-slate-700 dark:text-slate-200 ios-btn-glass rounded-full transition-all cursor-pointer whitespace-nowrap ${
                sidebarCollapsed ? 'w-10 h-10' : 'w-full gap-2 px-3 py-2 min-h-[38px]'
              }`}
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {!sidebarCollapsed && <span>Sign Out</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Floating Liquid Glass Top Header */}
        <header className="sticky top-0 z-30 px-4 pt-3 lg:px-8 lg:pt-4">
          <div className="max-w-5xl mx-auto h-14 px-4 sm:px-5 ios-glass-chrome rounded-full flex items-center justify-between gap-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 lg:hidden font-[var(--font-display)]">
                Subs2extender
              </span>
              <span className="text-slate-300 dark:text-slate-600 lg:hidden" aria-hidden="true">
                /
              </span>
              <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 truncate">
                {breadcrumbTitle}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={toggleDarkMode}
                aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                title={darkMode ? 'Light mode' : 'Dark mode'}
                className="w-8 h-8 rounded-full bg-slate-900/[0.06] hover:bg-slate-900/[0.12] dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-slate-700 dark:text-slate-200 flex items-center justify-center lg:hidden cursor-pointer shrink-0"
              >
                {darkMode ? (
                  <Sun className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                ) : (
                  <Moon className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
              {activeTab !== 'submit' ? (
                <button
                  type="button"
                  onClick={() => setActiveTab('submit')}
                  className="px-4 py-1.5 text-xs font-medium text-white ios-btn-primary rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[34px]"
                >
                  New Request
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setActiveTab('my-submissions')}
                  className="px-4 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 ios-btn-glass rounded-full transition-all cursor-pointer whitespace-nowrap min-h-[34px]"
                >
                  Downloads ({mySubmissions.length})
                </button>
              )}
              <button
                type="button"
                onClick={handleSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="w-8 h-8 rounded-full bg-slate-900/[0.06] hover:bg-slate-900/[0.12] dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-slate-600 dark:text-slate-300 flex items-center justify-center lg:hidden cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Workspace Viewport */}
        <main className="flex-1 px-4 pt-6 pb-24 lg:px-8 lg:pt-7 lg:pb-12">
          <div className="max-w-5xl mx-auto space-y-6">
            <AnimatePresence>
              {toastMessage && (
                <motion.div
                  key="toast"
                  initial={{ opacity: 0, y: -8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                  role="status"
                  className="ios-glass-chrome rounded-2xl px-4 py-3 text-sm text-[#1E8E3E] dark:text-[#30D158] flex items-center justify-between gap-4"
                >
                  <span className="font-medium">{toastMessage}</span>
                  <button
                    type="button"
                    onClick={() => setToastMessage(null)}
                    aria-label="Dismiss message"
                    className="w-7 h-7 rounded-full hover:bg-slate-900/[0.06] dark:hover:bg-white/[0.1] flex items-center justify-center text-slate-500 dark:text-slate-400 cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
              {activeTab === 'submit' && (
                <motion.div
                  key="tab-submit"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  className="space-y-6"
                >
                  <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                    <div>
                      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                        Submit School Extension Request
                      </h1>
                      <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                        Enter your school code, short name, timetable <span className="font-mono text-slate-900 dark:text-slate-100">.roz</span> file, and payment slip image.
                      </p>
                    </div>
                    <a
                      href={VIDEO_GUIDE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 ios-btn-glass rounded-full transition-all whitespace-nowrap shrink-0 self-start sm:self-auto min-h-[40px]"
                    >
                      <PlayCircle className="w-4 h-4 text-[#007AFF] dark:text-[#409CFF] shrink-0" aria-hidden="true" />
                      <span>Lihat Video</span>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                    </a>
                  </div>
                  <TeacherSubmitForm
                    onSubmitted={() => {
                      setToastMessage(
                        'Request submitted. Track status and download files in My Submissions.',
                      );
                    }}
                  />
                </motion.div>
              )}

              {activeTab === 'my-submissions' && (
                <motion.div
                  key="tab-mine"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  className="space-y-6"
                >
                  <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
                    <div>
                      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                        My Submissions &amp; Downloads
                      </h1>
                      <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                        Download your processed <span className="font-mono text-slate-900 dark:text-slate-100">main.spl</span> and <span className="font-mono text-slate-900 dark:text-slate-100">*.rox</span> files as soon as Admin completes your request.
                      </p>
                    </div>
                    <a
                      href={VIDEO_GUIDE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 ios-btn-glass rounded-full transition-all whitespace-nowrap shrink-0 self-start sm:self-auto min-h-[40px]"
                    >
                      <PlayCircle className="w-4 h-4 text-[#007AFF] dark:text-[#409CFF] shrink-0" aria-hidden="true" />
                      <span>Lihat Video</span>
                      <ExternalLink className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                    </a>
                  </div>
                  <SubmissionsList
                    mode="teacher"
                    submissions={mySubmissions}
                    loading={loadingMine}
                    onViewPaymentSlip={(sub) => setActiveSlipSubmission(sub)}
                    onCreateNew={() => setActiveTab('submit')}
                  />
                </motion.div>
              )}

              {activeTab === 'admin-queue' && isAdmin && (
                <motion.div
                  key="tab-admin"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  className="space-y-6"
                >
                  <div>
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                      Admin Fulfillment Queue
                    </h1>
                    <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                      Inspect school <span className="font-mono text-slate-900 dark:text-slate-100">.roz</span> files and payment slips, then open the centered upload sheet to publish <span className="font-mono text-slate-900 dark:text-slate-100">main.spl</span> and <span className="font-mono text-slate-900 dark:text-slate-100">*.rox</span>.
                    </p>
                  </div>
                  <SubmissionsList
                    mode="admin"
                    submissions={adminSubmissions}
                    loading={loadingAdmin}
                    onViewPaymentSlip={(sub) => setActiveSlipSubmission(sub)}
                    onOpenAdminUpload={(sub) => setActiveAdminModalSubmission(sub)}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </main>
      </div>

      {/* Mobile Floating iOS 27 Liquid Glass Tab Dock */}
      <nav
        aria-label="Primary navigation"
        className="fixed bottom-3 left-4 right-4 z-30 lg:hidden"
      >
        <div className="max-w-md mx-auto h-14 p-1.5 ios-glass-chrome rounded-full grid auto-cols-fr grid-flow-col items-center gap-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative h-full rounded-full flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap px-3 ${
                  active ? 'text-[#007AFF] dark:text-[#409CFF]' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-tab-active"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute inset-0 bg-[#007AFF]/[0.12] dark:bg-[#0A84FF]/[0.2] rounded-full"
                  />
                )}
                <Icon className="relative z-10 w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="relative z-10">{item.shortLabel}</span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span className="relative z-10 font-mono text-[11px] tabular-nums font-semibold">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Centered Liquid Glass Admin 2-File Upload Popup Window */}
      <AdminUploadModal
        submission={activeAdminModalSubmission}
        onClose={() => setActiveAdminModalSubmission(null)}
        onViewPaymentSlip={(sub) => setActiveSlipSubmission(sub)}
        onCompleted={() => {
          setToastMessage('main.spl and .rox uploaded. The teacher can now download both files.');
        }}
      />

      {/* Centered Liquid Glass Payment Slip Image Viewer */}
      <PaymentSlipModal
        submission={activeSlipSubmission}
        onClose={() => setActiveSlipSubmission(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <Subs2ExtenderWorkspace />
    </ErrorBoundary>
  );
}
