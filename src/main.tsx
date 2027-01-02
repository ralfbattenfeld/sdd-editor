import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { initTheme } from './theme'
import '@xyflow/react/dist/style.css'
import './styles.css'

// The stored appearance theme lands on <html> before the first paint, so the
// page never flashes the wrong palette.
initTheme()

/**
 * Error boundary: a crash inside the tree shows a readable message instead of
 * a blank page (and keeps the browser console pointer visible).
 */
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('SDD Editor crashed:', error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ maxWidth: 640, margin: '80px auto', fontFamily: 'monospace', fontSize: 13 }}>
          <h2 style={{ fontFamily: 'sans-serif' }}>The editor crashed</h2>
          <pre style={{ background: 'var(--danger-soft, #fef2f2)', border: '1px solid var(--danger-border, #fca5a5)', borderRadius: 8, padding: 12, whiteSpace: 'pre-wrap' }}>
            {String(this.state.error)}
          </pre>
          <p>
            Try a <strong>hard refresh</strong> (Ctrl+Shift+R). If it persists, clear the stored
            document: devtools → Application → Local Storage → delete{' '}
            <code>sdd-editor-prototype:v1</code> → reload. The sample will be restored.
          </p>
          <button onClick={() => this.setState({ error: null })}>Try again</button>
        </div>
      )
    }
    return this.props.children
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
)
