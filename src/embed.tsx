import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ReactFlowProvider } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import './styles.css'
import { DEFAULT_OPTIONS, download, toDrawioFile } from './drawio'
import { GroupedView } from './views'
import type { Path } from './types'

// Embeddable viewer: embed.html?data=<url to a Path JSON>&theme=light|dark
const params = new URLSearchParams(location.search)
document.documentElement.dataset.theme = params.get('theme') === 'dark' ? 'dark' : 'light'

// Producers only have to send nodes and edges; everything path-specific is optional.
function normalise(raw: Partial<Path>): Path {
  return {
    id: 'topology',
    name: 'topology',
    source: 'production',
    uuid: '',
    orchestrator: null,
    state: null,
    senseState: null,
    owner: null,
    timestamp: null,
    intent: { type: null, connections: [] },
    health: {},
    hops: [],
    problem: null,
    ...raw,
    nodes: raw.nodes ?? [],
    edges: raw.edges ?? [],
  }
}

function Embed() {
  const [path, setPath] = useState<Path | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => {
    const url = params.get('data')
    if (!url) return setError('No data URL given')
    fetch(url, { credentials: 'same-origin' })
      .then((resp) => (resp.ok ? resp.json() : Promise.reject(new Error(`${resp.status} ${resp.statusText}`))))
      .then((raw) => setPath(normalise(raw)))
      .catch((err: Error) => setError(err.message))
  }, [])

  if (error) return <div className="embed-msg">Topology unavailable: {error}</div>
  if (!path) return <div className="embed-msg">Loading topology…</div>
  if (!path.nodes.length) return <div className="embed-msg">No topology to draw</div>

  const exportDrawio = () => {
    const { name, blob } = toDrawioFile(path, DEFAULT_OPTIONS)
    download(blob, name)
  }

  return (
    <div className="embed">
      <button className="embed-export" onClick={exportDrawio}>Export draw.io</button>
      <ReactFlowProvider>
        <GroupedView path={path} focus={null} selected={selected} onSelect={setSelected} />
      </ReactFlowProvider>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Embed />
  </StrictMode>,
)
