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
import type { ActionBatch, AppSettings, MessageMetadata, Recommendation } from '../domain/types';
import { connectGmail, disconnectGmail, getConnectedAccount, type ConnectedAccount } from '../gmail/auth';
import { MOCK_MESSAGES } from '../mocks/messages';
import { DEFAULT_RULES, evaluateMessage } from '../rules/engine';
import { clearLocalDatabase, getRecentActions, putAction, putMessages } from '../storage/database';
import { clearSettings, exportSettings, getSettings, importSettings, saveSettings } from '../storage/settings';

type SectionId = 'dashboard' | 'scan' | 'rules' | 'review' | 'unsubscribe' | 'history' | 'protected' | 'settings';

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

  useEffect(() => {
    void Promise.all([getSettings(), getConnectedAccount()]).then(([saved, connected]) => {
      setSettings(saved);
      setAccount(connected);
      applyTheme(saved.theme);
    });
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
      setAccount(await connectGmail());
      setNotice('Gmail connected. Scanning will still wait for you to start it.');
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

  if (!settings.onboardingComplete) {
    return <Onboarding onComplete={() => void updateSettings({ ...settings, onboardingComplete: true })} />;
  }

  return (
    <div className="min-h-[100dvh] bg-canvas text-ink">
      <aside className="app-rail" aria-label="Main navigation">
        <button className="brand-mark" onClick={() => setSection('dashboard')} aria-label="Sweeping Mail dashboard"><Broom size={20} weight="bold" /></button>
        <nav className="mt-8 grid gap-1">
          {NAV_ITEMS.map((item) => <NavButton key={item.id} item={item} active={section === item.id} onClick={() => setSection(item.id)} />)}
        </nav>
        <div className="mt-auto">
          <div className={`connection-dot ${account ? 'is-connected' : ''}`} title={account ? 'Gmail connected' : 'Demo mode'} />
        </div>
      </aside>

      <main className="app-main">
        <header className="app-header">
          <div>
            <p className="eyebrow">{account ? 'Local Gmail workspace' : 'Private demo workspace'}</p>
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
          {section === 'dashboard' && <Dashboard settings={settings} account={account} onNavigate={setSection} />}
          {section === 'scan' && <ScanSection account={account} settings={settings} onConnect={handleConnect} />}
          {section === 'rules' && <RulesSection />}
          {section === 'review' && <ReviewSection settings={settings} onAction={() => setActionsVersion((value) => value + 1)} />}
          {section === 'unsubscribe' && <UnsubscribeSection />}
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
      copy: 'Authorization uses Google OAuth with gmail.modify. You can disconnect Gmail and erase all local extension data at any time.',
      visual: <PermissionList />,
    },
  ];
  const item = steps[step];
  return (
    <main className="onboarding-shell">
      <div className="onboarding-copy">
        <div className="wordmark"><span className="brand-mark static"><Broom size={20} weight="bold" /></span><span>Sweeping Mail</span></div>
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
            {step === steps.length - 1 ? 'Enter private demo' : 'Continue'} <ArrowRight size={16} weight="bold" />
          </button>
        </div>
      </div>
      <div className="onboarding-visual" key={step}>{item.visual}</div>
    </main>
  );
}

