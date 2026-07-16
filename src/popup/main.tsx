import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, Broom, ShieldCheck } from '@phosphor-icons/react';
import '../styles.css';

function Popup() {
  async function openCleaner() {
    if (chrome.sidePanel?.open) {
      const window = await chrome.windows.getCurrent();
      if (window.id) await chrome.sidePanel.open({ windowId: window.id });
    }
    window.close();
  }
  return <main className="popup-shell"><div className="flex items-center gap-3"><span className="brand-mark static"><Broom size={19} weight="bold" /></span><div><h1 className="font-semibold tracking-tight">Sweeping Mail</h1><p className="text-xs text-muted">Review before removal</p></div></div><div className="popup-safety"><ShieldCheck size={18} weight="fill" /><p>Permanent deletion is not available.</p></div><button className="button-primary w-full justify-between" onClick={() => void openCleaner()}>Open cleaner <ArrowRight size={16} weight="bold" /></button></main>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Popup /></StrictMode>);
