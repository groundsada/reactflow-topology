import { EdgeLabelRenderer, getSmoothStepPath, type EdgeProps } from '@xyflow/react'
import type { Route } from './layout'
import type { GraphEdge } from './model'

export type LinkData = { edge: GraphEdge; route: Route; label: string; cls: string }

const RADIUS = 6

// An orthogonal polyline with its corners rounded.
function rounded(points: [number, number][]): string {
  const pts = points.filter((pt, idx) => idx === 0 || pt[0] !== points[idx - 1][0] || pt[1] !== points[idx - 1][1])
  let d = `M${pts[0][0]},${pts[0][1]}`
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1]
    const [cx, cy] = pts[i]
    const [nx, ny] = pts[i + 1]
    const r = Math.min(RADIUS, Math.hypot(cx - px, cy - py) / 2, Math.hypot(nx - cx, ny - cy) / 2)
    const inX = cx - Math.sign(cx - px) * r
    const inY = cy - Math.sign(cy - py) * r
    const outX = cx + Math.sign(nx - cx) * r
    const outY = cy + Math.sign(ny - cy) * r
    d += ` L${inX},${inY} Q${cx},${cy} ${outX},${outY}`
  }
  const last = pts[pts.length - 1]
  return `${d} L${last[0]},${last[1]}`
}

function tooltip(edge: GraphEdge) {
  return [...edge.ports, edge.vlans.length ? `VLAN ${edge.vlans.join(', ')}` : '', edge.scope === 'transit' ? 'transit: the domain reported no ports between these devices' : '']
    .filter(Boolean)
    .join('\n')
}

export function LinkEdge(props: EdgeProps) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition } = props
  const { edge, route, label, cls } = props.data as unknown as LinkData
  let d: string
  let lx: number
  let ly: number
  if (route.kind === 'bus') {
    const points: [number, number][] =
      route.gutter === null
        ? [[sourceX, sourceY], [sourceX, route.busY], [targetX, route.busY], [targetX, targetY]]
        : [[sourceX, sourceY], [sourceX, route.busY], [route.gutter, route.busY], [route.gutter, targetY], [targetX, targetY]]
    d = rounded(points)
    lx = sourceX
    ly = (sourceY + route.busY) / 2
  } else {
    ;[d, lx, ly] = getSmoothStepPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, borderRadius: RADIUS })
  }
  const title = tooltip(edge)
  return (
    <>
      <path className="vw-edge-hit" d={d}>
        {title && <title>{title}</title>}
      </path>
      <path className="vw-edge" d={d} />
      {label && route.kind === 'link' && (
        <EdgeLabelRenderer>
          <div className={`vw-edge-label ${cls}`} style={{ transform: `translate(-50%,-50%) translate(${lx}px,${ly}px)` }}>
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}

export const edgeTypes = { link: LinkEdge }
