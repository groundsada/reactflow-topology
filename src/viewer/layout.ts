import dagre from 'dagre'
import { natural, type Graph, type GraphNode } from './model'

export type Preset = 'classic' | 'compact' | 'mono'

export type Box = { x: number; y: number; w: number; h: number }
export type Frame = Box & { site: string; count: number }

// How each edge is drawn. A bus edge leaves the bottom of an upper-tier device,
// runs along a shared bus line above the grid, then drops down the gutter left
// of its column, so no line ever crosses a card.
export type Route =
  | { kind: 'bus'; busY: number; gutter: number | null }
  | { kind: 'link'; sourceHandle: string; targetHandle: string }

export type Layout = {
  boxes: Map<string, Box>
  frames: Frame[]
  routes: Map<string, { source: string; target: string; route: Route }>
}

export const COLUMNS = 8
const GAP_X = 28
const GAP_Y = 22
const TIER_GAP = 120
const BUS_CLEARANCE = 40
const BUS_STEP = 10
const SWITCH_GAP = 56

// A card is wide enough for its full name (12px mono is about 7.4px a character).
export function cardSize(node: GraphNode, preset: Preset): { w: number; h: number } {
  const upper = node.role === 'switch' || node.role === 'site'
  const base = preset === 'compact' ? (upper ? { w: 240, h: 44 } : { w: 236, h: 34 }) : upper ? { w: 264, h: 64 } : { w: 248, h: 56 }
  return { ...base, w: Math.max(base.w, Math.ceil(node.label.length * 7.4) + 56) }
}

const tierOf = (node: GraphNode) => (node.role === 'cloud' ? 0 : node.role === 'switch' || node.role === 'site' ? 1 : 2)

// One site: WAN peers on top, switches centred below them, and every server and
// LAN node in a fixed-width grid underneath, ordered by the switch it hangs off.
function tierLayout(graph: Graph, preset: Preset): Layout {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const linked = new Map<string, string[]>()
  for (const edge of graph.edges) {
    linked.set(edge.source, [...(linked.get(edge.source) ?? []), edge.target])
    linked.set(edge.target, [...(linked.get(edge.target) ?? []), edge.source])
  }
  // A WAN peer that only reaches servers sits beside the switches, so its links do not run through one.
  const tier = (node: GraphNode) => {
    const peers = linked.get(node.id) ?? []
    return node.role === 'cloud' && peers.length && !peers.some((id) => tierOf(byId.get(id)!) === 1) ? 1 : tierOf(node)
  }
  const switches = graph.nodes.filter((node) => tier(node) === 1).sort((a, b) => natural(a.label, b.label))
  const switchIndex = new Map(switches.map((node, idx) => [node.id, idx]))
  const anchor = (node: GraphNode) => Math.min(...(linked.get(node.id) ?? []).map((id) => switchIndex.get(id) ?? Infinity), Infinity)
  const byAnchor = (a: GraphNode, b: GraphNode) => anchor(a) - anchor(b) || natural(a.label, b.label)
  const clouds = graph.nodes.filter((node) => tier(node) === 0).sort(byAnchor)
  const grid = graph.nodes.filter((node) => tier(node) === 2).sort((a, b) => byAnchor(a, b) || (a.role === 'lan' ? 1 : 0) - (b.role === 'lan' ? 1 : 0))

  const boxes = new Map<string, Box>()
  const row = (nodes: GraphNode[], y: number, gap: number) => {
    const sizes = nodes.map((node) => cardSize(node, preset))
    const total = sizes.reduce((sum, size) => sum + size.w, 0) + gap * Math.max(nodes.length - 1, 0)
    let x = -total / 2
    nodes.forEach((node, idx) => {
      boxes.set(node.id, { x, y, ...sizes[idx] })
      x += sizes[idx].w + gap
    })
    return Math.max(0, ...sizes.map((size) => size.h))
  }

  let y = 0
  if (clouds.length) y += row(clouds, y, SWITCH_GAP) + TIER_GAP
  if (switches.length) y += row(switches, y, SWITCH_GAP) + TIER_GAP
  const gridTop = y
  const cell = grid.length ? { ...cardSize(grid[0], preset), w: Math.max(...grid.map((node) => cardSize(node, preset).w)) } : { w: 0, h: 0 }
  const cols = Math.min(COLUMNS, grid.length)
  const gridLeft = -(cols * cell.w + (cols - 1) * GAP_X) / 2
  const place = new Map<string, { row: number; col: number }>()
  grid.forEach((node, idx) => {
    const r = Math.floor(idx / COLUMNS)
    const c = idx % COLUMNS
    place.set(node.id, { row: r, col: c })
    boxes.set(node.id, { x: gridLeft + c * (cell.w + GAP_X), y: gridTop + r * (cell.h + GAP_Y), w: cell.w, h: cell.h })
  })

  const routes: Layout['routes'] = new Map()
  for (const edge of graph.edges) {
    const a = byId.get(edge.source)!
    const b = byId.get(edge.target)!
    const [upper, lower] = tier(a) <= tier(b) ? [a, b] : [b, a]
    const cellOf = place.get(lower.id)
    if (tier(upper) < tier(lower) && cellOf) {
      const lane = switchIndex.get(upper.id) ?? 0
      routes.set(edge.id, {
        source: upper.id,
        target: lower.id,
        route: { kind: 'bus', busY: gridTop - BUS_CLEARANCE - lane * BUS_STEP, gutter: cellOf.row === 0 ? null : boxes.get(lower.id)!.x - GAP_X / 2 },
      })
    } else if (tier(upper) < tier(lower)) {
      const lane = switchIndex.get(lower.id) ?? 0
      const bendsLeft = boxes.get(upper.id)!.x > boxes.get(lower.id)!.x
      const rank = bendsLeft ? switches.length - 1 - lane : lane
      routes.set(edge.id, {
        source: upper.id,
        target: lower.id,
        route: { kind: 'bus', busY: boxes.get(lower.id)!.y - BUS_CLEARANCE - rank * BUS_STEP, gutter: null },
      })
    } else {
      const [left, right] = boxes.get(a.id)!.x <= boxes.get(b.id)!.x ? [a, b] : [b, a]
      routes.set(edge.id, { source: left.id, target: right.id, route: { kind: 'link', sourceHandle: 's-right', targetHandle: 't-left' } })
    }
  }
  return { boxes, frames: [], routes }
}

