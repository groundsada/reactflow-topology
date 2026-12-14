import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Icon } from './icons'
import type { GraphNode } from './model'

export type CardData = { node: GraphNode; full: string }
export type FrameData = { site: string; count: number }

const STATE_LABEL = { OK: 'healthy', WARNING: 'warning', FAILED: 'error', UNKNOWN: 'no recent report' } as const
const ROLE_ICON = { switch: 'switch', site: 'switch', server: 'server', cloud: 'cloud', lan: 'lan' } as const

function tooltip(node: GraphNode, full: string) {
  return [full, node.detail, node.state ? `state: ${STATE_LABEL[node.state]}` : '', ...node.issues].filter(Boolean).join('\n')
}

function Handles() {
  return (
    <>
      <Handle type="target" id="t-top" position={Position.Top} />
      <Handle type="target" id="t-left" position={Position.Left} />
      <Handle type="source" id="s-bottom" position={Position.Bottom} />
      <Handle type="source" id="s-right" position={Position.Right} />
    </>
  )
}

export function CardNode({ data }: NodeProps) {
  const { node, full } = data as unknown as CardData
  const upper = node.role === 'switch' || node.role === 'site'
  return (
    <div className={`vw-card role-${node.role} ${node.state ? `state-${node.state.toLowerCase()}` : ''}`} title={tooltip(node, full)}>
      <Handles />
      <div className="vw-card-head">
        {upper ? (
          <span className="vw-card-icon">
            <Icon name={ROLE_ICON[node.role]} size={14} />
          </span>
        ) : node.role === 'cloud' ? (
          <Icon name="cloud" size={14} />
        ) : null}
        <span className="vw-card-name">{node.label}</span>
        {node.state && <span className="vw-dot" aria-label={STATE_LABEL[node.state]} />}
      </div>
      {node.detail && <div className="vw-card-meta">{node.detail}</div>}
    </div>
  )
}

export function FrameNode({ data }: NodeProps) {
  const { site, count } = data as unknown as FrameData
  return (
    <div className="vw-frame">
      <span className="vw-frame-label">
        {site}
        <span className="vw-frame-count">{count}</span>
      </span>
    </div>
  )
}

export const nodeTypes = { card: CardNode, frame: FrameNode }