function Dashboard({ settings, account, onNavigate }: { settings: AppSettings; account: ConnectedAccount | null; onNavigate: (id: SectionId) => void }) {
  const recommendations = useMemo(() => MOCK_MESSAGES.map((message) => evaluateMessage(message, settings.protection)), [settings]);
  const protectedCount = recommendations.filter((item) => item.status === 'protected').length;
  const reviewCount = recommendations.filter((item) => item.status === 'recommended').length;
  const recoverable = MOCK_MESSAGES.filter((message) => recommendations.find((item) => item.messageId === message.id)?.status === 'recommended').reduce((sum, message) => sum + message.estimatedSize, 0);

  return (
    <section className="content-stack">
      {!account && (
        <div className="demo-strip">
          <div><p className="font-medium">Exploring with local demo data</p><p className="mt-0.5 text-xs text-muted">Nothing here comes from your Gmail account.</p></div>
          <button className="button-quiet" onClick={() => onNavigate('scan')}>Connection details <CaretRight size={14} /></button>
        </div>
      )}

      <div className="metric-grid">
        <Metric label="Analyzed" value={account ? account.messagesTotal.toLocaleString() : '6'} note={account ? 'Gmail profile estimate' : 'demo messages'} />
        <Metric label="Review candidates" value={String(reviewCount)} note="require confirmation" accent />
        <Metric label="Protected" value={String(protectedCount)} note="rules overrode cleanup" />
        <Metric label="Recoverable" value={formatBytes(recoverable)} note="estimated from metadata" />
      </div>

      <div className="dashboard-grid">
        <section className="focus-panel">
          <div className="flex items-start justify-between gap-4">
            <div><p className="eyebrow">Next safe step</p><h2 className="section-title">Inspect the recommendation queue</h2></div>
            <span className="status-chip"><ShieldCheck size={14} weight="bold" />Protected first</span>
          </div>
          <div className="mt-7 divide-y divide-line border-y border-line">
            {MOCK_MESSAGES.slice(0, 3).map((message) => {
              const recommendation = recommendations.find((item) => item.messageId === message.id)!;
              return <MessageRow key={message.id} message={message} recommendation={recommendation} compact />;
            })}
          </div>
          <button className="button-primary mt-6" onClick={() => onNavigate('review')}>Open review queue <ArrowRight size={16} weight="bold" /></button>
        </section>

        <aside className="sender-panel">
          <p className="eyebrow">Frequent senders</p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight">Mail worth a closer look</h2>
          <div className="mt-6 space-y-5">
            <SenderBar label="Parcel Relay" count={43} percent={95} />
            <SenderBar label="Field Notes Weekly" count={28} percent={89} />
            <SenderBar label="Canvas District" count={17} percent={82} />
          </div>
          <p className="mt-7 border-t border-line pt-4 text-xs leading-5 text-muted">Unread percentage is one signal only. Sweeping Mail requires independent evidence before recommending cleanup.</p>
        </aside>
      </div>
    </section>
  );
}