const FRAME_PAD = 28
const FRAME_HEADER = 30
const FRAME_GAP = 72

// A path across sites: each site laid out left to right in its own frame, and
// the frames themselves ranked left to right in the order the path crosses them.
function siteLayout(graph: Graph, preset: Preset): Layout {
  const bySite = new Map<string, GraphNode[]>()
  for (const node of graph.nodes) bySite.set(node.site, [...(bySite.get(node.site) ?? []), node])
  const inner = new Map<string, Map<string, Box>>()
  const dims = new Map<string, { w: number; h: number }>()
  for (const [site, nodes] of bySite) {
    const g = new dagre.graphlib.Graph()
    g.setGraph({ rankdir: 'LR', nodesep: 28, ranksep: 96, marginx: 0, marginy: 0 })
    g.setDefaultEdgeLabel(() => ({}))
    const ids = new Set(nodes.map((node) => node.id))
    for (const node of nodes) {
      const { w, h } = cardSize(node, preset)
      g.setNode(node.id, { width: w, height: h })
    }
    for (const edge of graph.edges) if (ids.has(edge.source) && ids.has(edge.target)) g.setEdge(edge.source, edge.target)
    dagre.layout(g)
    const placed = new Map<string, Box>()
    let maxx = 0
    let maxy = 0
    for (const node of nodes) {
      const laid = g.node(node.id)
      const box = { x: laid.x - laid.width / 2 + FRAME_PAD, y: laid.y - laid.height / 2 + FRAME_PAD + FRAME_HEADER, w: laid.width, h: laid.height }
      placed.set(node.id, box)
      maxx = Math.max(maxx, box.x + box.w)
      maxy = Math.max(maxy, box.y + box.h)
    }
    inner.set(site, placed)
    dims.set(site, { w: maxx + FRAME_PAD, h: maxy + FRAME_PAD })
  }
  const outer = new dagre.graphlib.Graph()
  outer.setGraph({ rankdir: 'LR', nodesep: FRAME_GAP, ranksep: FRAME_GAP + 32, marginx: 0, marginy: 0 })
  outer.setDefaultEdgeLabel(() => ({}))
  for (const [site, size] of dims) outer.setNode(site, { width: size.w, height: size.h })
  const siteOf = new Map(graph.nodes.map((node) => [node.id, node.site]))
  for (const edge of graph.edges) {
    const sa = siteOf.get(edge.source)!
    const sb = siteOf.get(edge.target)!
    if (sa !== sb) outer.setEdge(sa, sb)
  }
  dagre.layout(outer)
  const boxes = new Map<string, Box>()
  const frames: Frame[] = []
  for (const [site, size] of dims) {
    const laid = outer.node(site)
    const ox = laid.x - size.w / 2
    const oy = laid.y - size.h / 2
    frames.push({ site, count: bySite.get(site)!.length, x: ox, y: oy, ...size })
    for (const [id, box] of inner.get(site)!) boxes.set(id, { ...box, x: box.x + ox, y: box.y + oy })
  }
  const routes: Layout['routes'] = new Map()
  for (const edge of graph.edges) {
    const a = boxes.get(edge.source)!
    const b = boxes.get(edge.target)!
    const [source, target] = a.x <= b.x ? [edge.source, edge.target] : [edge.target, edge.source]
    const stacked = Math.abs(a.x - b.x) < Math.min(a.w, b.w) / 2
    const route: Route = stacked
      ? { kind: 'link', sourceHandle: 's-bottom', targetHandle: 't-top' }
      : { kind: 'link', sourceHandle: 's-right', targetHandle: 't-left' }
    if (stacked && a.y > b.y === (source === edge.source)) routes.set(edge.id, { source: target, target: source, route })
    else routes.set(edge.id, { source, target, route })
  }
  return { boxes, frames, routes }
}

export function layout(graph: Graph, preset: Preset): Layout {
  const sites = new Set(graph.nodes.filter((node) => node.role !== 'cloud').map((node) => node.site))
  return sites.size > 1 ? siteLayout(graph, preset) : tierLayout(graph, preset)
}
