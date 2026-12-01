import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@xyflow/react/dist/base.css'
import './viewer/viewer.css'
import { normalise, type Graph } from './viewer/model'
import { Viewer, type Theme } from './viewer/Viewer'

// Embeddable viewer: embed.html?data=<url to a graph JSON>&theme=light|dark.
// Without data, the graph is taken from a parent window's postMessage({ topology: graph }).
const params = new URLSearchParams(location.search)
const theme: Theme = params.get('theme') === 'dark' ? 'dark' : 'light'
document.documentElement.dataset.theme = theme

function Embed() {
  const [graph, setGraph] = useState<Graph | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const url = params.get('data')
    if (!url) {
      const onMessage = (event: MessageEvent) => {
        if (event.source === window.parent && event.data?.topology) setGraph(normalise(event.data.topology))
      }
      window.addEventListener('message', onMessage)
      window.parent.postMessage({ topologyReady: true }, '*')
      return () => window.removeEventListener('message', onMessage)
    }
    fetch(url, { credentials: 'same-origin' })
      .then((resp) => (resp.ok ? resp.json() : Promise.reject(new Error(`${resp.status} ${resp.statusText}`))))
      .then((raw) => setGraph(normalise(raw)))
      .catch((err: Error) => setError(err.message))
  }, [])

  if (error) return <div className="vw-msg">Topology unavailable: {error}</div>
  if (!graph) return <div className="vw-msg">Loading topology…</div>
  if (!graph.nodes.length) return <div className="vw-msg">No devices to draw</div>
  return <Viewer graph={graph} theme={theme} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Embed />
  </StrictMode>,
)
