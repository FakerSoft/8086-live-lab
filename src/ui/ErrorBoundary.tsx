import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode; label?: string }, { error?: Error }> {
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error(error); }
  render() {
    if (this.state.error) {
      return (
        <div className="panel boundary">
          <p>حدث خطأ غير متوقع في {this.props.label ?? 'هذا الجزء'}.</p>
          <button className="btn ghost" onClick={() => this.setState({ error: undefined })}>إعادة المحاولة</button>
        </div>
      );
    }
    return this.props.children;
  }
}
