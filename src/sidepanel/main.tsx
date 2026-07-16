import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '../styles.css';

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch() {
    // Sensitive Gmail-derived values are intentionally not sent to logs or telemetry.
  }

  render() {
    if (this.state.error) {
      return (
        <main className="grid min-h-[100dvh] place-items-center bg-canvas p-6 text-ink">
          <section className="max-w-sm border-t-2 border-red-600 pt-5">
            <p className="eyebrow text-red-700">Local interface error</p>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight">Sweeping Mail needs a fresh start.</h1>
            <p className="mt-3 text-sm leading-6 text-muted">No Gmail action was attempted. Reload the extension panel to continue.</p>
            <button className="button-primary mt-6" onClick={() => location.reload()}>Reload panel</button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
