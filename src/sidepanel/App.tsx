import {
  Archive,
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowRight,
  Broom,
  CaretRight,
  Check,
  CheckCircle,
  ClockCounterClockwise,
  DownloadSimple,
  EnvelopeOpen,
  Export,
  Funnel,
  GearSix,
  Info,
  ListChecks,
  Moon,
  Pause,
  Play,
  Plus,
  Prohibit,
  ShieldCheck,
  SignOut,
  Sun,
  Trash,
  UploadSimple,
  UserCircle,
  Warning,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { checkpointAction } from '../actions/journal';
import type { ActionBatch, AppSettings, MessageMetadata, Recommendation, ScanCheckpoint } from '../domain/types';
import { connectGmail, disconnectGmail, getConnectedAccount, type ConnectedAccount, type GmailLabelStats } from '../gmail/auth';
import { createBlockedSenderFilter } from '../gmail/api';
import { createScanCheckpoint, runMetadataScan, type ScanProgress } from '../gmail/scanner';
import { executeSafeWrite } from '../gmail/write-gateway';
import { DEFAULT_RULES, evaluateMessage } from '../rules/engine';
import {
  clearLocalDatabase,
  clearMessages,
  clearScans,
  getAllMessages,
  getLatestScan,
  getMetadataValue,
  getRecentActions,
  putMetadataValue,
  removeMessages,
} from '../storage/database';
import { clearSettings, exportSettings, getSettings, importSettings, saveSettings } from '../storage/settings';
import { executeUnsubscribe } from '../unsubscribe/actions';
import { detectUnsubscribe, groupSubscriptions, type UnsubscribeCandidate } from '../unsubscribe/detector';

type SectionId = 'dashboard' | 'scan' | 'rules' | 'review' | 'unsubscribe' | 'history' | 'protected' | 'settings';

interface ScanUiState {
  checkpoint: ScanCheckpoint | null;
  running: boolean;
  phase: ScanProgress['phase'] | null;
  error: string | null;
}

interface NavItem {
  id: SectionId;
  label: string;
  icon: ComponentType<{ size?: number; weight?: 'regular' | 'bold' | 'fill' }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: Broom },
  { id: 'scan', label: 'Scan', icon: EnvelopeOpen },
  { id: 'rules', label: 'Cleanup rules', icon: Funnel },
  { id: 'review', label: 'Review queue', icon: ListChecks },
  { id: 'unsubscribe', label: 'Unsubscribe', icon: Prohibit },
  { id: 'history', label: 'History & restore', icon: ClockCounterClockwise },
  { id: 'protected', label: 'Protected senders', icon: ShieldCheck },
  { id: 'settings', label: 'Settings', icon: GearSix },
];