function ScanSection({ account, settings, onConnect }: { account: ConnectedAccount | null; settings: AppSettings; onConnect: () => void }) {
  const [state, setState] = useState<'idle' | 'running' | 'paused' | 'complete'>('idle');
  const [progress, setProgress] = useState(0);
  const [scanError, setScanError] = useState<string | null>(null);
  const interval = useRef<number | null>(null);
  const cancellationRequested = useRef(false);

  useEffect(() => () => { if (interval.current) window.clearInterval(interval.current); }, []);

  function startDemoScan() {
    if (account) {
      void startConnectedScan();
      return;
    }
    setScanError(null);
    setState('running');
    interval.current = window.setInterval(() => {
      setProgress((value) => {
        const next = Math.min(100, value + 4 + Math.floor(Math.random() * 8));
        if (next === 100) {
          if (interval.current) window.clearInterval(interval.current);
          void putMessages(MOCK_MESSAGES);
          setState('complete');
        }
        return next;
      });
    }, 260);
  }

  async function startConnectedScan() {
    cancellationRequested.current = false;
    setState('running');
    setProgress(5);
    setScanError(null);
    try {
      const response = await chrome.runtime.sendMessage({ type: 'scan:start' }) as { ok: boolean; error?: string };
      if (!response.ok) throw new Error(response.error || 'The metadata scan did not complete.');
      setProgress(100);
      setState('complete');
    } catch (error) {
      setState('paused');
      if (!cancellationRequested.current) {
        setScanError(error instanceof Error ? error.message : 'The metadata scan was interrupted.');
      }
    }
  }

  function pause() {
    if (account) {
      cancellationRequested.current = true;
      void chrome.runtime.sendMessage({ type: 'scan:cancel' });
    }
    if (interval.current) window.clearInterval(interval.current);
    setState('paused');
  }

  return (
    <section className="content-stack">
      <div className="scan-hero">
        <div>
          <p className="eyebrow">Metadata only</p>
          <h2 className="mt-3 max-w-[19ch] text-3xl font-semibold leading-tight tracking-[-0.045em]">See what can be cleaned before anything changes.</h2>
          <p className="mt-4 max-w-[58ch] text-sm leading-6 text-muted">The scanner reads sender, subject, date, Gmail labels, estimated size, and recognized list headers. It does not download normal message bodies.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            {!account ? <button className="button-primary" onClick={onConnect}>Connect Gmail</button> : null}
            <button className={account ? 'button-primary' : 'button-secondary'} onClick={state === 'paused' ? startDemoScan : startDemoScan} disabled={state === 'running'}>
              {state === 'paused' ? <><Play size={16} weight="bold" />Resume demo scan</> : <><EnvelopeOpen size={16} weight="bold" />{account ? 'Start metadata scan' : 'Run demo scan'}</>}
            </button>
          </div>
        </div>
        <div className="scan-orbit" aria-hidden="true">
          <div className="scan-ring"><ShieldCheck size={28} weight="bold" /></div>
          <span className="orbit-label label-one">Headers</span><span className="orbit-label label-two">Labels</span><span className="orbit-label label-three">Dates</span>
        </div>
      </div>

      {state !== 'idle' && (
        <section className="progress-panel">
          <div className="flex items-start justify-between gap-4">
            <div><p className="font-medium">{state === 'complete' ? `${account ? 'Metadata' : 'Demo'} scan complete` : state === 'paused' ? 'Scan paused safely' : account ? 'Analyzing Gmail metadata' : 'Analyzing local demo messages'}</p><p className="mt-1 text-xs text-muted">{account ? 'Each completed group is checkpointed locally' : `${Math.round(progress * MOCK_MESSAGES.length / 100)} of ${MOCK_MESSAGES.length} message records`}</p></div>
            <span className="mono-value text-sm">{progress}%</span>
          </div>
          <div className="progress-track mt-5"><span style={{ transform: `scaleX(${progress / 100})` }} /></div>
          <div className="mt-5 flex gap-2">
            {state === 'running' && <button className="button-secondary button-small" onClick={pause}><Pause size={14} weight="bold" />Pause</button>}
            {state === 'paused' && <button className="button-secondary button-small" onClick={startDemoScan}><Play size={14} weight="bold" />Resume</button>}
            {state === 'complete' && <span className="success-line"><CheckCircle size={16} weight="fill" />No Gmail data was modified</span>}
          </div>
          {scanError && <p className="mt-4 text-xs leading-5 text-red-700">{scanError} Your durable checkpoint is still available for a safe retry.</p>}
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

function RulesSection() {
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
            <div><div className="flex flex-wrap items-center gap-2"><h3 className="font-medium">{rule.name}</h3><span className="status-chip">{rule.recommendedAction.replaceAll('_', ' ')}</span></div><p className="mt-2 max-w-[68ch] text-sm leading-6 text-muted">{rule.explanation}</p><p className="mt-3 text-xs text-faint">Requires at least {rule.minimumPositiveSignals} independent positive signals</p></div>
            <div className="switch is-on" role="switch" aria-checked="true" aria-label={`${rule.name} enabled`}><span /></div>
          </article>
        ))}
      </div>
      <div className="safety-callout"><ShieldCheck size={20} weight="fill" /><div><p className="font-medium">Automatic recipes stop at Review</p><p className="mt-1 text-sm leading-6 text-muted">They cannot move messages to Trash. Archive, Trash, and unsubscribe actions always require a separate user decision.</p></div></div>
    </section>
  );
}

