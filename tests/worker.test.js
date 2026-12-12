import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, it } from 'node:test'
import '../web/auth-crypto.js'
import worker from '../worker/src/index.js'

const migration = await readFile(new URL('../worker/migrations/0001_initial.sql', import.meta.url), 'utf8')
const contexts = []
const testPepper = 'unit-test-pepper-not-for-production-5723'

class D1Mock {
  constructor() {
    this.sqlite = new DatabaseSync(':memory:')
    this.sqlite.exec(migration)
    this.sqlite.exec('PRAGMA foreign_keys = ON')
  }

  prepare(sql) {
    const db = this.sqlite
    let params = []
    const statement = {
      bind(...values) { params = values; return statement },
      async first() { return db.prepare(sql).get(...params) ?? null },
      async run() { const result = db.prepare(sql).run(...params); return { meta: { changes: Number(result.changes) } } },
      async all() { return { results: db.prepare(sql).all(...params) } },
    }
    return statement
  }

  async batch(statements) {
    this.sqlite.exec('BEGIN')
    try {
      const result = statements.map((statement) => {
        const statementResult = this.sqlite.prepare(statement.sql).run(...statement.params)
        return { meta: { changes: Number(statementResult.changes) } }
      })
      this.sqlite.exec('COMMIT')
      return result
    } catch (error) {
      this.sqlite.exec('ROLLBACK')
      throw error
    }
  }

  close() { this.sqlite.close() }
}

// Keep the D1 mock's prepared SQL and bindings available to the atomic batch adapter.
const originalPrepare = D1Mock.prototype.prepare
D1Mock.prototype.prepare = function prepare(sql) {
  const stmt = originalPrepare.call(this, sql)
  const bind = stmt.bind
  stmt.bind = (...values) => { stmt.sql = sql; stmt.params = values; bind(...values); return stmt }
  stmt.sql = sql
  stmt.params = []
  return stmt
}

class R2Mock {
  objects = new Map()
  async put(key, value) { this.objects.set(key, new Uint8Array(value)); return {} }
  async get(key) {
    const value = this.objects.get(key)
    return value ? { body: new Blob([value]).stream() } : null
  }
  async delete(key) { this.objects.delete(key) }
}

function setup() {
  const DB = new D1Mock()
  const STORAGE = new R2Mock()
  const pending = []
  const env = { DB, STORAGE, PASSWORD_PEPPER: testPepper }
  const ctx = { waitUntil(promise) { pending.push(promise) } }
  contexts.push(DB)
  return { env, ctx, pending }
}

async function request(path, { method = 'GET', body, cookie, origin = 'https://aferia.netlify.app', headers = {} } = {}, env, ctx) {
  const requestHeaders = new Headers(headers)
  requestHeaders.set('Origin', origin)
  requestHeaders.set('CF-Connecting-IP', '203.0.113.20')
  if (cookie) requestHeaders.set('Cookie', cookie)
  if (body !== undefined && !requestHeaders.has('Content-Type')) requestHeaders.set('Content-Type', 'application/json')
  return worker.fetch(new Request(`https://aferia-api.aresta-mobilidade.workers.dev${path}`, {
    method, headers: requestHeaders, body: body === undefined ? undefined : typeof body === 'string' ? body : body,
  }), env, ctx)
}

