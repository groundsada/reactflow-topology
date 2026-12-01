import { getNodesBounds, getViewportForBounds, type Node } from '@xyflow/react'
import { toPng, toSvg } from 'html-to-image'
import { deflateRaw } from 'pako'
import type { Box, Frame } from './layout'
import type { Graph } from './model'

export type ExportKind = 'drawio' | 'svg' | 'png' | 'json'

export const EXPORTS: { kind: ExportKind; label: string; hint: string }[] = [
  { kind: 'drawio', label: 'draw.io', hint: '.drawio, editable' },
  { kind: 'svg', label: 'SVG', hint: 'vector image' },
  { kind: 'png', label: 'PNG', hint: '2x raster' },
  { kind: 'json', label: 'JSON', hint: 'graph data' },
]

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'topology'

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function dataUrlBlob(url: string): Blob {
  const [head, body] = url.split(',', 2)
  const type = head.slice(5).split(';')[0]
  if (head.endsWith(';base64')) {
    const bin = atob(body)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type })
  }
  return new Blob([decodeURIComponent(body)], { type })
}

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// draw.io stores each <diagram> payload as base64(deflateRaw(encodeURIComponent(xml))).
function compress(xml: string) {
  const bytes = deflateRaw(encodeURIComponent(xml))
  let bin = ''
  for (const byte of bytes) bin += String.fromCharCode(byte)
  return btoa(bin)
}

// The diagram exactly as laid out on screen, including any nodes the user dragged.
function drawio(graph: Graph, boxes: Map<string, Box>, frames: Frame[]): Blob {
  const cells: string[] = ['<mxCell id="0"/>', '<mxCell id="1" parent="0"/>']
  const ids = new Map<string, string>()
  frames.forEach((frame, idx) => {
    const style = 'rounded=1;arcSize=3;dashed=1;dashPattern=4 4;fillColor=none;strokeColor=#CBD5E1;align=left;verticalAlign=top;spacingLeft=10;spacingTop=4;fontFamily=Courier New;fontSize=11;fontColor=#64748B;'
    cells.push(`<mxCell id="f${idx}" value="${esc(frame.site)}" style="${style}" vertex="1" parent="1"><mxGeometry x="${frame.x}" y="${frame.y}" width="${frame.w}" height="${frame.h}" as="geometry"/></mxCell>`)
  })
  graph.nodes.forEach((node, idx) => {
    const box = boxes.get(node.id)
    if (!box) return
    const id = `n${idx}`
    ids.set(node.id, id)
    const upper = node.role === 'switch' || node.role === 'site'
    const failed = node.state === 'FAILED'
    const fill = upper ? '#0F172A' : failed ? '#FEF2F2' : '#FFFFFF'
    const stroke = failed ? '#EF4444' : upper ? '#0F172A' : '#E2E8F0'
    const ink = upper ? '#F8FAFC' : '#0F172A'
    const dashed = node.role === 'lan' || node.role === 'cloud' ? 'dashed=1;' : ''
    const value = `<b>${esc(node.label)}</b>` + (node.detail ? `<br><font color="${upper ? '#94A3B8' : '#64748B'}" style="font-size:9px">${esc(node.detail)}</font>` : '')
    const style = `rounded=1;arcSize=10;whiteSpace=wrap;html=1;align=left;spacingLeft=12;fontFamily=Courier New;fontSize=11;fillColor=${fill};strokeColor=${stroke};fontColor=${ink};${dashed}`
    cells.push(`<mxCell id="${id}" value="${esc(value)}" style="${esc(style)}" vertex="1" parent="1"><mxGeometry x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" as="geometry"/></mxCell>`)
  })
  graph.edges.forEach((edge, idx) => {
    const source = ids.get(edge.source)
    const target = ids.get(edge.target)
    if (!source || !target) return
    const stroke = edge.down ? 'strokeColor=#EF4444;dashed=1;dashPattern=2 4;' : edge.scope === 'transit' ? 'strokeColor=#94A3B8;dashed=1;' : 'strokeColor=#94A3B8;'
    const label = edge.vlans.length ? `VLAN ${edge.vlans.join(',')}` : edge.speed
    const style = `edgeStyle=orthogonalEdgeStyle;rounded=1;endArrow=none;html=1;fontFamily=Courier New;fontSize=9;fontColor=#64748B;${stroke}`
    cells.push(`<mxCell id="e${idx}" value="${esc(label)}" style="${esc(style)}" edge="1" parent="1" source="${source}" target="${target}"><mxGeometry relative="1" as="geometry"/></mxCell>`)
  })
  const model = `<mxGraphModel grid="0" page="0" gridSize="10" guides="1" tooltips="1" connect="1" arrows="0" fold="1"><root>${cells.join('')}</root></mxGraphModel>`
  const file = `<?xml version="1.0" encoding="UTF-8"?>\n<mxfile host="topology-viewer"><diagram name="${esc(graph.name)}" id="topology">${compress(model)}</diagram></mxfile>`
  return new Blob([file], { type: 'application/vnd.jgraph.mxfile' })
}

const PAD = 48

async function image(kind: 'svg' | 'png', root: HTMLElement, nodes: Node[]): Promise<Blob> {
  const viewport = root.querySelector<HTMLElement>('.react-flow__viewport')
  if (!viewport) throw new Error('nothing to export')
  const bounds = getNodesBounds(nodes)
  const width = Math.ceil(bounds.width + PAD * 2)
  const height = Math.ceil(bounds.height + PAD * 2)
  const view = getViewportForBounds(bounds, width, height, 0.1, 4, 0)
  const options = {
    backgroundColor: getComputedStyle(root).getPropertyValue('--canvas').trim() || '#FAFAFA',
    width,
    height,
    pixelRatio: 2,
    style: { width: `${width}px`, height: `${height}px`, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` },
    filter: (el: HTMLElement) => !el.classList?.contains('react-flow__handle'),
  }
  return dataUrlBlob(kind === 'png' ? await toPng(viewport, options) : await toSvg(viewport, options))
}

export async function exportAs(kind: ExportKind, graph: Graph, ctx: { root: HTMLElement; nodes: Node[]; boxes: Map<string, Box>; frames: Frame[] }) {
  const base = slug(graph.name)
  if (kind === 'json') return save(new Blob([JSON.stringify(graph, null, 2)], { type: 'application/json' }), `${base}.json`)
  if (kind === 'drawio') return save(drawio(graph, ctx.boxes, ctx.frames), `${base}.drawio`)
  return save(await image(kind, ctx.root, ctx.nodes.filter((node) => node.type === 'card' || node.type === 'frame')), `${base}.${kind}`)
}
