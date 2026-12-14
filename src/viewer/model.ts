// The graph the embedded viewer draws. SiteRM and RTMon both produce it; only
// nodes and edges are required, everything else refines what is shown.

export type Role = 'cloud' | 'site' | 'switch' | 'server' | 'lan'
export type State = 'OK' | 'WARNING' | 'FAILED' | 'UNKNOWN'

export type GraphNode = {
  id: string
  label: string
  site: string
  role: Role
  state: State | null
  detail: string
  issues: string[]
}

export type GraphEdge = {
  id: string
  source: string
  target: string
  vlans: string[]
  ports: string[]
  speed: string
  down: boolean
  scope: 'internal' | 'interdomain' | 'transit'
}

export type Graph = {
  name: string
  subtitle: string
  status: State | null
  nodes: GraphNode[]
  edges: GraphEdge[]
}

const ROLES: Role[] = ['cloud', 'site', 'switch', 'server', 'lan']
const STATES: State[] = ['OK', 'UNKNOWN', 'WARNING', 'FAILED']

type Raw = Record<string, unknown>

const str = (value: unknown) => (typeof value === 'string' ? value : '')
const strs = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])

export const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : noun.endsWith('h') ? 'es' : 's'}`

// Servers are named host.domain; dropping the leading and trailing labels they all
// share keeps cards short. The full name stays in the tooltip and the search.
export function shortNames(nodes: GraphNode[]): Map<string, string> {
  const names = new Map(nodes.map((node) => [node.id, node.label]))
  const servers = nodes.filter((node) => node.role === 'server')
  if (servers.length < 2) return names
  const parts = servers.map((node) => node.label.split('.'))
  const shared = (at: (p: string[]) => string) => parts.every((p) => at(p) === at(parts[0]))
  const min = Math.min(...parts.map((p) => p.length))
  let head = 0
  while (head < min - 1 && shared((p) => p[head])) head++
  let tail = 0
  while (tail < min - 1 - head && shared((p) => p[p.length - 1 - tail])) tail++
  servers.forEach((node, idx) => names.set(node.id, parts[idx].slice(head, parts[idx].length - tail).join('.')))
  return names
}

export const worst = (states: (State | null)[]): State | null =>
  states.reduce<State | null>((acc, state) => (state && (!acc || STATES.indexOf(state) > STATES.indexOf(acc)) ? state : acc), null)

function portSummary(raw: Raw): string {
  const ports = Array.isArray(raw.ports) ? raw.ports.map((port) => str((port as Raw)?.name)).filter(Boolean) : []
  return ports.slice(0, 3).join(' · ') + (ports.length > 3 ? ` +${ports.length - 3}` : '')
}

// Untrusted input (a parent page's message or a fetched file), so every field is checked.
export function normalise(input: unknown): Graph {
  const raw = (input && typeof input === 'object' ? input : {}) as Raw
  const nodes: GraphNode[] = (Array.isArray(raw.nodes) ? raw.nodes : [])
    .filter((node): node is Raw => !!node && typeof node === 'object' && !!str((node as Raw).id))
    .map((node) => {
      const role = ROLES.includes(node.role as Role) ? (node.role as Role) : node.kind === 'switch' ? 'switch' : 'server'
      return {
        id: str(node.id),
        label: str(node.label) || str(node.id),
        site: str(node.site),
        role,
        state: STATES.includes(node.state as State) ? (node.state as State) : null,
        detail: typeof node.detail === 'string' ? node.detail : portSummary(node),
        issues: strs(node.issues),
      }
    })
  const ids = new Set(nodes.map((node) => node.id))
  const edges: GraphEdge[] = (Array.isArray(raw.edges) ? raw.edges : [])
    .filter((edge): edge is Raw => !!edge && typeof edge === 'object' && ids.has(str((edge as Raw).source)) && ids.has(str((edge as Raw).target)))
    .map((edge, idx) => ({
      id: str(edge.id) || `edge-${idx}`,
      source: str(edge.source),
      target: str(edge.target),
      vlans: strs(edge.vlans),
      ports: strs(edge.ports),
      speed: str(edge.speed),
      down: edge.down === true,
      scope: edge.scope === 'interdomain' || edge.scope === 'transit' ? edge.scope : 'internal',
    }))
  const sites = new Set(nodes.filter((node) => node.role !== 'cloud').map((node) => node.site))
  const count = (role: Role) => nodes.filter((node) => node.role === role).length
  const fallback = `${plural(count('switch'), 'switch')}, ${plural(count('server'), 'host')}` + (sites.size > 1 ? ` across ${sites.size} sites` : '')
  return {
    name: str(raw.name) || 'Topology',
    subtitle: str(raw.subtitle) || fallback,
    status: STATES.includes(raw.status as State) ? (raw.status as State) : worst(nodes.map((node) => node.state)),
    nodes,
    edges,
  }
}

export function neighbours(graph: Graph): Map<string, Set<string>> {
  const out = new Map(graph.nodes.map((node) => [node.id, new Set<string>()]))
  for (const edge of graph.edges) {
    out.get(edge.source)?.add(edge.target)
    out.get(edge.target)?.add(edge.source)
  }
  return out
}

// Shortest hop path between two devices, as the node ids along it (empty if unreachable).
export function route(graph: Graph, from: string, to: string): string[] {
  const adj = neighbours(graph)
  const prev = new Map<string, string | null>([[from, null]])
  const queue = [from]
  while (queue.length) {
    const id = queue.shift()!
    if (id === to) break
    for (const next of adj.get(id) ?? []) {
      if (prev.has(next)) continue
      prev.set(next, id)
      queue.push(next)
    }
  }
  if (!prev.has(to)) return []
  const out: string[] = []
  for (let id: string | null = to; id !== null; id = prev.get(id) ?? null) out.unshift(id)
  return out
}

export const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