export function App() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [section, setSection] = useState<SectionId>('dashboard');
  const [account, setAccount] = useState<ConnectedAccount | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionsVersion, setActionsVersion] = useState(0);
  const [dataVersion, setDataVersion] = useState(0);
  const [scan, setScan] = useState<ScanUiState>({ checkpoint: null, running: false, phase: null, error: null });
  const scanController = useRef<AbortController | null>(null);

  useEffect(() => {
    void Promise.all([getSettings(), getConnectedAccount(), getLatestScan()]).then(([saved, connected, latestScan]) => {
      setSettings(saved);
      setAccount(connected);
      setScan({ checkpoint: latestScan ?? null, running: false, phase: null, error: null });
      applyTheme(saved.theme);
    });
    return () => scanController.current?.abort();
  }, []);

  if (!settings) return <AppSkeleton />;

  async function updateSettings(next: AppSettings) {
    setSettings(next);
    applyTheme(next.theme);
    await saveSettings(next);
  }

  async function handleConnect() {
    setAuthBusy(true);
    setNotice(null);
    try {
      const connected = await connectGmail();
      await Promise.all([clearMessages(), clearScans()]);
      setAccount(connected);
      setScan({ checkpoint: null, running: false, phase: null, error: null });
      setDataVersion((value) => value + 1);
      setSection('dashboard');
      setNotice('Gmail connected. Start a metadata scan to build your real Review and Unsubscribe lists.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Gmail connection was not completed.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleDisconnect() {
    setAuthBusy(true);
    await disconnectGmail();
    setAccount(null);
    setAuthBusy(false);
    setNotice('Gmail disconnected. Local records remain until you erase them.');
  }

  async function handleStartScan() {
    if (!account || scanController.current) return;
    const resumable = scan.checkpoint && scan.checkpoint.status !== 'completed';
    const checkpoint = resumable ? scan.checkpoint! : createScanCheckpoint();
    if (!resumable) {
      await Promise.all([clearMessages(), clearScans()]);
      setDataVersion((value) => value + 1);
    }

    const controller = new AbortController();
    scanController.current = controller;
    setScan({ checkpoint: { ...checkpoint, status: 'running' }, running: true, phase: 'listing', error: null });
    try {
      const completed = await runMetadataScan(checkpoint, {
        signal: controller.signal,
        onProgress: (progress) => setScan((current) => ({
          checkpoint: {
            ...(current.checkpoint ?? checkpoint),
            analyzedCount: progress.analyzed,
            estimatedTotal: progress.estimatedTotal,
            updatedAt: new Date().toISOString(),
            status: progress.phase === 'complete' ? 'completed' : 'running',
          },
          running: progress.phase !== 'complete',
          phase: progress.phase,
          error: null,
        })),
      });
      setScan({ checkpoint: completed, running: false, phase: 'complete', error: null });
      setDataVersion((value) => value + 1);
      setNotice(`Metadata scan completed with ${completed.analyzedCount.toLocaleString()} real Gmail messages analyzed.`);
    } catch (error) {
      const latest = await getLatestScan();
      const wasPaused = controller.signal.aborted;
      setScan({
        checkpoint: latest ?? checkpoint,
        running: false,
        phase: null,
        error: wasPaused ? null : error instanceof Error ? error.message : 'The metadata scan was interrupted.',
      });
      setDataVersion((value) => value + 1);
    } finally {
      scanController.current = null;
    }
  }

  function handlePauseScan() {
    scanController.current?.abort();
  }

  if (!settings.onboardingComplete) {
    return <Onboarding onComplete={() => void updateSettings({ ...settings, onboardingComplete: true })} />;
  }

  return (
    <div className="min-h-[100dvh] bg-canvas text-ink">
      <aside className="app-rail" aria-label="Main navigation">
        <button className="brand-mark" onClick={() => setSection('dashboard')} aria-label="Sweeping Mail dashboard"><img src="/icons/icon128.png" alt="" /></button>
        <nav className="mt-8 grid gap-1">
          {NAV_ITEMS.map((item) => <NavButton key={item.id} item={item} active={section === item.id} onClick={() => setSection(item.id)} />)}
        </nav>
        <div className="mt-auto">
          <div className={`connection-dot ${account ? 'is-connected' : ''}`} title={account ? 'Gmail connected' : 'Gmail not connected'} />
        </div>
      </aside>

      <main className="app-main">
        <header className="app-header">
          <div>
            <p className="eyebrow">{account ? 'Local Gmail workspace' : 'Connect Gmail to begin'}</p>
            <h1 className="mt-1 text-[1.65rem] font-semibold tracking-[-0.04em]">{NAV_ITEMS.find((item) => item.id === section)?.label}</h1>
          </div>
          <AccountControl account={account} busy={authBusy} onConnect={handleConnect} onDisconnect={handleDisconnect} />
        </header>

        {notice && <InlineNotice onClose={() => setNotice(null)}>{notice}</InlineNotice>}

        <div className="mobile-nav">
          <label htmlFor="mobile-section" className="sr-only">Current section</label>
          <select id="mobile-section" value={section} onChange={(event) => setSection(event.target.value as SectionId)}>
            {NAV_ITEMS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </div>

        <div className="page-enter">
          {section === 'dashboard' && <Dashboard account={account} onNavigate={setSection} onConnect={handleConnect} />}
          {section === 'scan' && <ScanSection account={account} settings={settings} scan={scan} onConnect={handleConnect} onStart={handleStartScan} onPause={handlePauseScan} onNavigate={setSection} />}
          {section === 'rules' && <RulesSection settings={settings} dataVersion={dataVersion} onChange={updateSettings} />}
          {section === 'review' && <ReviewSection account={account} settings={settings} dataVersion={dataVersion} onAction={() => { setActionsVersion((value) => value + 1); setDataVersion((value) => value + 1); }} />}
          {section === 'unsubscribe' && <UnsubscribeSection account={account} dataVersion={dataVersion} />}
          {section === 'history' && <HistorySection refreshKey={actionsVersion} />}
          {section === 'protected' && <ProtectedSection settings={settings} onChange={updateSettings} />}
          {section === 'settings' && <SettingsSection settings={settings} account={account} onChange={updateSettings} onDisconnect={handleDisconnect} />}
        </div>
      </main>
    </div>
  );
}

function Onboarding({ onComplete }: { onComplete: () => void }) {
  const [step, setStep] = useState(0);
  const steps = [
    {
      eyebrow: 'Private by design',
      title: 'Clean Gmail without handing over your inbox.',
      copy: 'Sweeping Mail works on this device. There is no product account, backend database, advertising profile, or AI in the MVP.',
      visual: <PrivacyDiagram />,
    },
    {
      eyebrow: 'A safer cleanup path',
      title: 'Review first. Trash only when you decide.',
      copy: 'Recommendations enter a review queue. Protected messages override cleanup rules, and every change is recorded locally for restoration.',
      visual: <SafetySteps />,
    },
    {
      eyebrow: 'You stay in control',
      title: 'Gmail access begins only after you connect.',
      copy: 'Authorization uses Google OAuth for Gmail message changes and exact-sender filters. You can disconnect Gmail and erase all local extension data at any time.',
      visual: <PermissionList />,
    },
  ];
  const item = steps[step];
  return (
    <main className="onboarding-shell">
      <div className="onboarding-copy">
        <div className="wordmark"><span className="brand-mark static"><img src="/icons/icon128.png" alt="" /></span><span>Sweeping Mail</span></div>
        <div className="my-auto py-10">
          <p className="eyebrow text-accent">{item.eyebrow}</p>
          <h1 className="mt-4 max-w-[18ch] text-4xl font-semibold leading-[1.02] tracking-[-0.055em] md:text-5xl">{item.title}</h1>
          <p className="mt-5 max-w-[54ch] text-base leading-7 text-muted">{item.copy}</p>
        </div>
        <div className="flex items-center justify-between gap-4">
          <div className="flex gap-1.5" aria-label={`Step ${step + 1} of ${steps.length}`}>
            {steps.map((_, index) => <span key={index} className={`step-dot ${index === step ? 'is-active' : ''}`} />)}
          </div>
          <button className="button-primary" onClick={() => step === steps.length - 1 ? onComplete() : setStep(step + 1)}>
            {step === steps.length - 1 ? 'Open Sweeping Mail' : 'Continue'} <ArrowRight size={16} weight="bold" />
          </button>
        </div>
      </div>
      <div className="onboarding-visual" key={step}>{item.visual}</div>
    </main>
  );
}

function Dashboard({ account, onNavigate, onConnect }: { account: ConnectedAccount | null; onNavigate: (id: SectionId) => void; onConnect: () => void }) {
  if (account) return <ConnectedDashboard account={account} onNavigate={onNavigate} />;
  return <EmptyStateWithAction icon={UserCircle} title="Connect Gmail to begin" copy="Sweeping Mail shows only data from the Gmail account you authorize. No sample mailbox is loaded." action="Connect Gmail" onAction={onConnect} />;
}

function ConnectedDashboard({ account, onNavigate }: { account: ConnectedAccount; onNavigate: (id: SectionId) => void }) {
  const labels = account.labels;
  const labelRows = [
    ['Social', labels.CATEGORY_SOCIAL],
    ['Updates', labels.CATEGORY_UPDATES],
    ['Forums', labels.CATEGORY_FORUMS],
    ['Personal', labels.CATEGORY_PERSONAL],
    ['Spam', labels.SPAM],
    ['Drafts', labels.DRAFT],
    ['Sent', labels.SENT],
    ['Trash', labels.TRASH],
    ['Starred', labels.STARRED],
    ['Important', labels.IMPORTANT],
  ] as const;

  return (
    <section className="content-stack">
      <div className="connected-strip">
        <div className="flex items-center gap-3">
          <span className="live-dot" />
          <div><p className="font-medium">Live Gmail totals</p><p className="mt-0.5 text-xs text-muted">{account.emailAddress} · refreshed {new Date(account.loadedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</p></div>
        </div>
        <button className="button-quiet" onClick={() => onNavigate('scan')}>Run detailed analysis <CaretRight size={14} /></button>
      </div>

      <div className="metric-grid">
        <Metric label="Total mail" value={account.messagesTotal.toLocaleString()} note={`${account.threadsTotal.toLocaleString()} conversations`} />
        <Metric label="Inbox" value={formatLabelTotal(labels.INBOX)} note={`${labels.INBOX.messagesUnread.toLocaleString()} unread`} />
        <Metric label="Promotions" value={formatLabelTotal(labels.CATEGORY_PROMOTIONS)} note={`${labels.CATEGORY_PROMOTIONS.messagesUnread.toLocaleString()} unread`} accent />
        <Metric label="Unread" value={formatLabelTotal(labels.UNREAD)} note="across the mailbox" />
      </div>

      <div className="dashboard-grid">
        <section className="focus-panel">
          <div className="flex items-start justify-between gap-4">
            <div><p className="eyebrow">Mailbox composition</p><h2 className="section-title">Real counts from Gmail labels</h2></div>
            <span className="status-chip"><CheckCircle size={14} weight="fill" />Connected</span>
          </div>
          <div className="mailbox-label-grid mt-6">
            {labelRows.map(([label, stats]) => <MailboxLabelRow key={label} label={label} total={formatLabelTotal(stats)} unread={stats.messagesUnread} available={stats.available} />)}
          </div>
        </section>

        <aside className="sender-panel connected-next-step">
          <p className="eyebrow">Next safe step</p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight">Analyze message metadata</h2>
          <p className="mt-3 text-sm leading-6 text-muted">These totals are already real. A detailed scan is still needed for senders, mailing lists, age, size, protection decisions, and cleanup recommendations.</p>
          <div className="mt-5 border-y border-line py-4 text-xs leading-5 text-muted">
            <p>Scanning reads approved headers and labels only.</p>
            <p className="mt-2">It cannot modify Gmail or contact unsubscribe links.</p>
          </div>
          <button className="button-primary mt-5 w-full" onClick={() => onNavigate('scan')}>Start detailed analysis <ArrowRight size={16} weight="bold" /></button>
        </aside>
      </div>
    </section>
  );
}

function ScanSection({ account, settings, scan, onConnect, onStart, onPause, onNavigate }: { account: ConnectedAccount | null; settings: AppSettings; scan: ScanUiState; onConnect: () => void; onStart: () => void; onPause: () => void; onNavigate: (id: SectionId) => void }) {
  const checkpoint = scan.checkpoint;
  const complete = checkpoint?.status === 'completed';
  const resumable = Boolean(checkpoint && !complete && checkpoint.analyzedCount > 0);
  const estimated = Math.max(checkpoint?.estimatedTotal ?? 0, checkpoint?.analyzedCount ?? 0);
  const progress = complete ? 100 : estimated > 0 ? Math.min(99, Math.round(((checkpoint?.analyzedCount ?? 0) / estimated) * 100)) : scan.running ? 1 : 0;

  return (
    <section className="content-stack">
      <div className="scan-hero">
        <div>
          <p className="eyebrow">Metadata only</p>
          <h2 className="mt-3 max-w-[19ch] text-3xl font-semibold leading-tight tracking-[-0.045em]">See what can be cleaned before anything changes.</h2>
          <p className="mt-4 max-w-[58ch] text-sm leading-6 text-muted">The scanner reads sender, subject, date, Gmail labels, estimated size, and recognized list headers. It does not download normal message bodies.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            {!account ? <button className="button-primary" onClick={onConnect}>Connect Gmail</button> : null}
            {account && <button className="button-primary" onClick={onStart} disabled={scan.running}>
              {scan.running ? <><ArrowClockwise className="spin" size={16} />Scanning Gmail</> : resumable ? <><Play size={16} weight="bold" />Resume metadata scan</> : <><EnvelopeOpen size={16} weight="bold" />{complete ? 'Scan Gmail again' : 'Start metadata scan'}</>}
            </button>}
          </div>
        </div>
        <div className="scan-mascot">
          <div className="mascot-halo" aria-hidden="true" />
          <img src="/icons/icon256.png" alt="SweepMail squirrel carrying envelopes and a broom" />
          <span className="mascot-label label-one">Metadata only</span>
          <span className="mascot-label label-two">Stays local</span>
        </div>
      </div>

      {checkpoint && (
        <section className="progress-panel">
          <div className="flex items-start justify-between gap-4">
            <div><p className="font-medium">{complete ? 'Metadata scan complete' : scan.running ? 'Analyzing Gmail metadata' : scan.error ? 'Scan needs attention' : 'Scan paused safely'}</p><p className="mt-1 text-xs text-muted">{(checkpoint.analyzedCount ?? 0).toLocaleString()} analyzed{estimated > 0 ? ` of about ${estimated.toLocaleString()}` : ''} · progress is saved across navigation</p></div>
            <span className="mono-value text-sm">{progress}%</span>
          </div>
          <div className="progress-track mt-5"><span style={{ transform: `scaleX(${progress / 100})` }} /></div>
          <div className="mt-5 flex gap-2">
            {scan.running && <button className="button-secondary button-small" onClick={onPause}><Pause size={14} weight="bold" />Pause</button>}
            {!scan.running && !complete && <button className="button-secondary button-small" onClick={onStart}><Play size={14} weight="bold" />Resume</button>}
            {complete && <><span className="success-line"><CheckCircle size={16} weight="fill" />No Gmail data was modified</span><button className="button-secondary button-small" onClick={() => onNavigate('review')}>Open review queue</button></>}
          </div>
          {scan.error && <p className="mt-4 text-xs leading-5 text-red-700">{scan.error} Your checkpoint is still available for a safe retry.</p>}
        </section>
      )}

      <section className="border-t border-line pt-6">
        <p className="eyebrow">Protection active during analysis</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <SafetyLine title="Sensitive subjects" detail={`${settings.protection.keywords.length} protection terms`} />
          <SafetyLine title="Explicit importance" detail="Starred and important mail" />
          <SafetyLine title="Personal conversations" detail="Replies and frequent interaction" />
          <SafetyLine title="Gmail exclusions" detail="Sent, Drafts, Spam, and Trash" />
        </div>
      </section>
    </section>
  );
}

function RulesSection({ settings, dataVersion, onChange }: { settings: AppSettings; dataVersion: number; onChange: (settings: AppSettings) => Promise<void> }) {
  const [messages, setMessages] = useState<MessageMetadata[]>([]);
  useEffect(() => { void getAllMessages().then((items) => setMessages(items.filter(isRealMessage))); }, [dataVersion]);
  const matchCounts = useMemo(() => Object.fromEntries(DEFAULT_RULES.map((rule) => [
    rule.id,
    messages.filter((message) => evaluateMessage(message, settings.protection, [rule]).ruleId === rule.id).length,
  ])), [messages, settings.protection]);

  async function toggleRule(ruleId: string) {
    const enabled = settings.enabledRuleIds.includes(ruleId);
    await onChange({
      ...settings,
      enabledRuleIds: enabled ? settings.enabledRuleIds.filter((id) => id !== ruleId) : [...settings.enabledRuleIds, ruleId],
    });
  }

  return (
    <section className="content-stack">
      <div className="section-intro">
        <div><p className="eyebrow">Deterministic, explainable</p><h2 className="section-title">Default cleanup recipes</h2><p className="section-copy">A recipe needs multiple positive signals. Protection rules always run first.</p></div>
        <button className="button-secondary" disabled title="Available in the advanced-rules release gate"><Plus size={16} weight="bold" />New rule</button>
      </div>
      <div className="rule-list">
        {DEFAULT_RULES.map((rule, index) => (
          <article className="rule-row" key={rule.id} style={{ '--index': index } as CSSProperties}>
            <div className="rule-number">{String(index + 1).padStart(2, '0')}</div>
            <div><div className="flex flex-wrap items-center gap-2"><h3 className="font-medium">{rule.name}</h3><span className="status-chip">{rule.recommendedAction.replaceAll('_', ' ')}</span></div><p className="mt-2 max-w-[68ch] text-sm leading-6 text-muted">{rule.explanation}</p><p className="mt-3 text-xs text-faint">Requires {rule.minimumPositiveSignals}+ signals · {matchCounts[rule.id] ?? 0} current mailbox matches</p></div>
            <button className={`switch ${settings.enabledRuleIds.includes(rule.id) ? 'is-on' : ''}`} role="switch" aria-checked={settings.enabledRuleIds.includes(rule.id)} aria-label={`${rule.name} enabled`} onClick={() => void toggleRule(rule.id)}><span /></button>
          </article>
        ))}
      </div>
      <div className="safety-callout"><ShieldCheck size={20} weight="fill" /><div><p className="font-medium">Automatic recipes stop at Review</p><p className="mt-1 text-sm leading-6 text-muted">They cannot move messages to Trash. Archive, Trash, and unsubscribe actions always require a separate user decision.</p></div></div>
    </section>
  );
}

function ReviewSection({ account, settings, dataVersion, onAction }: { account: ConnectedAccount | null; settings: AppSettings; dataVersion: number; onAction: () => void }) {
  const [messages, setMessages] = useState<MessageMetadata[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(50);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMessages(null);
    void getAllMessages().then((items) => setMessages(items.filter(isRealMessage)));
  }, [dataVersion]);

  const activeRules = useMemo(() => DEFAULT_RULES.filter((rule) => settings.enabledRuleIds.includes(rule.id)), [settings.enabledRuleIds]);
  const records = useMemo(() => (messages ?? []).map((message) => ({ message, recommendation: evaluateMessage(message, settings.protection, activeRules) })), [messages, settings.protection, activeRules]);
  const candidates = records.filter((record) => record.recommendation.status === 'recommended');

  async function approveReview() {
    const chosen = candidates.filter(({ message }) => selected.includes(message.id)).map(({ message }) => message);
    if (chosen.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const userGestureAt = Date.now();
      const { batch, preview } = await checkpointAction('apply_review', chosen, userGestureAt);
      const result = await executeSafeWrite({
        action: 'apply_review',
        source: 'user_action',
        messageIds: chosen.map((message) => message.id),
        protectedMessageIds: [],
        preview,
        journalCheckpointId: batch.id,
        userGestureAt,
      });
      const succeeded = result.items.filter((item) => item.status === 'succeeded').map((item) => item.messageId);
      await removeMessages(succeeded);
      setMessages((current) => current?.filter((message) => !succeeded.includes(message.id)) ?? []);
      setPreviewOpen(false);
      setSelected([]);
      setOutcome(result.failureCount > 0 ? `${succeeded.length} messages entered Review; ${result.failureCount} failed and remain unchanged.` : `${succeeded.length} real Gmail messages were added to SweepingMail/Review.`);
      onAction();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The review action failed.');
    } finally {
      setBusy(false);
    }
  }

  if (!account) return <EmptyState icon={UserCircle} title="Connect Gmail first" copy="Review suggestions are generated only from the connected mailbox." />;
  if (!messages) return <ListSkeleton />;
  if (outcome) return <SuccessState title="Review queue updated" copy={outcome} onReset={() => setOutcome(null)} />;
  if (messages.length === 0) return <EmptyState icon={EnvelopeOpen} title="Run a metadata scan first" copy="The Review queue stays empty until real Gmail metadata has been scanned." />;
  if (candidates.length === 0) return <EmptyState icon={ShieldCheck} title="No current cleanup recommendations" copy="The enabled rules did not find any unprotected messages with enough independent cleanup signals." />;

  return (
    <section className="content-stack">
      <div className="section-intro"><div><p className="eyebrow">Exact-message review</p><h2 className="section-title">Why each message was selected</h2><p className="section-copy">Every row is a real scanned Gmail message that passed an enabled rule after protection checks.</p></div><span className="count-badge">{candidates.length} candidates</span></div>
      <div className="review-list">
        {candidates.slice(0, visibleCount).map(({ message, recommendation }) => (
          <label className="review-row" key={message.id}>
            <input type="checkbox" checked={selected.includes(message.id)} onChange={(event) => setSelected((current) => event.target.checked ? [...current, message.id] : current.filter((id) => id !== message.id))} />
            <MessageRow message={message} recommendation={recommendation} />
          </label>
        ))}
      </div>
      {visibleCount < candidates.length && <button className="button-secondary mx-auto" onClick={() => setVisibleCount((value) => value + 50)}>Show 50 more</button>}
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="sticky-action-bar">
        <p><span className="mono-value">{selected.length}</span> selected</p>
        <button className="button-primary" disabled={selected.length === 0 || busy} onClick={() => setPreviewOpen(true)}>Preview action <ArrowRight size={16} weight="bold" /></button>
      </div>
      {previewOpen && <PreviewDialog messages={candidates.filter(({ message }) => selected.includes(message.id)).map(({ message }) => message)} allMessages={messages} reviewDays={settings.reviewPeriodDays} busy={busy} onCancel={() => setPreviewOpen(false)} onConfirm={() => void approveReview()} />}
    </section>
  );
}

interface SubscriptionGroup {
  key: string;
  candidate: UnsubscribeCandidate;
  count: number;
  unreadPercent: number;
}

function UnsubscribeSection({ account, dataVersion }: { account: ConnectedAccount | null; dataVersion: number }) {
  const [messages, setMessages] = useState<MessageMetadata[] | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const accountKey = account?.emailAddress.trim().toLowerCase() ?? 'disconnected';
    void Promise.all([
      getAllMessages(),
      getMetadataValue<string[]>(`unsubscribed-groups:${accountKey}`, []),
      getMetadataValue<string[]>(`blocked-senders:${accountKey}`, []),
    ]).then(([items, unsubscribed, blockedSenders]) => {
      setMessages(items.filter(isRealMessage));
      setDismissed(unsubscribed);
      setBlocked(blockedSenders);
    });
  }, [account?.emailAddress, dataVersion]);

  const lists = useMemo<SubscriptionGroup[]>(() => {
    if (!messages) return [];
    const priority: Record<UnsubscribeCandidate['method'], number> = { one_click: 3, open_https_page: 2, mailto_draft: 1, none: 0 };
    return [...groupSubscriptions(messages).entries()].flatMap(([key, group]) => {
      const candidates = group.filter((message) => Boolean(message.headers.listUnsubscribe)).map(detectUnsubscribe).sort((left, right) => priority[right.method] - priority[left.method]);
      const candidate = candidates[0];
      if (!candidate || candidate.method === 'none' || dismissed.includes(key)) return [];
      const unread = group.filter((message) => message.labelIds.includes('UNREAD')).length;
      return [{ key, candidate, count: group.length, unreadPercent: Math.round((unread / group.length) * 100) }];
    }).sort((left, right) => right.count - left.count);
  }, [messages, dismissed]);

  async function unsubscribe(list: SubscriptionGroup) {
    const detail = list.candidate.method === 'one_click' ? 'send the verified one-click request' : 'open the sender’s unsubscribe page or email draft';
    if (!window.confirm(`Unsubscribe from ${list.candidate.listName}? Sweeping Mail will ${detail}.`)) return;
    setBusyKey(`unsubscribe:${list.key}`);
    setError(null);
    setFeedback(null);
    try {
      const result = await executeUnsubscribe(list.candidate);
      if (result === 'completed') {
        const next = [...new Set([...dismissed, list.key])];
        setDismissed(next);
        await putMetadataValue(`unsubscribed-groups:${account!.emailAddress.trim().toLowerCase()}`, next);
        setFeedback(`Unsubscribe request completed for ${list.candidate.listName}.`);
      } else {
        setFeedback(`The unsubscribe destination for ${list.candidate.listName} opened in a new tab for you to finish.`);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unsubscribe failed.');
    } finally {
      setBusyKey(null);
    }
  }

  async function blockSender(list: SubscriptionGroup) {
    const sender = list.candidate.senderAddress;
    if (!window.confirm(`Block ${sender}? Future messages from this exact address will be moved to Gmail Trash by a new Gmail filter.`)) return;
    setBusyKey(`block:${list.key}`);
    setError(null);
    setFeedback(null);
    try {
      await createBlockedSenderFilter(sender);
      const next = [...new Set([...blocked, sender])];
      setBlocked(next);
      await putMetadataValue(`blocked-senders:${account!.emailAddress.trim().toLowerCase()}`, next);
      setFeedback(`${sender} is blocked. Gmail will move future matching messages to Trash.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Blocking the sender failed.');
    } finally {
      setBusyKey(null);
    }
  }

  if (!account) return <EmptyState icon={UserCircle} title="Connect Gmail first" copy="Sender and subscription records are never filled with sample data." />;
  if (!messages) return <ListSkeleton />;
  if (messages.length === 0) return <EmptyState icon={EnvelopeOpen} title="Run a metadata scan first" copy="Actual senders and unsubscribe headers appear here after scanning Gmail metadata." />;
  return (
    <section className="content-stack">
      <div className="section-intro"><div><p className="eyebrow">Recognized headers only</p><h2 className="section-title">Mailing lists, grouped safely</h2><p className="section-copy">Detection never opens a URL or sends a request. Every list is processed separately after confirmation.</p></div></div>
      <div className="subscription-list">
        {lists.map((list) => (
          <article className="subscription-row" key={list.key}>
            <div className="sender-glyph">{list.candidate.listName.split(' ').map((word) => word[0]).slice(0, 2).join('')}</div>
            <div className="min-w-0"><h3 className="truncate font-medium">{list.candidate.listName}</h3><p className="mt-1 truncate text-xs text-muted">{list.candidate.senderAddress}</p></div>
            <div className="subscription-stat"><span>{list.count}</span><small>messages</small></div>
            <div className="subscription-stat"><span>{list.unreadPercent}%</span><small>unread</small></div>
            <span className={`method-chip ${list.candidate.oneClickEligible ? 'safe' : 'neutral'}`}>{list.candidate.oneClickEligible && <Check size={12} weight="bold" />}{formatUnsubscribeMethod(list.candidate.method)}</span>
            <div className="subscription-actions">
              <button className="button-secondary button-small" disabled={busyKey !== null} onClick={() => void unsubscribe(list)}>{busyKey === `unsubscribe:${list.key}` ? <ArrowClockwise className="spin" size={14} /> : <Prohibit size={14} />}Unsubscribe</button>
              <button className="button-danger button-small" disabled={busyKey !== null || blocked.includes(list.candidate.senderAddress)} onClick={() => void blockSender(list)}>{busyKey === `block:${list.key}` ? <ArrowClockwise className="spin" size={14} /> : <ShieldCheck size={14} />}{blocked.includes(list.candidate.senderAddress) ? 'Blocked' : 'Block'}</button>
            </div>
          </article>
        ))}
      </div>
      {lists.length === 0 && <EmptyState icon={CheckCircle} title="No supported mailing-list senders found" copy="The scan did not find a safe HTTPS or email unsubscribe target in recognized List-Unsubscribe headers." />}
      {feedback && <div className="safety-callout"><CheckCircle size={20} weight="fill" /><p className="text-sm leading-6">{feedback}</p></div>}
      {error && <div className="warning-line"><Warning size={18} weight="fill" /><p>{error}</p></div>}
      <div className="safety-callout"><Info size={20} weight="fill" /><div><p className="font-medium">Every sender and count comes from this Gmail scan</p><p className="mt-1 text-sm leading-6 text-muted">Verified one-click requests run only after your confirmation. Block creates an exact-sender Gmail filter that moves future messages to Trash.</p></div></div>
    </section>
  );
}

function HistorySection({ refreshKey }: { refreshKey: number }) {
  const [actions, setActions] = useState<ActionBatch[] | null>(null);
  useEffect(() => { void getRecentActions().then(setActions); }, [refreshKey]);
  if (!actions) return <ListSkeleton />;
  if (actions.length === 0) return <EmptyState icon={ClockCounterClockwise} title="No cleanup actions yet" copy="Every journaled Review, archive, Trash, and restore action will appear here with its local recovery record." />;
  return (
    <section className="content-stack">
      <div className="section-intro"><div><p className="eyebrow">Local action journal</p><h2 className="section-title">Recovery starts with a complete record</h2></div><button className="button-secondary"><Export size={16} />Export manifest</button></div>
      <div className="history-list">
        {actions.map((action) => (
          <article className="history-row" key={action.id}>
            <div className="history-icon"><Archive size={18} /></div>
            <div><p className="font-medium capitalize">{action.action.replaceAll('_', ' ')}</p><p className="mt-1 text-xs text-muted">{new Date(action.createdAt).toLocaleString()} · {action.items.length} messages</p></div>
            <span className="status-chip">{action.status.replaceAll('_', ' ')}</span>
            <button className="button-quiet" disabled={action.status === 'restored'}><ArrowCounterClockwise size={14} />Restore</button>
          </article>
        ))}
      </div>
    </section>
  );
}

function ProtectedSection({ settings, onChange }: { settings: AppSettings; onChange: (settings: AppSettings) => Promise<void> }) {
  const [sender, setSender] = useState('');
  const [domain, setDomain] = useState('');
  async function add(kind: 'senders' | 'domains', value: string) {
    const normalized = value.trim().toLowerCase();
    if (!normalized) return;
    await onChange({ ...settings, protection: { ...settings.protection, [kind]: [...new Set([...settings.protection[kind], normalized])] } });
    if (kind === 'senders') setSender('');
    else setDomain('');
  }
  async function remove(kind: 'senders' | 'domains', value: string) {
    await onChange({ ...settings, protection: { ...settings.protection, [kind]: settings.protection[kind].filter((item) => item !== value) } });
  }
  return (
    <section className="content-stack">
      <div className="section-intro"><div><p className="eyebrow">Runs before cleanup</p><h2 className="section-title">Your explicit protection list</h2><p className="section-copy">An exact sender or domain on this list cannot enter an automatic cleanup batch.</p></div></div>
      <div className="settings-grid">
        <ProtectionEditor title="Protected senders" placeholder="alerts@example.com" value={sender} onValue={setSender} items={settings.protection.senders} onAdd={() => void add('senders', sender)} onRemove={(value) => void remove('senders', value)} />
        <ProtectionEditor title="Protected domains" placeholder="university.example" value={domain} onValue={setDomain} items={settings.protection.domains} onAdd={() => void add('domains', domain)} onRemove={(value) => void remove('domains', value)} />
      </div>
      <section className="border-t border-line pt-6"><div className="flex items-center justify-between"><div><h3 className="font-medium">Sensitive subject protection</h3><p className="mt-1 text-sm text-muted">{settings.protection.keywords.length} local terms across finance, security, education, travel, health, legal, and work.</p></div><span className="status-chip"><ShieldCheck size={14} weight="bold" />Active</span></div></section>
    </section>
  );
}

function SettingsSection({ settings, account, onChange, onDisconnect }: { settings: AppSettings; account: ConnectedAccount | null; onChange: (settings: AppSettings) => Promise<void>; onDisconnect: () => Promise<void> }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  async function downloadSettings() {
    downloadText('sweeping-mail-settings.json', await exportSettings());
  }
  async function uploadSettings(file?: File) {
    if (!file) return;
    try { await onChange(await importSettings(await file.text())); setMessage('Settings imported.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Settings could not be imported.'); }
  }
  async function erase() {
    await clearLocalDatabase();
    await clearSettings();
    setMessage('All local extension data was erased. Reload to restore safe defaults.');
  }
  return (
    <section className="content-stack">
      {message && <InlineNotice onClose={() => setMessage(null)}>{message}</InlineNotice>}
      <SettingsGroup title="Appearance" description="Stored only in Chrome local storage.">
        <div className="segmented-control">
          {(['light', 'dark', 'system'] as const).map((theme) => <button key={theme} className={settings.theme === theme ? 'is-active' : ''} onClick={() => void onChange({ ...settings, theme })}>{theme === 'light' ? <Sun size={15} /> : theme === 'dark' ? <Moon size={15} /> : <GearSix size={15} />}{theme}</button>)}
        </div>
      </SettingsGroup>
      <SettingsGroup title="Review period" description="How long reviewed messages should wait before you consider Trash.">
        <select className="select-control" value={settings.reviewPeriodDays} onChange={(event) => void onChange({ ...settings, reviewPeriodDays: Number(event.target.value) as AppSettings['reviewPeriodDays'] })}>
          {[1, 3, 7, 14].map((days) => <option key={days} value={days}>{days} {days === 1 ? 'day' : 'days'}</option>)}
        </select>
      </SettingsGroup>
      <SettingsGroup title="Gmail connection" description={account ? `Connected as ${account.emailAddress}` : 'No Gmail account connected.'}>
        <button className="button-secondary" disabled={!account} onClick={() => void onDisconnect()}><SignOut size={16} />Disconnect Gmail</button>
      </SettingsGroup>
      <SettingsGroup title="Import and export" description="The settings file contains preferences and protection lists, never OAuth tokens or email bodies.">
        <div className="flex flex-wrap gap-2"><button className="button-secondary" onClick={() => void downloadSettings()}><DownloadSimple size={16} />Export settings</button><button className="button-secondary" onClick={() => fileInput.current?.click()}><UploadSimple size={16} />Import settings</button><input ref={fileInput} className="sr-only" type="file" accept="application/json" onChange={(event) => void uploadSettings(event.target.files?.[0])} /></div>
      </SettingsGroup>
      <SettingsGroup title="Erase local data" description="Removes settings, cached scan metadata, checkpoints, history, and unsubscribe records from this browser profile.">
        <button className="button-danger" onClick={() => void erase()}><Trash size={16} />Delete all local extension data</button>
      </SettingsGroup>
    </section>
  );
}

function NavButton({ item, active, onClick }: { item: NavItem; active: boolean; onClick: () => void }) {
  const Icon = item.icon;
  return <button className={`nav-button ${active ? 'is-active' : ''}`} onClick={onClick} aria-label={item.label} title={item.label}><Icon size={19} weight={active ? 'fill' : 'regular'} /></button>;
}

function AccountControl({ account, busy, onConnect, onDisconnect }: { account: ConnectedAccount | null; busy: boolean; onConnect: () => void; onDisconnect: () => void }) {
  return account ? <button className="account-button" onClick={onDisconnect} disabled={busy}><span className="account-avatar">{account.emailAddress.slice(0, 1).toUpperCase()}</span><span className="account-copy"><strong>Connected</strong><small>{account.emailAddress}</small></span><SignOut size={15} /></button> : <button className="button-secondary" onClick={onConnect} disabled={busy}>{busy ? <ArrowClockwise className="spin" size={16} /> : <UserCircle size={16} />}{busy ? 'Connecting' : 'Connect Gmail'}</button>;
}

function Metric({ label, value, note, accent = false }: { label: string; value: string; note: string; accent?: boolean }) {
  return <div className={`metric ${accent ? 'is-accent' : ''}`}><p className="eyebrow">{label}</p><p className="metric-value">{value}</p><p className="text-xs text-muted">{note}</p></div>;
}

function MailboxLabelRow({ label, total, unread, available }: { label: string; total: string; unread: number; available: boolean }) {
  return <div className="mailbox-label-row"><div><p className="font-medium">{label}</p><p className="mt-0.5 text-[0.68rem] text-muted">{available ? `${unread.toLocaleString()} unread` : 'Count unavailable'}</p></div><span>{total}</span></div>;
}

function MessageRow({ message, recommendation, compact = false }: { message: MessageMetadata; recommendation: Recommendation; compact?: boolean }) {
  return (
    <div className={`message-row ${compact ? 'is-compact' : ''}`}>
      <div className="sender-glyph">{message.senderName.split(' ').map((word) => word[0]).slice(0, 2).join('')}</div>
      <div className="min-w-0"><div className="flex items-center gap-2"><p className="truncate font-medium">{message.senderName}</p>{recommendation.status === 'protected' && <span className="protected-icon" title="Protected"><ShieldCheck size={14} weight="fill" /></span>}</div><p className="mt-1 truncate text-sm text-muted">{message.subject}</p>{!compact && <p className={`reason-line ${recommendation.status}`}><span />{recommendation.explanation}</p>}</div>
      <div className="message-meta"><span>{formatAge(message.receivedAt)}</span><small>{formatBytes(message.estimatedSize)}</small></div>
    </div>
  );
}

function SafetyLine({ title, detail }: { title: string; detail: string }) {
  return <div className="safety-line"><CheckCircle size={17} weight="fill" /><div><p className="text-sm font-medium">{title}</p><p className="mt-0.5 text-xs text-muted">{detail}</p></div></div>;
}

function ProtectionEditor({ title, placeholder, value, onValue, items, onAdd, onRemove }: { title: string; placeholder: string; value: string; onValue: (value: string) => void; items: string[]; onAdd: () => void; onRemove: (value: string) => void }) {
  return <section className="editor-panel"><h3 className="font-medium">{title}</h3><div className="input-action mt-4"><input value={value} placeholder={placeholder} onChange={(event) => onValue(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') onAdd(); }} aria-label={title} /><button onClick={onAdd} aria-label={`Add ${title}`}><Plus size={16} weight="bold" /></button></div><div className="tag-list mt-4">{items.length === 0 ? <p className="text-xs text-muted">No custom entries yet.</p> : items.map((item) => <span key={item}>{item}<button onClick={() => onRemove(item)} aria-label={`Remove ${item}`}><X size={11} weight="bold" /></button></span>)}</div></section>;
}

function SettingsGroup({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return <section className="settings-row"><div><h2 className="font-medium">{title}</h2><p className="mt-1 max-w-[58ch] text-sm leading-6 text-muted">{description}</p></div><div>{children}</div></section>;
}

function PreviewDialog({ messages, allMessages, reviewDays, busy, onCancel, onConfirm }: { messages: MessageMetadata[]; allMessages: MessageMetadata[]; reviewDays: number; busy: boolean; onCancel: () => void; onConfirm: () => void }) {
  const threads = new Map<string, number>();
  messages.forEach((message) => threads.set(message.threadId, (threads.get(message.threadId) ?? 0) + 1));
  const selectedIds = new Set(messages.map((message) => message.id));
  const mixed = messages.some((message) => allMessages.some((other) => other.threadId === message.threadId && !selectedIds.has(other.id)));
  const messageNoun = messages.length === 1 ? 'message' : 'messages';
  const threadNoun = threads.size === 1 ? 'conversation' : 'conversations';
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}><section className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="preview-title"><div className="flex items-start justify-between gap-4"><div><p className="eyebrow">Final preview</p><h2 id="preview-title" className="mt-2 text-2xl font-semibold tracking-tight">Add {messages.length} {messageNoun} to Review?</h2></div><button className="icon-button" onClick={onCancel} disabled={busy} aria-label="Close preview"><X size={18} /></button></div><div className="preview-facts"><Fact label="Action" value="Apply SweepingMail/Review label" /><Fact label="Recovery" value={`Review for ${reviewDays} days; original labels journaled`} /><Fact label="Estimated size" value={formatBytes(messages.reduce((sum, message) => sum + message.estimatedSize, 0))} /><Fact label="Threads" value={`${threads.size} ${threadNoun}; message-level action`} /></div>{mixed && <div className="warning-line"><Warning size={18} weight="fill" /><p><strong>Mixed thread detected.</strong> Only the selected message is included; replies in the same conversation remain untouched.</p></div>}<p className="mt-5 text-xs leading-5 text-muted">The exact message set and original Gmail labels are saved locally before the first Gmail modification request.</p><div className="mt-6 flex justify-end gap-2"><button className="button-secondary" onClick={onCancel} disabled={busy}>Cancel</button><button className="button-primary" onClick={onConfirm} disabled={busy}>{busy ? <ArrowClockwise className="spin" size={16} /> : <Check size={16} weight="bold" />}{busy ? 'Applying' : 'Confirm Gmail action'}</button></div></section></div>;
}

function Fact({ label, value }: { label: string; value: string }) { return <div><dt>{label}</dt><dd>{value}</dd></div>; }

function SuccessState({ title, copy, onReset }: { title: string; copy: string; onReset: () => void }) {
  return <section className="success-state"><div className="success-mark"><Check size={28} weight="bold" /></div><p className="eyebrow text-accent">Action complete</p><h2 className="mt-3 text-3xl font-semibold tracking-tight">{title}</h2><p className="mt-3 max-w-md text-sm leading-6 text-muted">{copy}</p><button className="button-secondary mt-6" onClick={onReset}><ArrowCounterClockwise size={16} />Return to queue</button></section>;
}

function EmptyState({ icon: Icon, title, copy }: { icon: ComponentType<{ size?: number }>; title: string; copy: string }) { return <section className="empty-state"><Icon size={28} /><h2 className="mt-4 text-xl font-semibold tracking-tight">{title}</h2><p className="mt-2 max-w-sm text-sm leading-6 text-muted">{copy}</p></section>; }
function EmptyStateWithAction({ icon: Icon, title, copy, action, onAction }: { icon: ComponentType<{ size?: number }>; title: string; copy: string; action: string; onAction: () => void }) { return <section className="empty-state"><Icon size={28} /><h2 className="mt-4 text-xl font-semibold tracking-tight">{title}</h2><p className="mt-2 max-w-sm text-sm leading-6 text-muted">{copy}</p><button className="button-primary mt-6" onClick={onAction}>{action}<ArrowRight size={16} weight="bold" /></button></section>; }

function InlineNotice({ children, onClose }: { children: ReactNode; onClose: () => void }) { return <div className="inline-notice"><Info size={16} weight="fill" /><p>{children}</p><button onClick={onClose} aria-label="Dismiss notice"><X size={14} /></button></div>; }

function AppSkeleton() { return <main className="min-h-[100dvh] bg-canvas p-7"><div className="skeleton h-3 w-24" /><div className="skeleton mt-4 h-8 w-48" /><div className="mt-10 grid grid-cols-2 gap-4"><div className="skeleton h-28" /><div className="skeleton h-28" /></div><div className="skeleton mt-7 h-64" /></main>; }
function ListSkeleton() { return <div className="grid gap-3">{[1, 2, 3].map((item) => <div className="skeleton h-20" key={item} />)}</div>; }

function PrivacyDiagram() { return <div className="visual-card"><div className="privacy-center"><ShieldCheck size={38} weight="fill" /><strong>On this device</strong><small>Settings · metadata · history</small></div><div className="boundary-label top">Gmail API</div><div className="boundary-label bottom">Local storage</div><div className="privacy-rule" /><p className="visual-footnote">No application server sits between you and Gmail.</p></div>; }
function SafetySteps() { return <div className="visual-card"><div className="flow-step"><span>01</span><div><strong>Scan metadata</strong><small>Read-only operation</small></div><CheckCircle size={18} weight="fill" /></div><div className="flow-line" /><div className="flow-step"><span>02</span><div><strong>Review exact messages</strong><small>Protected mail excluded</small></div><ShieldCheck size={18} weight="fill" /></div><div className="flow-line" /><div className="flow-step"><span>03</span><div><strong>You confirm</strong><small>Journal before change</small></div><ListChecks size={18} weight="fill" /></div></div>; }
function PermissionList() { return <div className="visual-card"><div className="permission-head"><UserCircle size={24} /><div><strong>Google authorization</strong><small>Requested when you connect</small></div></div><div className="permission-row"><Check size={14} weight="bold" /><span>Read Gmail metadata</span></div><div className="permission-row"><Check size={14} weight="bold" /><span>Apply labels and archive</span></div><div className="permission-row"><Check size={14} weight="bold" /><span>Block permission requested only when used</span></div><div className="permission-row denied"><X size={14} weight="bold" /><span>Permanent deletion</span></div></div>; }

function formatBytes(value: number): string { if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} GB`; if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`; return `${Math.max(1, Math.round(value / 1024))} KB`; }
function formatLabelTotal(stats: GmailLabelStats): string { return stats.available ? stats.messagesTotal.toLocaleString() : '—'; }
function formatAge(value: string): string { const days = Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000); if (days < 30) return `${days}d`; if (days < 365) return `${Math.floor(days / 30)}mo`; return `${(days / 365).toFixed(1)}y`; }
function formatUnsubscribeMethod(method: UnsubscribeCandidate['method']): string { return ({ one_click: 'Verified one-click', open_https_page: 'Secure page', mailto_draft: 'Email draft', none: 'Unavailable' })[method]; }
function isRealMessage(message: MessageMetadata): boolean { return !message.id.startsWith('mock-') && !message.senderAddress.endsWith('.example'); }
function applyTheme(theme: AppSettings['theme']) { const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches); document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }
function downloadText(name: string, text: string) { const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })); const link = document.createElement('a'); link.href = url; link.download = name; link.click(); URL.revokeObjectURL(url); }
