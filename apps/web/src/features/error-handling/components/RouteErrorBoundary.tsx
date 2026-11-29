import { Component } from "react";
import type { ReactNode } from "react";

interface Props {
  /** The current address. Moving to another one clears the error. */
  resetKey: string;
  children: ReactNode;
}

interface State {
  failed: boolean;
}

/**
 * Catches what a routed page throws, most often a page chunk that could not be
 * downloaded (the visitor is offline, or a deploy replaced the file). Without
 * it the whole app unmounts to a blank screen. Reloading fetches the current
 * files, so that is the one action offered.
 */
class RouteErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidUpdate(previous: Props) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <main className="flex min-h-dvh items-center justify-center bg-surface px-9 py-12">
        <div role="alert" className="max-w-sm text-center">
          <h1 className="m-0 font-outfit text-2xl font-semibold text-brand-secondary">
            This page could not load
          </h1>
          <p className="mt-3 font-poppins text-body leading-6 text-ink/70">
            Check your connection, then reload the page.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 min-h-12 cursor-pointer rounded-xl border-none bg-brand px-6 py-3 font-outfit text-body font-semibold text-white transition-colors hover:bg-brand-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            Reload
          </button>
        </div>
      </main>
    );
  }
}

export default RouteErrorBoundary;
