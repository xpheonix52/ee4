import express, { type Request, type Response, type NextFunction } from 'express'
import cookieParser from 'cookie-parser'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { api, HttpError, hiddenForActor, resolveActor } from './routes.js'
import { handleMcp } from './mcp.js'
import { startAllNumbers } from './core.js'
import { startBackground } from './background.js'

const app = express()
// Behind a reverse proxy set TRUST_PROXY=1 so the real client IP is used (login throttling depends on it).
// Left off by default: otherwise anyone could fake their IP with an X-Forwarded-For header.
app.set('trust proxy', Number(process.env.TRUST_PROXY) || false)
app.use(express.json({ limit: '5mb' }))
app.use(cookieParser())

// package.json sits one level up from server/ (source) and two up from dist/server/ (built).
const pkgFile = ['../package.json', '../../package.json'].map((p) => path.resolve(path.dirname(fileURLToPath(import.meta.url)), p)).find((p) => fs.existsSync(p))
const version = pkgFile ? (JSON.parse(fs.readFileSync(pkgFile, 'utf8')).version as string) : 'unknown'
// The version lets anyone check from outside that a server picked up the latest release.
app.get('/healthz', (_req, res) => { res.json({ ok: true, version }) })
app.use('/api/v1', api)

app.post('/mcp', async (req, res) => {
  // MCP is for programs holding an API key, never a browser session; personal accounts have no business here.
  const actor = resolveActor(req, true, true)
  if (!actor) { res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unauthorized: send "Authorization: Bearer <api key>" or add ?key=<api key> to the URL' }, id: null }); return }
  if (actor.role === 'personal') { res.status(403).json({ jsonrpc: '2.0', error: { code: -32003, message: 'Personal accounts cannot use the team MCP server' }, id: null }); return }
  await handleMcp(req, res, hiddenForActor(actor))
})
app.all('/mcp', (_req, res) => { res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed. Use POST.' }, id: null }) })

app.use('/api', (_req, res) => { res.status(404).json({ error: 'Unknown API route' }) })

// Built UI lives in dist/web: next to dist/server in production, or ../dist/web when running from source.
const here = path.dirname(fileURLToPath(import.meta.url))
const webDir = [path.resolve(here, '../web'), path.resolve(here, '../dist/web')].find((d) => fs.existsSync(path.join(d, 'assets')))
if (webDir) {
  app.use(express.static(webDir, { index: false, maxAge: '1h' }))
  app.get(/.*/, (_req, res) => { res.setHeader('cache-control', 'no-cache'); res.sendFile(path.join(webDir, 'index.html')) })
}

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof HttpError ? err.status : err?.status || (err?.code === 'LIMIT_FILE_SIZE' ? 413 : 500)
  if (status >= 500) console.error(err)
  if (!res.headersSent) res.status(status).json({ error: err?.message || 'Something went wrong on the server' })
})

process.on('unhandledRejection', (e) => console.error('[unhandled]', e))

const port = Number(process.env.PORT) || 3000
app.listen(port, () => {
  console.log(`Switchboard running on http://localhost:${port}`)
  startBackground()
  startAllNumbers()
})
