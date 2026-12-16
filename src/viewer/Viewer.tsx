import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  useReactFlow,
  useViewport,
  type Edge,
  type Node,
  type NodeChange,
} from '@xyflow/react'
import { edgeTypes, type LinkData } from './edges'
import { EXPORTS, exportAs, type ExportKind } from './exporters'
import { Icon, type IconName } from './icons'
import { layout, type Box, type Layout, type Preset } from './layout'
import { neighbours, route as findRoute, type Graph, type Role, type State } from './model'
import { nodeTypes } from './nodes'

export type Theme = 'light' | 'dark'
type Mode = 'none' | 'route' | 'lens'

const FIT = { padding: { top: '84px', bottom: '72px', left: '32px', right: '32px' }, duration: 0 } as const
// Room the overlays take: the header, toolbar and legend on top, the dock below.
const INSET = { top: 112, bottom: 76, side: 32 }
const MAX_FIT_ZOOM = 1.2

// Fit the whole layout in the free area, centred across and anchored just under
// the header, so a short graph does not float in the middle of an empty band.
function framing(laid: Layout, width: number, height: number) {
  const boxes = [...laid.boxes.values(), ...laid.frames]
  const x0 = Math.min(...boxes.map((box) => box.x))
  const y0 = Math.min(...boxes.map((box) => box.y))
  const w = Math.max(...boxes.map((box) => box.x + box.w)) - x0
  const h = Math.max(...boxes.map((box) => box.y + box.h)) - y0
  const freeW = Math.max(width - INSET.side * 2, 1)
  const freeH = Math.max(height - INSET.top - INSET.bottom, 1)
  const zoom = Math.max(0.2, Math.min(freeW / w, freeH / h, MAX_FIT_ZOOM))
  const slack = freeH - h * zoom
  return { x: INSET.side + (freeW - w * zoom) / 2 - x0 * zoom, y: INSET.top + Math.min(slack / 2, 40) - y0 * zoom, zoom }
}
const PRESETS: { id: Preset; label: string }[] = [
  { id: 'classic', label: 'Classic' },
  { id: 'compact', label: 'Compact' },
  { id: 'mono', label: 'Mono' },
]
const ROLE_LEGEND: { role: Role; label: string }[] = [
  { role: 'cloud', label: 'WAN peer' },
  { role: 'site', label: 'Site' },
  { role: 'switch', label: 'Switch' },
  { role: 'server', label: 'Server' },
  { role: 'lan', label: 'LAN' },
]
const STATE_LEGEND: { state: State; label: string }[] = [
  { state: 'OK', label: 'Healthy' },
  { state: 'WARNING', label: 'Warning' },
  { state: 'FAILED', label: 'Error' },
  { state: 'UNKNOWN', label: 'No recent report' },
]

export function Viewer(props: { graph: Graph; theme: Theme }) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}