async function json(response) { return response.json() }
function salt() { return AferiaCrypto.newSalt() }
async function verifier(password, passwordSalt) { return AferiaCrypto.deriveVerifier(password, passwordSalt) }
async function register(env, ctx, email = `${randomUUID()}@example.invalid`, password = 'senha-segura-teste-123') {
  const passwordSalt = salt()
  const passwordVerifier = await verifier(password, passwordSalt)
  const response = await request('/auth/register', {
    method: 'POST', body: JSON.stringify({ email, passwordSalt, passwordVerifier, passwordLength: password.length }),
  }, env, ctx)
  return { response, data: await json(response), email, password, passwordSalt, passwordVerifier, cookie: response.headers.get('Set-Cookie')?.split(';')[0] }
}
async function login(env, ctx, email, password) {
  const challenge = await request('/auth/challenge', { method: 'POST', body: JSON.stringify({ email }) }, env, ctx)
  const challengeData = await json(challenge)
  const passwordVerifier = await verifier(password, challengeData.passwordSalt)
  const response = await request('/auth/login', { method: 'POST', body: JSON.stringify({ email, passwordVerifier }) }, env, ctx)
  return { response, data: await json(response), challengeData, cookie: response.headers.get('Set-Cookie')?.split(';')[0] }
}
async function gzip(value) {
  return new Response(new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
}
function workspace() {
  const datasetId = randomUUID()
  const runId = randomUUID()
  return [{
    id: datasetId,
    name: 'Pedidos de venda',
    origin: 'ERP',
    owner: 'Equipe teste',
    freq: 7,
    created: Date.now(),
    key: 'pedido_id',
    cols: ['pedido_id', 'valor'],
    rules: [['pedido_id', 'Obrigatório', '', 'Falha']],
    runs: [{
      id: runId,
      file: 'pedidos.csv',
      time: Date.now(),
      headerLine: 1,
      head: ['pedido_id', 'valor'],
      rows: [{ n: 2, a: ['P-001', '20,00'] }],
      rules: [['Estrutura', 'Colunas', '', 'Falha'], ['pedido_id', 'Obrigatório', '', 'Falha']],
      errors: [],
      score: 100,
      key: 'pedido_id',
    }],
  }]
}

afterEach(async () => {
  await Promise.all(contexts.splice(0).map((db) => { db.close(); return Promise.resolve() }))
})

describe('Aferia Worker API', () => {
  it('deriva um verificador PBKDF2 no formato esperado pelo Worker', async () => {
    const passwordSalt = AferiaCrypto.newSalt()
    const first = await AferiaCrypto.deriveVerifier('senha-segura-teste-123', passwordSalt)
    const second = await AferiaCrypto.deriveVerifier('senha-segura-teste-123', passwordSalt)
    const different = await AferiaCrypto.deriveVerifier('senha-segura-teste-124', passwordSalt)
    assert.equal(AferiaCrypto.iterations, 600_000)
    assert.match(passwordSalt, /^[A-Za-z0-9_-]{22}$/)
    assert.match(first, /^[A-Za-z0-9_-]{43}$/)
    assert.equal(first, second)
    assert.notEqual(first, different)
  })

  it('responde preflight somente às origens autorizadas e exige sessão', async () => {
    const { env, ctx, pending } = setup()
    const preflight = await request('/api/workspace', {
      method: 'OPTIONS',
      headers: { 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type,if-match' },
    }, env, ctx)
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get('Access-Control-Allow-Credentials'), 'true')
    assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /If-Match/)

    const forbidden = await request('/auth/me', { origin: 'https://evil.example' }, env, ctx)
    assert.equal(forbidden.status, 403)
    assert.equal(forbidden.headers.get('Access-Control-Allow-Origin'), null)

    const unauthenticated = await request('/api/workspace', {}, env, ctx)
    assert.equal(unauthenticated.status, 401)
    assert.deepEqual(await json(unauthenticated), { error: 'Entre na sua conta para continuar.' })
  })

  it('cria conta, autentica, persiste workspace comprimido e isola contas', async () => {
    const { env, ctx, pending } = setup()
    const owner = await register(env, ctx)
    assert.equal(owner.response.status, 201)
    assert.match(owner.response.headers.get('Set-Cookie'), /HttpOnly/)
    assert.match(owner.response.headers.get('Set-Cookie'), /SameSite=None; Partitioned/)
    assert.equal(owner.data.user.email, owner.email)

    const initial = await request('/api/workspace', { cookie: owner.cookie }, env, ctx)
    assert.deepEqual(await json(initial), { sources: [], revision: 0 })
    assert.equal(initial.headers.get('ETag'), '"0"')

    const sources = workspace()
    const payload = await gzip(sources)
    const saved = await request('/api/workspace', {
      method: 'PUT', cookie: owner.cookie,
      headers: { 'If-Match': '0', 'Content-Type': 'application/gzip' }, body: payload,
    }, env, ctx)
    assert.equal(saved.status, 200)
    assert.deepEqual(await json(saved), { ok: true, revision: 1 })
    assert.equal(saved.headers.get('ETag'), '"1"')
    assert.equal(env.STORAGE.objects.size, 1)

    const ownerRow = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(owner.email).first()
    const meta = await env.DB.prepare('SELECT dataset_count,run_count,row_count,revision FROM workspaces WHERE user_id = ?').bind(ownerRow.id).first()
    assert.equal(meta.dataset_count, 1)
    assert.equal(meta.run_count, 1)
    assert.equal(meta.row_count, 1)
    assert.equal(meta.revision, 1)
    const dataset = await env.DB.prepare('SELECT name,latest_score,run_count FROM datasets WHERE user_id = ?').bind(ownerRow.id).first()
    assert.deepEqual({ ...dataset }, { name: 'Pedidos de venda', latest_score: 100, run_count: 1 })
    const run = await env.DB.prepare('SELECT file_name,row_count,score,error_count FROM import_runs WHERE user_id = ?').bind(ownerRow.id).first()
    assert.deepEqual({ ...run }, { file_name: 'pedidos.csv', row_count: 1, score: 100, error_count: 0 })

    const stale = await request('/api/workspace', {
      method: 'PUT', cookie: owner.cookie,
      headers: { 'If-Match': '0', 'Content-Type': 'application/json' }, body: JSON.stringify([]),
    }, env, ctx)
    assert.equal(stale.status, 409)

    const other = await register(env, ctx)
    const otherData = await request('/api/workspace', { cookie: other.cookie }, env, ctx)
    assert.deepEqual(await json(otherData), { sources: [], revision: 0 })
    // Node ignores encodeBody. Simulate Workers' automatic compression, then
    // the single decoding step performed by fetch before response.json().
    const NativeResponse = globalThis.Response
    let ownerData
    try {
      globalThis.Response = class extends NativeResponse {
        constructor(body, init) {
          const auto = init?.headers?.get('Content-Encoding') === 'gzip' && init.encodeBody !== 'manual'
          super(auto ? body.pipeThrough(new CompressionStream('gzip')) : body, init)
        }
      }
      ownerData = await request('/api/workspace', { cookie: owner.cookie }, env, ctx)
    } finally {
      globalThis.Response = NativeResponse
    }
    assert.equal(ownerData.headers.get('Content-Encoding'), 'gzip')
    const decoded = await new Response(ownerData.body.pipeThrough(new DecompressionStream('gzip'))).json()
    assert.deepEqual(decoded, sources)
    assert.equal(decoded[0].id, sources[0].id)
    assert.equal(decoded[0].runs[0].rows[0].a[0], 'P-001')

    await Promise.all(pending)
  })

  it('rejeita dados inválidos, payloads ausentes e precondições de concorrência', async () => {
    const { env, ctx } = setup()
    const owner = await register(env, ctx)
    const missingRevision = await request('/api/workspace', {
      method: 'PUT', cookie: owner.cookie, body: JSON.stringify([]),
    }, env, ctx)
    assert.equal(missingRevision.status, 428)

    const invalid = workspace()
    invalid[0].id = 'não-e-uuid'
    const rejected = await request('/api/workspace', {
      method: 'PUT', cookie: owner.cookie,
      headers: { 'If-Match': '0' }, body: JSON.stringify(invalid),
    }, env, ctx)
    assert.equal(rejected.status, 400)
    assert.equal(env.STORAGE.objects.size, 0)

    const tooMany = Array.from({ length: 61 }, () => ({ id: randomUUID() }))
    const capped = await request('/api/workspace', {
      method: 'PUT', cookie: owner.cookie,
      headers: { 'If-Match': '0' }, body: JSON.stringify(tooMany),
    }, env, ctx)
    assert.equal(capped.status, 400)
    assert.equal(env.STORAGE.objects.size, 0)
  })

  it('troca a senha com revalidação e invalida as outras sessões', async () => {
    const { env, ctx } = setup()
    const owner = await register(env, ctx)
    const secondSession = await login(env, ctx, owner.email, owner.password)
    assert.equal(secondSession.response.status, 200)
    const secondCookie = secondSession.cookie
    const badCurrent = await verifier('senha-incorreta', owner.passwordSalt)
    const newPasswordSalt = salt()
    const newPasswordVerifier = await verifier('nova-senha-forte-456', newPasswordSalt)

    const incorrect = await request('/auth/password', {
      method: 'POST', cookie: owner.cookie,
      body: JSON.stringify({ currentVerifier: badCurrent, newSalt: newPasswordSalt, newVerifier: newPasswordVerifier, newPasswordLength: 22 }),
    }, env, ctx)
    assert.equal(incorrect.status, 400)

    const currentVerifier = await verifier(owner.password, owner.passwordSalt)
    const changed = await request('/auth/password', {
      method: 'POST', cookie: secondCookie,
      body: JSON.stringify({ currentVerifier, newSalt: newPasswordSalt, newVerifier: newPasswordVerifier, newPasswordLength: 22 }),
    }, env, ctx)
    assert.equal(changed.status, 200)

    const revoked = await request('/auth/me', { cookie: owner.cookie }, env, ctx)
    assert.equal(revoked.status, 401)
    const oldLogin = await login(env, ctx, owner.email, owner.password)
    assert.equal(oldLogin.response.status, 401)
    const newLogin = await login(env, ctx, owner.email, 'nova-senha-forte-456')
    assert.equal(newLogin.response.status, 200)
  })

  it('limita tentativas e apaga a sessão ao sair', async () => {
    const { env, ctx } = setup()
    const owner = await register(env, ctx)
    const key = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`login:${owner.email}:${'203.0.113.20'}`))
    const hash = [...new Uint8Array(key)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    await env.DB.prepare('INSERT INTO auth_attempts(key,hits,window_started_at) VALUES(?,?,?)').bind(hash, 5, Date.now()).run()
    const limitedVerifier = await verifier(owner.password, owner.passwordSalt)
    const limited = await request('/auth/login', {
      method: 'POST', body: JSON.stringify({ email: owner.email, passwordVerifier: limitedVerifier }),
    }, env, ctx)
    assert.equal(limited.status, 429)

    const logout = await request('/auth/logout', { method: 'POST', cookie: owner.cookie, body: '{}' }, env, ctx)
    assert.equal(logout.status, 200)
    assert.match(logout.headers.get('Set-Cookie'), /Max-Age=0/)
    const after = await request('/auth/me', { cookie: owner.cookie }, env, ctx)
    assert.equal(after.status, 401)
  })
})