function ReviewSection({ settings, onAction }: { settings: AppSettings; onAction: () => void }) {
  const records = useMemo(() => MOCK_MESSAGES.map((message) => ({ message, recommendation: evaluateMessage(message, settings.protection) })), [settings]);
  const candidates = records.filter((record) => record.recommendation.status === 'recommended');
  const [selected, setSelected] = useState<string[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [complete, setComplete] = useState(false);

  async function approveDemo() {
    const messages = candidates.filter(({ message }) => selected.includes(message.id)).map(({ message }) => message);
    const { batch } = await checkpointAction('apply_review', messages, Date.now(), 'demo-review');
    const completed: ActionBatch = { ...batch, status: 'completed', processedCount: messages.length, items: batch.items.map((item) => ({ ...item, status: 'succeeded' })) };
    await putAction(completed);
    setPreviewOpen(false);
    setComplete(true);
    setSelected([]);
    onAction();
  }

  if (complete) return <SuccessState title="Demo review action journaled" copy="The local journal now contains the exact messages and their original labels. No Gmail message was changed in demo mode." onReset={() => setComplete(false)} />;

  return (
    <section className="content-stack">
      <div className="section-intro"><div><p className="eyebrow">Exact-message review</p><h2 className="section-title">Why each message was selected</h2><p className="section-copy">Protected messages stay visible as exclusions, so you can audit the rule boundary.</p></div><span className="count-badge">{candidates.length} candidates</span></div>
      <div className="review-list">
        {records.map(({ message, recommendation }) => (
          <label className={`review-row ${recommendation.status === 'protected' ? 'is-protected' : ''}`} key={message.id}>
            <input type="checkbox" checked={selected.includes(message.id)} disabled={recommendation.status !== 'recommended'} onChange={(event) => setSelected((current) => event.target.checked ? [...current, message.id] : current.filter((id) => id !== message.id))} />
            <MessageRow message={message} recommendation={recommendation} />
          </label>
        ))}
      </div>
      <div className="sticky-action-bar">
        <p><span className="mono-value">{selected.length}</span> selected</p>
        <button className="button-primary" disabled={selected.length === 0} onClick={() => setPreviewOpen(true)}>Preview action <ArrowRight size={16} weight="bold" /></button>
      </div>
      {previewOpen && <PreviewDialog messages={candidates.filter(({ message }) => selected.includes(message.id)).map(({ message }) => message)} reviewDays={settings.reviewPeriodDays} onCancel={() => setPreviewOpen(false)} onConfirm={() => void approveDemo()} />}
    </section>
  );
}

function UnsubscribeSection() {
  const lists = [
    { name: 'Field Notes Weekly', sender: 'dispatch@fieldnotes.example', count: 28, unread: 89, method: 'Verified one-click', tone: 'safe' },
    { name: 'Canvas District Dispatch', sender: 'hello@canvasdistrict.example', count: 17, unread: 82, method: 'Open secure page', tone: 'neutral' },
    { name: 'Parcel Relay Updates', sender: 'updates@parcelrelay.example', count: 43, unread: 95, method: 'Review email draft', tone: 'neutral' },
  ];
  return (
    <section className="content-stack">
      <div className="section-intro"><div><p className="eyebrow">Recognized headers only</p><h2 className="section-title">Mailing lists, grouped safely</h2><p className="section-copy">Detection never opens a URL or sends a request. Every list is processed separately after confirmation.</p></div></div>
      <div className="subscription-list">
        {lists.map((list) => (
          <article className="subscription-row" key={list.name}>
            <div className="sender-glyph">{list.name.split(' ').map((word) => word[0]).slice(0, 2).join('')}</div>
            <div className="min-w-0"><h3 className="truncate font-medium">{list.name}</h3><p className="mt-1 truncate text-xs text-muted">{list.sender}</p></div>
            <div className="subscription-stat"><span>{list.count}</span><small>messages</small></div>
            <div className="subscription-stat"><span>{list.unread}%</span><small>unread</small></div>
            <span className={`method-chip ${list.tone}`}>{list.tone === 'safe' && <Check size={12} weight="bold" />}{list.method}</span>
            <button className="icon-button" aria-label={`Review ${list.name}`}><CaretRight size={17} /></button>
          </article>
        ))}
      </div>
      <div className="safety-callout"><Info size={20} weight="fill" /><div><p className="font-medium">Demo groups use fictional domains</p><p className="mt-1 text-sm leading-6 text-muted">One-click eligibility in a real scan also requires HTTPS, the one-click POST header, valid DKIM evidence, and unsubscribe-header coverage.</p></div></div>
    </section>
  );
}

function HistorySection({ refreshKey }: { refreshKey: number }) {
  const [actions, setActions] = useState<ActionBatch[] | null>(null);
  useEffect(() => { void getRecentActions().then(setActions); }, [refreshKey]);
  if (!actions) return <ListSkeleton />;
  if (actions.length === 0) return <EmptyState icon={ClockCounterClockwise} title="No cleanup actions yet" copy="Every reviewed, archived, trashed, restored, and unsubscribe action will appear here with its local recovery record." />;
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

function MessageRow({ message, recommendation, compact = false }: { message: MessageMetadata; recommendation: Recommendation; compact?: boolean }) {
  return (
    <div className={`message-row ${compact ? 'is-compact' : ''}`}>
      <div className="sender-glyph">{message.senderName.split(' ').map((word) => word[0]).slice(0, 2).join('')}</div>
      <div className="min-w-0"><div className="flex items-center gap-2"><p className="truncate font-medium">{message.senderName}</p>{recommendation.status === 'protected' && <span className="protected-icon" title="Protected"><ShieldCheck size={14} weight="fill" /></span>}</div><p className="mt-1 truncate text-sm text-muted">{message.subject}</p>{!compact && <p className={`reason-line ${recommendation.status}`}><span />{recommendation.explanation}</p>}</div>
      <div className="message-meta"><span>{formatAge(message.receivedAt)}</span><small>{formatBytes(message.estimatedSize)}</small></div>
    </div>
  );
}

function SenderBar({ label, count, percent }: { label: string; count: number; percent: number }) {
  return <div><div className="flex items-center justify-between gap-3 text-sm"><span className="truncate font-medium">{label}</span><span className="mono-value text-xs">{count}</span></div><div className="sender-track mt-2"><span style={{ transform: `scaleX(${percent / 100})` }} /></div><p className="mt-1.5 text-[0.68rem] text-faint">{percent}% unread</p></div>;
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

function PreviewDialog({ messages, reviewDays, onCancel, onConfirm }: { messages: MessageMetadata[]; reviewDays: number; onCancel: () => void; onConfirm: () => void }) {
  const threads = new Map<string, number>();
  messages.forEach((message) => threads.set(message.threadId, (threads.get(message.threadId) ?? 0) + 1));
  const mixed = messages.some((message) => MOCK_MESSAGES.some((other) => other.threadId === message.threadId && !messages.some((chosen) => chosen.id === other.id)));
  const messageNoun = messages.length === 1 ? 'message' : 'messages';
  const threadNoun = threads.size === 1 ? 'conversation' : 'conversations';
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}><section className="modal-panel" role="dialog" aria-modal="true" aria-labelledby="preview-title"><div className="flex items-start justify-between gap-4"><div><p className="eyebrow">Final preview</p><h2 id="preview-title" className="mt-2 text-2xl font-semibold tracking-tight">Add {messages.length} {messageNoun} to Review?</h2></div><button className="icon-button" onClick={onCancel} aria-label="Close preview"><X size={18} /></button></div><div className="preview-facts"><Fact label="Action" value="Apply SweepingMail/Review label" /><Fact label="Recovery" value={`Review for ${reviewDays} days; instant local Undo`} /><Fact label="Estimated size" value={formatBytes(messages.reduce((sum, message) => sum + message.estimatedSize, 0))} /><Fact label="Threads" value={`${threads.size} ${threadNoun}; message-level action`} /></div>{mixed && <div className="warning-line"><Warning size={18} weight="fill" /><p><strong>Mixed thread detected.</strong> Only the selected message is included; replies in the same conversation remain untouched.</p></div>}<p className="mt-5 text-xs leading-5 text-muted">This demo records the action locally but does not modify Gmail. In connected mode, the exact message set and original labels are journaled before the first Gmail request.</p><div className="mt-6 flex justify-end gap-2"><button className="button-secondary" onClick={onCancel}>Cancel</button><button className="button-primary" onClick={onConfirm}><Check size={16} weight="bold" />Confirm demo action</button></div></section></div>;
}

function Fact({ label, value }: { label: string; value: string }) { return <div><dt>{label}</dt><dd>{value}</dd></div>; }

function SuccessState({ title, copy, onReset }: { title: string; copy: string; onReset: () => void }) {
  return <section className="success-state"><div className="success-mark"><Check size={28} weight="bold" /></div><p className="eyebrow text-accent">Action complete</p><h2 className="mt-3 text-3xl font-semibold tracking-tight">{title}</h2><p className="mt-3 max-w-md text-sm leading-6 text-muted">{copy}</p><button className="button-secondary mt-6" onClick={onReset}><ArrowCounterClockwise size={16} />Return to queue</button></section>;
}

function EmptyState({ icon: Icon, title, copy }: { icon: ComponentType<{ size?: number }>; title: string; copy: string }) { return <section className="empty-state"><Icon size={28} /><h2 className="mt-4 text-xl font-semibold tracking-tight">{title}</h2><p className="mt-2 max-w-sm text-sm leading-6 text-muted">{copy}</p></section>; }

function InlineNotice({ children, onClose }: { children: ReactNode; onClose: () => void }) { return <div className="inline-notice"><Info size={16} weight="fill" /><p>{children}</p><button onClick={onClose} aria-label="Dismiss notice"><X size={14} /></button></div>; }

function AppSkeleton() { return <main className="min-h-[100dvh] bg-canvas p-7"><div className="skeleton h-3 w-24" /><div className="skeleton mt-4 h-8 w-48" /><div className="mt-10 grid grid-cols-2 gap-4"><div className="skeleton h-28" /><div className="skeleton h-28" /></div><div className="skeleton mt-7 h-64" /></main>; }
function ListSkeleton() { return <div className="grid gap-3">{[1, 2, 3].map((item) => <div className="skeleton h-20" key={item} />)}</div>; }

function PrivacyDiagram() { return <div className="visual-card"><div className="privacy-center"><ShieldCheck size={38} weight="fill" /><strong>On this device</strong><small>Settings · metadata · history</small></div><div className="boundary-label top">Gmail API</div><div className="boundary-label bottom">Local storage</div><div className="privacy-rule" /><p className="visual-footnote">No application server sits between you and Gmail.</p></div>; }
function SafetySteps() { return <div className="visual-card"><div className="flow-step"><span>01</span><div><strong>Scan metadata</strong><small>Read-only operation</small></div><CheckCircle size={18} weight="fill" /></div><div className="flow-line" /><div className="flow-step"><span>02</span><div><strong>Review exact messages</strong><small>Protected mail excluded</small></div><ShieldCheck size={18} weight="fill" /></div><div className="flow-line" /><div className="flow-step"><span>03</span><div><strong>You confirm</strong><small>Journal before change</small></div><ListChecks size={18} weight="fill" /></div></div>; }
function PermissionList() { return <div className="visual-card"><div className="permission-head"><UserCircle size={24} /><div><strong>Google authorization</strong><small>Requested when you connect</small></div></div><div className="permission-row"><Check size={14} weight="bold" /><span>Read Gmail metadata</span></div><div className="permission-row"><Check size={14} weight="bold" /><span>Apply labels and archive</span></div><div className="permission-row"><Check size={14} weight="bold" /><span>Trash and restore after confirmation</span></div><div className="permission-row denied"><X size={14} weight="bold" /><span>Permanent deletion</span></div></div>; }

function formatBytes(value: number): string { if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(1)} GB`; if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(1)} MB`; return `${Math.max(1, Math.round(value / 1024))} KB`; }
function formatAge(value: string): string { const days = Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000); if (days < 30) return `${days}d`; if (days < 365) return `${Math.floor(days / 30)}mo`; return `${(days / 365).toFixed(1)}y`; }
function applyTheme(theme: AppSettings['theme']) { const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches); document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }
function downloadText(name: string, text: string) { const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })); const link = document.createElement('a'); link.href = url; link.download = name; link.click(); URL.revokeObjectURL(url); }
