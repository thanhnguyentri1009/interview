import { Component, type ReactNode } from 'react'

/** Keeps the header usable if one page crashes; reset by changing `resetKey` (the URL). */
export default class ErrorBoundary extends Component<{ resetKey: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="empty">
        <p>Trang này gặp lỗi khi hiển thị. / This page failed to render.</p>
        <code>{this.state.error.message}</code>
      </div>
    )
  }
}
