'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { FatalError } from './FatalError';

interface Props {
  /** Called when the player presses "Try again"; the parent remounts the game. */
  onRetry: () => void;
  children: ReactNode;
}

interface State {
  message: string | null;
}

/** Catches render-time crashes anywhere in the game UI so the player never gets a blank page. */
export class GameErrorBoundary extends Component<Props, State> {
  state: State = { message: null };

  static getDerivedStateFromError(error: unknown): State {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('Open Skies UI crashed.', error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.message !== null) {
      return <FatalError message={this.state.message} onRetry={this.props.onRetry} />;
    }
    return this.props.children;
  }
}
