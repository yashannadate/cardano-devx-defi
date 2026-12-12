import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

/** Catch unexpected runtime UI exceptions so the page shows a clear error instead of a blank root. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("OuroGrants render error:", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <main className="page">
          <section className="card error-box">
            <div>
              <strong>OuroGrants Dashboard Error:</strong>{" "}
              {this.state.error.message}
            </div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => window.location.reload()}
            >
              Reload Page
            </button>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