function Canvas({ graph, theme: initialTheme }: { graph: Graph; theme: Theme }) {
  const flow = useReactFlow()
  const rootRef = useRef<HTMLDivElement>(null)
  const [theme, setTheme] = useState<Theme>(initialTheme)
  const [preset, setPreset] = useState<Preset>('classic')
  const [motion, setMotion] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [mode, setMode] = useState<Mode>('none')
  const [hover, setHover] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [ends, setEnds] = useState<string[]>([])
  const [query, setQuery] = useState('')

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    const onChange = () => {
      setFullscreen(document.fullscreenElement === rootRef.current)
      requestAnimationFrame(() => fitRef.current(0))
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  // An embed in a collapsed tab or a resized panel has no size to fit to until
  // it gets one, so re-fit whenever the frame changes size.
  useEffect(() => {
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let width = el.clientWidth
    let height = el.clientHeight
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width && el.clientHeight === height) return
      width = el.clientWidth
      height = el.clientHeight
      requestAnimationFrame(() => fitRef.current(0))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const laid = useMemo(() => layout(graph, preset), [graph, preset])
  const fit = useCallback(
    (duration: number) => {
      const el = rootRef.current
      if (el && laid.boxes.size) flow.setViewport(framing(laid, el.clientWidth, el.clientHeight), { duration })
    },
    [flow, laid],
  )
  const fitRef = useRef(fit)
  fitRef.current = fit
  const adjacency = useMemo(() => neighbours(graph), [graph])

  // Which devices and links stand out. Route beats search beats lens; with none
  // of them active nothing is dimmed.
  const focus = useMemo(() => {
    if (mode === 'route' && ends.length) {
      const path = ends.length === 2 ? findRoute(graph, ends[0], ends[1]) : [ends[0]]
      const onPath = new Set(path)
      const links = new Set<string>()
      for (let i = 0; i + 1 < path.length; i++) {
        const hit = graph.edges.find((edge) => (edge.source === path[i] && edge.target === path[i + 1]) || (edge.target === path[i] && edge.source === path[i + 1]))
        if (hit) links.add(hit.id)
      }
      return { nodes: onPath, edges: links, kind: 'route' as const }
    }
    const needle = query.trim().toLowerCase()
    if (needle) {
      const hits = new Set(graph.nodes.filter((node) => node.label.toLowerCase().includes(needle) || node.id.toLowerCase().includes(needle)).map((node) => node.id))
      return { nodes: hits, edges: new Set<string>(), kind: 'search' as const }
    }
    const lensOn = mode === 'lens' ? (hover ?? selected) : null
    if (lensOn) {
      const near = new Set([lensOn, ...(adjacency.get(lensOn) ?? [])])
      const links = new Set(graph.edges.filter((edge) => edge.source === lensOn || edge.target === lensOn).map((edge) => edge.id))
      return { nodes: near, edges: links, kind: 'lens' as const }
    }
    return null
  }, [mode, ends, query, hover, selected, graph, adjacency])

  const nodeClass = useCallback(
    (id: string) => {
      const parts = []
      if (focus) parts.push(focus.nodes.has(id) ? 'is-hit' : 'is-dim')
      if (focus?.kind === 'route' && ends.includes(id)) parts.push('is-end')
      return parts.join(' ')
    },
    [focus, ends],
  )

  const [nodes, setNodes] = useState<Node[]>([])
  useEffect(() => {
    const frames: Node[] = laid.frames.map((frame) => ({
      id: `frame:${frame.site}`,
      type: 'frame',
      position: { x: frame.x, y: frame.y },
      style: { width: frame.w, height: frame.h },
      data: { site: frame.site, count: frame.count },
      draggable: false,
      selectable: false,
      zIndex: -1,
    }))
    const cards: Node[] = graph.nodes.map((node) => {
      const box = laid.boxes.get(node.id)!
      return { id: node.id, type: 'card', position: { x: box.x, y: box.y }, width: box.w, height: box.h, data: { node } }
    })
    setNodes([...frames, ...cards])
    setSelected(null)
    setEnds([])
    requestAnimationFrame(() => fitRef.current(0))
  }, [laid, graph])

  const styledNodes = useMemo(() => nodes.map((node) => (node.type === 'card' ? { ...node, className: nodeClass(node.id), selected: node.id === selected } : node)), [nodes, nodeClass, selected])
  // A dragged card stays inside its site's frame.
  const keepInFrame = useCallback(
    (change: NodeChange): NodeChange => {
      if (change.type !== 'position' || !change.position) return change
      const frame = laid.frames.find((item) => item.site === graph.nodes.find((node) => node.id === change.id)?.site)
      const box = laid.boxes.get(change.id)
      if (!frame || !box) return change
      const { x, y } = change.position
      return { ...change, position: { x: Math.min(Math.max(x, frame.x + 8), frame.x + frame.w - box.w - 8), y: Math.min(Math.max(y, frame.y + 34), frame.y + frame.h - box.h - 8) } }
    },
    [graph, laid],
  )
  const onNodesChange = useCallback(
    (changes: NodeChange[]) => setNodes((current) => applyNodeChanges(changes.filter((change) => change.type === 'position' || change.type === 'dimensions').map(keepInFrame), current)),
    [keepInFrame],
  )

  const edges: Edge[] = useMemo(
    () =>
      graph.edges.map((edge) => {
        const placed = laid.routes.get(edge.id)!
        const state = focus ? (focus.edges.has(edge.id) ? 'is-hit' : 'is-dim') : ''
        const cls = [state, focus?.kind === 'route' && state === 'is-hit' ? 'is-route' : '', edge.down ? 'is-down' : '', edge.scope === 'transit' ? 'is-transit' : '', edge.scope === 'interdomain' ? 'is-wan' : '', motion && !edge.down ? 'is-flow' : '']
          .filter(Boolean)
          .join(' ')
        const label = edge.vlans.length ? `VLAN ${edge.vlans.join(',')}` : edge.scope === 'transit' ? 'transit' : edge.speed
        const data: LinkData = { edge, route: placed.route, label, cls }
        return {
          id: edge.id,
          type: 'link',
          source: placed.source,
          target: placed.target,
          sourceHandle: placed.route.kind === 'bus' ? 's-bottom' : placed.route.sourceHandle,
          targetHandle: placed.route.kind === 'bus' ? (placed.route.gutter === null ? 't-top' : 't-left') : placed.route.targetHandle,
          className: cls,
          data,
          selectable: false,
        }
      }),
    [graph, laid, focus, motion],
  )

  const boxesNow = useCallback(() => {
    const out = new Map<string, Box>()
    for (const node of nodes) if (node.type === 'card') out.set(node.id, { ...laid.boxes.get(node.id)!, x: node.position.x, y: node.position.y })
    return out
  }, [nodes, laid])

  const runExport = (kind: ExportKind) =>
    exportAs(kind, graph, { root: rootRef.current!, nodes: flow.getNodes(), boxes: boxesNow(), frames: laid.frames }).catch((err: Error) => console.error('export failed', err))

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen()
    else rootRef.current?.requestFullscreen().catch(() => undefined)
  }

  const reset = () => {
    setQuery('')
    setEnds([])
    setSelected(null)
    setHover(null)
    fit(300)
  }

  const onSearchKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') setQuery('')
    if (event.key === 'Enter' && focus?.kind === 'search' && focus.nodes.size) flow.fitView({ ...FIT, nodes: [...focus.nodes].map((id) => ({ id })), duration: 300, maxZoom: 1.4 })
  }

  const pickMode = (next: Mode) => {
    setMode((current) => (current === next ? 'none' : next))
    setEnds([])
  }

  const onNodeClick = (_: React.MouseEvent, node: Node) => {
    if (node.type !== 'card') return
    if (mode === 'route') setEnds((current) => (current.length === 1 && current[0] !== node.id ? [current[0], node.id] : [node.id]))
    else setSelected((current) => (current === node.id ? null : node.id))
  }

  const roles = new Set(graph.nodes.map((node) => node.role))
  const states = new Set(graph.nodes.map((node) => node.state).filter(Boolean))
  const hint =
    mode === 'route'
      ? ends.length === 0
        ? 'Pick a start device'
        : ends.length === 1
          ? 'Pick an end device'
          : focus?.nodes.size
            ? `${focus.nodes.size - 1} hop${focus.nodes.size === 2 ? '' : 's'}`
            : 'No route between these devices'
      : mode === 'lens'
        ? 'Hover a device to isolate its links'
        : focus?.kind === 'search'
          ? `${focus.nodes.size} match${focus.nodes.size === 1 ? '' : 'es'}`
          : ''

  return (
    <div ref={rootRef} className={`vw preset-${preset}`} data-theme={theme}>
      <ReactFlow
        nodes={styledNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={onNodeClick}
        onNodeMouseEnter={(_, node) => node.type === 'card' && setHover(node.id)}
        onNodeMouseLeave={() => setHover(null)}
        onPaneClick={() => {
          setSelected(null)
          setEnds([])
        }}
        colorMode={theme}
        minZoom={0.2}
        maxZoom={2}
        nodesConnectable={false}
        elementsSelectable
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--dot)" />
      </ReactFlow>

      <header className="vw-panel vw-header">
        {graph.status && <span className={`vw-dot state-${graph.status.toLowerCase()}`} title={`Frontend ${graph.status}`} />}
        <div>
          <h1 className="vw-title">{graph.name}</h1>
          <p className="vw-subtitle">{graph.subtitle}</p>
        </div>
      </header>

      <div className="vw-panel vw-toolbar">
        <label className="vw-search">
          <Icon name="search" size={14} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={onSearchKey} placeholder="Search hosts" spellCheck={false} aria-label="Search hosts" />
          {query && (
            <button className="vw-clear" onClick={() => setQuery('')} aria-label="Clear search">
              <Icon name="close" size={12} />
            </button>
          )}
        </label>
        <span className="vw-sep" />
        <ToolButton icon={theme === 'dark' ? 'sun' : 'moon'} label={theme === 'dark' ? 'Light theme' : 'Dark theme'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} />
        <label className="vw-select" title="Style preset">
          <select value={preset} onChange={(event) => setPreset(event.target.value as Preset)}>
            {PRESETS.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
          <Icon name="chevron" size={12} />
        </label>
        <button className={`vw-btn vw-text ${motion ? 'is-on' : ''}`} onClick={() => setMotion(!motion)} title="Animate traffic direction on links">
          {motion ? 'Flow' : 'Still'}
        </button>
        <ToolButton
          icon={fullscreen ? 'shrink' : 'expand'}
          label={document.fullscreenEnabled ? (fullscreen ? 'Exit fullscreen' : 'Fullscreen') : 'Fullscreen is not allowed by the embedding page'}
          onClick={toggleFullscreen}
          disabled={!document.fullscreenEnabled}
        />
        <ExportMenu onPick={runExport} />
      </div>

      <aside className="vw-panel vw-legend" aria-label="Legend">
        {ROLE_LEGEND.filter((item) => roles.has(item.role)).map((item) => (
          <span key={item.role} className="vw-legend-item">
            <span className={`vw-swatch role-${item.role}`} />
            {item.label}
          </span>
        ))}
        {states.size > 0 && <span className="vw-legend-rule" />}
        {STATE_LEGEND.filter((item) => states.has(item.state)).map((item) => (
          <span key={item.state} className="vw-legend-item">
            <span className={`vw-dot state-${item.state.toLowerCase()}`} />
            {item.label}
          </span>
        ))}
        {graph.edges.some((edge) => edge.down) && (
          <span className="vw-legend-item">
            <span className="vw-line is-down" />
            Link down
          </span>
        )}
        {graph.edges.some((edge) => edge.scope === 'transit') && (
          <span className="vw-legend-item">
            <span className="vw-line is-transit" />
            Unreported transit
          </span>
        )}
      </aside>

      <div className="vw-dock">
        {hint && <div className="vw-panel vw-hint">{hint}</div>}
        <div className="vw-panel vw-pill">
          <button className={`vw-btn vw-text vw-caps ${mode === 'route' ? 'is-on' : ''}`} onClick={() => pickMode('route')} title="Click two devices to trace the route between them">
            Route
          </button>
          <button className={`vw-btn vw-text vw-caps ${mode === 'lens' ? 'is-on' : ''}`} onClick={() => pickMode('lens')} title="Isolate a device and its direct links">
            Lens
          </button>
          <span className="vw-sep" />
          <ToolButton icon="fit" label="Reset view" onClick={reset} />
          <ZoomControls />
        </div>
      </div>
    </div>
  )
}

function ToolButton({ icon, label, onClick, disabled }: { icon: IconName; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button className="vw-btn" onClick={onClick} title={label} aria-label={label} disabled={disabled}>
      <Icon name={icon} />
    </button>
  )
}

function ZoomControls() {
  const flow = useReactFlow()
  const { zoom } = useViewport()
  return (
    <>
      <button className="vw-btn" onClick={() => flow.zoomOut({ duration: 150 })} aria-label="Zoom out" title="Zoom out">
        <Icon name="minus" />
      </button>
      <button className="vw-btn vw-text vw-zoom" onClick={() => flow.zoomTo(1, { duration: 150 })} title="Reset to 100%">
        {Math.round(zoom * 100)}%
      </button>
      <button className="vw-btn" onClick={() => flow.zoomIn({ duration: 150 })} aria-label="Zoom in" title="Zoom in">
        <Icon name="plus" />
      </button>
    </>
  )
}

function ExportMenu({ onPick }: { onPick: (kind: ExportKind) => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => !ref.current?.contains(event.target as globalThis.Node) && setOpen(false)
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <div className="vw-menu" ref={ref}>
      <button className={`vw-btn vw-text ${open ? 'is-on' : ''}`} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open}>
        <Icon name="download" size={14} />
        Export
        <Icon name="chevron" size={12} />
      </button>
      {open && (
        <div className="vw-panel vw-menu-list" role="menu">
          {EXPORTS.map((item) => (
            <button
              key={item.kind}
              role="menuitem"
              className="vw-menu-item"
              onClick={() => {
                setOpen(false)
                onPick(item.kind)
              }}
            >
              <span>{item.label}</span>
              <span className="vw-menu-hint">{item.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
