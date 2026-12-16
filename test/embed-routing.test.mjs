import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

function vertices(d) {
  return [...d.matchAll(/([MLQ])([^MLQ]+)/g)].map(([, command, tail]) => {
    const numbers = tail.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi).map(Number)
    return command === 'Q' ? numbers.slice(-2) : numbers
  })
}

function intersects(a, b, c, d) {
  const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  const on = (p, q, r) => cross(p, q, r) === 0 && r[0] >= Math.min(p[0], q[0]) && r[0] <= Math.max(p[0], q[0]) && r[1] >= Math.min(p[1], q[1]) && r[1] <= Math.max(p[1], q[1])
  if (on(a, b, c) || on(a, b, d) || on(c, d, a) || on(c, d, b)) return true
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0
}

test('two cloud-switch uplinks do not share a midpoint or cross', async (t) => {
  const graph = {
    nodes: [
      { id: 'wan9000', role: 'cloud' },
      { id: 'wan9001', role: 'cloud' },
      { id: 's0', role: 'switch', site: 'NRP' },
      { id: 's1', role: 'switch', site: 'NRP' },
    ],
    edges: [
      { id: 'uplink-0', source: 'wan9000', target: 's0' },
      { id: 'uplink-1', source: 'wan9001', target: 's1' },
    ],
  }
  const root = fileURLToPath(new URL('../dist-embed', import.meta.url))
  const server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://localhost').pathname
    if (name === '/graph.json') {
      res.setHeader('Content-Type', 'application/json')
      return res.end(JSON.stringify(graph))
    }
    if (name === '/parent.html') {
      res.setHeader('Content-Type', 'text/html')
      return res.end(`<script>
        const graph = fetch('/graph.json').then(response => response.json())
        window.addEventListener('message', async event => {
          if (event.data?.topologyReady) document.querySelector('iframe').contentWindow.postMessage({ topology: await graph }, '*')
        })
      </script><iframe id="topo" src="/embed.html" sandbox="allow-scripts allow-downloads"></iframe>`)
    }
    if (!['/embed.html', '/embed.js', '/embed.css'].includes(name)) {
      res.statusCode = 404
      return res.end()
    }
    const file = path.join(root, name)
    res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html')
    res.end(fs.readFileSync(file))
  })
  await new Promise((resolve) => server.listen(0, resolve))
  t.after(() => server.close())
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(`http://localhost:${server.address().port}/parent.html`)
    const frame = page.frameLocator('#topo')
    await frame.locator('.vw-edge').first().waitFor()
    const paths = await frame.locator('.vw-edge').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('d')))
    assert.equal(paths.length, 2)
    const segments = paths.map(vertices).flatMap((points, edge) => points.slice(1).map((point, i) => ({ edge, a: points[i], b: point })))
    for (const [i, one] of segments.entries()) {
      for (const other of segments.slice(i + 1)) {
        if (one.edge !== other.edge) assert.equal(intersects(one.a, one.b, other.a, other.b), false, `${one.a}-${one.b} intersects ${other.a}-${other.b}`)
      }
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})
