import React, { useEffect, useMemo, useState } from 'react';
import { User, onAuthStateChanged, signOut } from 'firebase/auth';
import {
  Calendar as CalendarIcon,
  Layers,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Moon,
  Plus,
  Settings as SettingsIcon,
  Sun,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { CalendarView } from './components/CalendarView';
import { DashboardView } from './components/DashboardView';
import { RenewalFormModal } from './components/RenewalFormModal';
import { RenewalsView } from './components/RenewalsView';
import { SettingsAndPlansView } from './components/SettingsAndPlansView';
import { auth } from './firebase';
import {
  clearAllRenewalsInFirestore,
  createRenewalInFirestore,
  deleteRenewalInFirestore,
  dismissAlertInFirestore,
  ensureUserProfile,
  importRenewalsInFirestore,
  markRenewedInFirestore,
  seedSampleRenewalsInFirestore,
  subscribeRenewals,
  subscribeUserProfile,
  updateReminderPreferences,
  updateRenewalInFirestore,
  updateUserPreferences,
} from './services/firestoreService';
import {
  CurrencyCode,
  LanguageCode,
  ReminderSettings,
  RenewalRecord,
  RenewalStatus,
  UserProfile,
} from './types/renewly';
import { getTranslations } from './utils/i18n';
import {
  calculateNextExpirationDate,
  getActiveReminderAlerts,
} from './utils/renewalLogic';
import { getDefaultReminders, getInitialTheme } from './utils/storage';

type ActiveTab = 'overview' | 'renewals' | 'calendar' | 'settings';

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => getInitialTheme());
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [, setAuthRefreshTick] = useState(0);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [reminders, setReminders] = useState<ReminderSettings>(() =>
    getDefaultReminders()
  );
  const [dismissedAlertIds, setDismissedAlertIds] = useState<string[]>([]);
  const [records, setRecords] = useState<RenewalRecord[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [asyncError, setAsyncError] = useState<Error | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [settingsSection, setSettingsSection] = useState<
    'profile' | 'reminders' | 'plans' | 'data'
  >('profile');
  const [renewalsStatusFilter, setRenewalsStatusFilter] = useState<
    'All' | RenewalStatus
  >('All');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RenewalRecord | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // If a Firestore listener throws, rethrow inside render so ErrorBoundary handles it cleanly
  if (asyncError) {
    throw asyncError;
  }

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('renewly_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Sync RTL / LTR direction on <html>
  useEffect(() => {
    const lang = profile?.language ?? 'en';
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [profile?.language]);

  // Subscribe to Firebase Authentication state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setRecords([]);
        setDismissedAlertIds([]);
      }
    });
    return unsubscribe;
  }, []);

  // Ensure user profile & subscribe to Firestore collections strictly when auth is ready and email is verified
  const uid = firebaseUser?.uid ?? null;
  const emailVerified = Boolean(firebaseUser?.emailVerified);
  useEffect(() => {
    if (!authReady || !uid || !firebaseUser || !emailVerified) return;

    let unsubProfile: (() => void) | undefined;
    let unsubRenewals: (() => void) | undefined;
    let cancelled = false;

    setDataLoading(true);
    ensureUserProfile(firebaseUser)
      .then(() => {
        if (cancelled) return;
        unsubProfile = subscribeUserProfile(
          uid,
          (docData) => {
            if (docData) {
              setProfile(docData.profile);
              setReminders(docData.reminders);
              setDismissedAlertIds(docData.dismissedAlertIds);
            }
            setDataLoading(false);
          },
          (err) => setAsyncError(err)
        );

        unsubRenewals = subscribeRenewals(
          uid,
          (items) => {
            setRecords(items);
          },
          (err) => setAsyncError(err)
        );
      })
      .catch((err) => {
        setAsyncError(err instanceof Error ? err : new Error(String(err)));
      });

    return () => {
      cancelled = true;
      unsubProfile?.();
      unsubRenewals?.();
    };
  }, [authReady, uid, firebaseUser, emailVerified]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  const alerts = useMemo(
    () => getActiveReminderAlerts(records, reminders, dismissedAlertIds),
    [records, reminders, dismissedAlertIds]
  );

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleOpenAddModal = () => {
    setEditingRecord(null);
    setIsModalOpen(true);
  };

  const handleEditRecord = (record: RenewalRecord) => {
    setEditingRecord(record);
    setIsModalOpen(true);
  };

  const handleSaveRecord = async (
    data: Omit<RenewalRecord, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!uid) return;
    if (editingRecord) {
      await updateRenewalInFirestore(uid, editingRecord.id, data);
      showToast(`Updated "${data.name}"`);
    } else {
      await createRenewalInFirestore(uid, data);
      showToast(`Added "${data.name}"`);
    }
    setIsModalOpen(false);
    setEditingRecord(null);
  };

  const handleDeleteRecord = async (recordId: string) => {
    if (!uid) return;
    await deleteRenewalInFirestore(uid, recordId);
    showToast('Renewal record deleted');
  };

  const handleMarkRenewed = async (record: RenewalRecord) => {
    if (!uid) return;
    const nextDate = calculateNextExpirationDate(
      record.expirationDate,
      record.renewalFrequency
    );
    await markRenewedInFirestore(uid, record.id, nextDate);
    showToast(`Renewed "${record.name}" through ${nextDate}`);
  };

  const handleDismissAlert = async (alertId: string) => {
    if (!uid) return;
    const next = Array.from(new Set([...dismissedAlertIds, alertId]));
    await dismissAlertInFirestore(uid, next);
  };

  const handleUpdateProfile = async (patch: {
    name: string;
    email: string;
    companyName: string;
    billingCycle: 'monthly' | 'annual';
    preferredCurrency: CurrencyCode;
    language: LanguageCode;
  }) => {
    if (!uid) return;
    await updateUserPreferences(uid, patch);
    showToast('Account settings saved');
  };

  const handleUpdateReminders = async (next: ReminderSettings) => {
    if (!uid) return;
    await updateReminderPreferences(uid, next);
    showToast('Reminder settings updated');
  };

  const handleLoadSampleData = async () => {
    if (!uid || records.length > 0) return;
    await seedSampleRenewalsInFirestore(uid);
    showToast('Loaded 5 sample renewal records');
  };

  const handleImportRecords = async (imported: RenewalRecord[]) => {
    if (!uid) return;
    await importRenewalsInFirestore(uid, imported);
    showToast(`Imported ${imported.length} record(s)`);
  };

  const handleClearAllRecords = async () => {
    if (!uid) return;
    await clearAllRenewalsInFirestore(uid, records);
    showToast('Workspace cleared');
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setActiveTab('overview');
  };

  // Auth loading state
  if (!authReady || (firebaseUser && emailVerified && dataLoading && !profile)) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm font-medium text-slate-600 dark:text-slate-300">
          <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <span>Loading Renewly workspace...</span>
        </div>
      </div>
    );
  }

  // Unauthenticated or unverified Email/Password gate
  if (!firebaseUser) {
    return <AuthGate theme={theme} onToggleTheme={toggleTheme} />;
  }

  if (!emailVerified) {
    return (
      <AuthGate
        theme={theme}
        onToggleTheme={toggleTheme}
        unverifiedUser={firebaseUser}
        onVerificationChecked={(verifiedUser) => {
          setFirebaseUser(verifiedUser);
          setAuthRefreshTick((n) => n + 1);
        }}
      />
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm font-medium text-slate-600 dark:text-slate-300">
          <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <span>Preparing your Renewly profile...</span>
        </div>
      </div>
    );
  }

  const t = getTranslations(profile.language);

  const navItems: { id: ActiveTab; label: string; icon: React.ReactNode }[] = [
    {
      id: 'overview',
      label: t.overview,
      icon: <LayoutDashboard className="w-5 h-5 lg:w-4 lg:h-4" />,
    },
    {
      id: 'renewals',
      label: t.renewals,
      icon: <ListChecks className="w-5 h-5 lg:w-4 lg:h-4" />,
    },
    {
      id: 'calendar',
      label: t.calendar,
      icon: <CalendarIcon className="w-5 h-5 lg:w-4 lg:h-4" />,
    },
    {
      id: 'settings',
      label: t.settings,
      icon: <SettingsIcon className="w-5 h-5 lg:w-4 lg:h-4" />,
    },
  ];

  const activeTitle =
    navItems.find((item) => item.id === activeTab)?.label ?? 'Renewly';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <span className="text-lg font-bold tracking-tight">Renewly</span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[42px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-400 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              {profile.name}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {profile.companyName || profile.email}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:ps-64 flex flex-col min-w-0">
        {/* Top Bar (3-Zone Contract, compact on mobile) */}
        <header className="sticky top-0 z-30 h-14 sm:h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-8 flex items-center justify-between gap-4 pt-safe">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Layers className="w-3.5 h-3.5" />
            </div>
            <h1 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white truncate">
              {activeTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={handleOpenAddModal}
              className="min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{t.addRenewal}</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-8 py-5 sm:py-7 pb-24 lg:pb-10">
          {activeTab === 'overview' && (
            <DashboardView
              records={records}
              alerts={alerts}
              preferredCurrency={profile.preferredCurrency}
              language={profile.language}
              onAddNew={handleOpenAddModal}
              onEditRecord={handleEditRecord}
              onMarkRenewed={handleMarkRenewed}
              onDismissAlert={handleDismissAlert}
              onNavigateToRenewals={(status) => {
                if (status) setRenewalsStatusFilter(status);
                setActiveTab('renewals');
              }}
              onLoadSampleData={() => void handleLoadSampleData()}
            />
          )}

          {activeTab === 'renewals' && (
            <RenewalsView
              records={records}
              plan={profile.plan}
              language={profile.language}
              statusFilter={renewalsStatusFilter}
              onStatusFilterChange={setRenewalsStatusFilter}
              onAddNew={handleOpenAddModal}
              onEditRecord={handleEditRecord}
              onDeleteRecord={(id) => void handleDeleteRecord(id)}
              onMarkRenewed={(rec) => void handleMarkRenewed(rec)}
              onOpenPlans={() => {
                setSettingsSection('plans');
                setActiveTab('settings');
              }}
            />
          )}

          {activeTab === 'calendar' && (
            <CalendarView
              records={records}
              onEditRecord={handleEditRecord}
              onMarkRenewed={(rec) => void handleMarkRenewed(rec)}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsAndPlansView
              key={`${settingsSection}_${profile.createdAt}_${profile.name}_${profile.preferredCurrency}_${profile.language}`}
              profile={profile}
              records={records}
              reminders={reminders}
              theme={theme}
              initialSection={settingsSection}
              onToggleTheme={toggleTheme}
              onUpdateProfile={handleUpdateProfile}
              onUpdateReminders={handleUpdateReminders}
              onLoadSampleData={handleLoadSampleData}
              onImportRecords={handleImportRecords}
              onClearAllRecords={handleClearAllRecords}
              onSignOut={handleSignOut}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Navigation (< lg) */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-4 h-16 items-center">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'text-blue-600 dark:text-blue-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {item.icon}
                <span className="text-[11px] font-medium tracking-tight">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Add / Edit Renewal Modal */}
      <RenewalFormModal
        isOpen={isModalOpen}
        editingRecord={editingRecord}
        preferredCurrency={profile.preferredCurrency}
        plan={profile.plan}
        currentCount={records.length}
        onClose={() => {
          setIsModalOpen(false);
          setEditingRecord(null);
        }}
        onSave={(data) => void handleSaveRecord(data)}
        onOpenPlans={() => {
          setSettingsSection('plans');
          setActiveTab('settings');
        }}
      />

      {/* Non-blocking Action Toast */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs sm:text-sm font-medium shadow-lg"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
