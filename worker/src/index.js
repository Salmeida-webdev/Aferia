const SESSION_COOKIE = '__Host-aferia_session'
const SESSION_SECONDS = 7 * 24 * 60 * 60
const MAX_AUTH_BODY = 16_000
const MAX_COMPRESSED_WORKSPACE = 20 * 1024 * 1024
const MAX_WORKSPACE_BYTES = 50 * 1024 * 1024
const MAX_DATASETS = 60
const MAX_RUNS = 800
const MAX_ROWS = 500_000
const MAX_COLUMNS = 200
const RULE_TYPES = new Set(['Obrigatório', 'Sem duplicidade', 'Número', 'Inteiro', 'Data ISO', 'E-mail', 'Valores permitidos', 'Intervalo', 'Colunas'])
const SEVERITIES = new Set(['Falha', 'Atenção'])
const ALLOWED_ORIGINS = new Set([
  'https://aferia.netlify.app',
  'http://localhost:8888',
  'http://127.0.0.1:8888',
])

class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function corsHeaders(origin) {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff',
  })
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Access-Control-Allow-Credentials', 'true')
    headers.set('Access-Control-Expose-Headers', 'ETag')
  }
  return headers
}

function json(data, status, origin, extraHeaders = {}) {
  const headers = corsHeaders(origin)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  for (const [key, value] of Object.entries(extraHeaders)) headers.set(key, value)
  return new Response(JSON.stringify(data), { status, headers })
}

function cookieHeader(token, clear = false) {
  const age = clear ? 0 : SESSION_SECONDS
  const value = clear ? '' : token
  return `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=None; Partitioned`
}

function randomBytes(size) {
  return crypto.getRandomValues(new Uint8Array(size))
}

function toBase64Url(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function fromBase64Url(value) {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/')
  const binary = atob(normalized + '='.repeat((4 - normalized.length % 4) % 4))
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function verifierBytes(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) {
    throw new ApiError(400, 'A verificação da senha não está válida.')
  }
  const bytes = fromBase64Url(value)
  if (bytes.byteLength !== 32) throw new ApiError(400, 'A verificação da senha não está válida.')
  return bytes
}

function passwordSaltBytes(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(value)) {
    throw new ApiError(400, 'A chave da senha não está válida.')
  }
  const bytes = fromBase64Url(value)
  if (bytes.byteLength !== 16) throw new ApiError(400, 'A chave da senha não está válida.')
  return bytes
}

async function passwordDigest(verifier, env) {
  if (typeof env.PASSWORD_PEPPER !== 'string' || env.PASSWORD_PEPPER.length < 32) {
    throw new ApiError(503, 'A autenticação está temporariamente indisponível.')
  }
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(env.PASSWORD_PEPPER), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  )
  const digest = await crypto.subtle.sign('HMAC', key, verifier)
  return new Uint8Array(digest)
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false
  let difference = 0
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index]
  return difference === 0
}

function parseEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError(400, 'Informe um e-mail válido.')
  }
  return email
}

async function passwordChallenge(request, env, origin) {
  const { email: value } = await readJson(request)
  const email = parseEmail(value)
  const user = await env.DB.prepare('SELECT password_salt FROM users WHERE email = ?').bind(email).first()
  const salt = user?.password_salt || toBase64Url(new Uint8Array(await crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode(`aferia-login-challenge-v1:${email}`),
  )).slice(0, 16))
  return json({ passwordSalt: salt, iterations: 600_000 }, 200, origin)
}

async function readJson(request, limit = MAX_AUTH_BODY) {
  const statedLength = Number(request.headers.get('Content-Length') || 0)
  if (statedLength > limit) throw new ApiError(413, 'A solicitação é grande demais.')
  const bytes = new Uint8Array(await request.arrayBuffer())
  if (bytes.byteLength > limit) throw new ApiError(413, 'A solicitação é grande demais.')
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new ApiError(400, 'O conteúdo enviado não é válido.')
  }
}

async function hitAuthLimit(db, request, email, scope) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
  const key = await sha256Hex(`${scope}:${email}:${ip}`)
  const now = Date.now()
  const windowMs = 15 * 60 * 1000
  const existing = await db.prepare('SELECT hits, window_started_at FROM auth_attempts WHERE key = ?')
    .bind(key).first()
  if (existing && now - existing.window_started_at < windowMs && existing.hits >= 5) {
    throw new ApiError(429, 'Muitas tentativas. Aguarde 15 minutos e tente novamente.')
  }
  await db.prepare(`
    INSERT INTO auth_attempts(key, hits, window_started_at) VALUES(?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET
      hits = CASE WHEN excluded.window_started_at - auth_attempts.window_started_at >= ?
        THEN 1 ELSE auth_attempts.hits + 1 END,
      window_started_at = CASE WHEN excluded.window_started_at - auth_attempts.window_started_at >= ?
        THEN excluded.window_started_at ELSE auth_attempts.window_started_at END
  `).bind(key, now, windowMs, windowMs).run()
  if (now % (60 * 60 * 1000) < 60_000) {
    await db.prepare('DELETE FROM auth_attempts WHERE window_started_at < ?').bind(now - 24 * 60 * 60 * 1000).run()
  }
  return key
}

function sessionToken(request) {
  const cookie = request.headers.get('Cookie') || ''
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`))
  return match?.[1] || null
}

async function sessionUser(request, env) {
  const token = sessionToken(request)
  if (!token) throw new ApiError(401, 'Entre na sua conta para continuar.')
  const tokenHash = await sha256Hex(token)
  const row = await env.DB.prepare(`
    SELECT s.user_id, s.token_hash, u.email
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).bind(tokenHash, Date.now()).first()
  if (!row) throw new ApiError(401, 'Sua sessão expirou. Entre novamente.')
  return { id: row.user_id, email: row.email, tokenHash: row.token_hash }
}

async function createSession(userId, env) {
  const token = toBase64Url(randomBytes(32))
  const tokenHash = await sha256Hex(token)
  const now = Date.now()
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now).run()
  await env.DB.prepare('INSERT INTO sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)')
    .bind(tokenHash, userId, now, now + SESSION_SECONDS * 1000).run()
  return cookieHeader(token)
}

async function register(request, env, origin) {
  const { email: value, passwordSalt: saltValue, passwordVerifier, passwordLength } = await readJson(request)
  const email = parseEmail(value)
  const salt = passwordSaltBytes(saltValue)
  const verifier = verifierBytes(passwordVerifier)
  if (!Number.isInteger(passwordLength) || passwordLength < 12 || passwordLength > 128) {
    throw new ApiError(400, 'Use uma senha com pelo menos 12 caracteres.')
  }
  const limitKey = await hitAuthLimit(env.DB, request, email, 'register')
  const id = crypto.randomUUID()
  const passwordHash = await passwordDigest(verifier, env)
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users(id,email,password_salt,password_hash,created_at) VALUES(?,?,?,?,?)')
        .bind(id, email, saltValue, toBase64Url(passwordHash), Date.now()),
      env.DB.prepare('INSERT INTO workspaces(user_id,object_key,revision,updated_at) VALUES(?,NULL,0,?)')
        .bind(id, Date.now()),
    ])
  } catch (error) {
    if (String(error?.message || '').toLowerCase().includes('unique')) {
      throw new ApiError(409, 'Já existe uma conta com esse e-mail.')
    }
    throw error
  }
  await env.DB.prepare('DELETE FROM auth_attempts WHERE key = ?').bind(limitKey).run()
  const cookie = await createSession(id, env)
  return json({ user: { email } }, 201, origin, { 'Set-Cookie': cookie })
}

async function login(request, env, origin) {
  const { email: value, passwordVerifier } = await readJson(request)
  const email = parseEmail(value)
  const verifier = verifierBytes(passwordVerifier)
  const limitKey = await hitAuthLimit(env.DB, request, email, 'login')
  const user = await env.DB.prepare('SELECT id,email,password_salt,password_hash FROM users WHERE email = ?')
    .bind(email).first()
  const actual = await passwordDigest(verifier, env)
  const expected = user ? fromBase64Url(user.password_hash) : randomBytes(32)
  if (!user || !constantTimeEqual(actual, expected)) {
    throw new ApiError(401, 'Confira o e-mail e a senha.')
  }
  await env.DB.prepare('DELETE FROM auth_attempts WHERE key = ?').bind(limitKey).run()
  const cookie = await createSession(user.id, env)
  return json({ user: { email: user.email } }, 200, origin, { 'Set-Cookie': cookie })
}

async function logout(request, env, origin) {
  const token = sessionToken(request)
  if (token) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run()
  }
  return json({ ok: true }, 200, origin, { 'Set-Cookie': cookieHeader('', true) })
}

async function changePassword(request, env, origin) {
  const user = await sessionUser(request, env)
  const { currentVerifier, newSalt: saltValue, newVerifier, newPasswordLength } = await readJson(request)
  const currentBytes = verifierBytes(currentVerifier)
  const salt = passwordSaltBytes(saltValue)
  const verifier = verifierBytes(newVerifier)
  if (!Number.isInteger(newPasswordLength) || newPasswordLength < 12 || newPasswordLength > 128) {
    throw new ApiError(400, 'Use uma senha com pelo menos 12 caracteres.')
  }
  const record = await env.DB.prepare('SELECT password_salt,password_hash FROM users WHERE id = ?')
    .bind(user.id).first()
  const oldHash = await passwordDigest(currentBytes, env)
  if (!constantTimeEqual(oldHash, fromBase64Url(record.password_hash))) {
    throw new ApiError(400, 'A senha atual está incorreta.')
  }
  const passwordHash = await passwordDigest(verifier, env)
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?')
      .bind(saltValue, toBase64Url(passwordHash), user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?')
      .bind(user.id, user.tokenHash),
  ])
  return json({ ok: true }, 200, origin)
}

async function decompressWorkspace(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  const reader = stream.getReader()
  const parts = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > MAX_WORKSPACE_BYTES) {
      await reader.cancel()
      throw new ApiError(413, 'O histórico da conta excede o limite por envio.')
    }
    parts.push(value)
  }
  const result = new Uint8Array(size)
  let offset = 0
  for (const part of parts) { result.set(part, offset); offset += part.byteLength }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(result) }
  catch { throw new ApiError(400, 'O arquivo de dados não está codificado em UTF-8.') }
}

function validateWorkspace(value) {
  if (!Array.isArray(value) || value.length > MAX_DATASETS) {
    throw new ApiError(400, 'O conjunto de dados não é válido ou excede o limite da conta.')
  }
  const datasetIds = new Set()
  const allRunIds = new Set()
  let totalRows = 0
  const totalRuns = value.reduce((total, source) => total + (Array.isArray(source?.runs) ? source.runs.length : MAX_RUNS + 1), 0)
  if (totalRuns > MAX_RUNS) throw new ApiError(400, 'O histórico excede o limite de versões da conta.')
  for (const source of value) {
    if (!source || typeof source !== 'object') throw new ApiError(400, 'Há um conjunto inválido no envio.')
    if (typeof source.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(source.id) || datasetIds.has(source.id)) {
      throw new ApiError(400, 'O identificador de um conjunto é inválido.')
    }
    datasetIds.add(source.id)
    if (typeof source.name !== 'string' || !source.name.trim() || source.name.length > 140
      || typeof source.origin !== 'string' || source.origin.length > 160
      || typeof source.owner !== 'string' || source.owner.length > 140
      || !Number.isInteger(source.freq) || source.freq < 1 || source.freq > 3650
      || !Number.isSafeInteger(source.created) || source.created < 0
      || (source.key !== undefined && typeof source.key !== 'string')
      || !Array.isArray(source.cols) || source.cols.length < 1 || source.cols.length > MAX_COLUMNS
      || !Array.isArray(source.rules) || source.rules.length > 250
      || !Array.isArray(source.runs)) {
      throw new ApiError(400, 'Revise os dados, a frequência e as regras do conjunto.')
    }
    if (source.key && (!source.cols.includes(source.key) || source.key.length > 160)) {
      throw new ApiError(400, 'A chave de comparação precisa corresponder a uma coluna cadastrada.')
    }
    if (source.cols.some((column) => typeof column !== 'string' || !column.trim() || column.length > 160)
      || new Set(source.cols).size !== source.cols.length) {
      throw new ApiError(400, 'Revise os nomes e as repetições das colunas.')
    }
    for (const rule of source.rules) {
      if (!Array.isArray(rule) || rule.length !== 4
        || typeof rule[0] !== 'string' || !source.cols.includes(rule[0])
        || !RULE_TYPES.has(rule[1]) || typeof rule[2] !== 'string' || rule[2].length > 500
        || !SEVERITIES.has(rule[3])) {
        throw new ApiError(400, 'Há uma regra inválida no conjunto.')
      }
    }
    for (const run of source.runs) {
      if (!run || typeof run.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(run.id) || allRunIds.has(run.id)) {
        throw new ApiError(400, 'O identificador de uma importação é inválido.')
      }
      allRunIds.add(run.id)
      if (typeof run.file !== 'string' || run.file.length > 255
        || !Number.isSafeInteger(run.time) || run.time < 0 || !Array.isArray(run.rows)
        || !Array.isArray(run.errors) || !Array.isArray(run.head) || run.head.length > MAX_COLUMNS
        || !Array.isArray(run.rules) || run.rules.length > 251
        || !Number.isFinite(run.score) || run.score < 0 || run.score > 100) {
        throw new ApiError(400, 'Revise os dados de uma versão importada.')
      }
      totalRows += run.rows.length
      if (totalRows > MAX_ROWS) throw new ApiError(400, 'O espaço excede o limite de 500 mil linhas de histórico.')
      if (run.head.some((column) => typeof column !== 'string' || column.length > 160)) {
        throw new ApiError(400, 'O cabeçalho de uma versão é inválido.')
      }
      if (run.rows.some((row) => !row || !Number.isSafeInteger(row.n) || row.n < 1
        || !Array.isArray(row.a) || row.a.length > MAX_COLUMNS
        || row.a.some((cell) => typeof cell !== 'string' || cell.length > 2_000_000))) {
        throw new ApiError(400, 'Há uma linha inválida nos dados importados.')
      }
      if (run.rules.some((rule) => !Array.isArray(rule) || rule.length !== 4
        || rule.some((part) => typeof part !== 'string' || part.length > 500))) {
        throw new ApiError(400, 'Há uma regra inválida em uma versão importada.')
      }
      if (run.errors.some((issue) => !issue || !Number.isSafeInteger(issue.i) || issue.i < 0
        || issue.i >= run.rules.length || !Number.isSafeInteger(issue.n) || issue.n < 1
        || ['c', 'v', 'msg', 'level'].some((key) => typeof issue[key] !== 'string' || issue[key].length > 2_000_000))) {
        throw new ApiError(400, 'Há uma ocorrência inválida em uma versão importada.')
      }
    }
  }
  return value
}

function datasetStatements(env, userId, sources, revision, now) {
  const statements = [
    env.DB.prepare(`UPDATE workspaces
      SET object_key = ?, revision = revision + 1, updated_at = ?, dataset_count = ?, run_count = ?, row_count = ?
      WHERE user_id = ? AND revision = ?`)
      .bind(null, now, sources.length, sources.reduce((n, s) => n + s.runs.length, 0),
        sources.reduce((n, s) => n + s.runs.reduce((m, r) => m + r.rows.length, 0), 0), userId, revision),
    env.DB.prepare(`DELETE FROM import_runs WHERE user_id = ?
      AND EXISTS(SELECT 1 FROM workspaces WHERE user_id = ? AND revision = ?)`)
      .bind(userId, userId, revision + 1),
    env.DB.prepare(`DELETE FROM datasets WHERE user_id = ?
      AND EXISTS(SELECT 1 FROM workspaces WHERE user_id = ? AND revision = ?)`)
      .bind(userId, userId, revision + 1),
  ]
  for (const source of sources) {
    const latest = source.runs[0]
    const created = Number.isFinite(source.created) ? source.created : now
    statements.push(env.DB.prepare(`INSERT INTO datasets
      (id,user_id,name,origin,owner,frequency_days,key_column,columns_json,rules_json,created_at,updated_at,latest_score,latest_run_at,run_count)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM workspaces WHERE user_id = ? AND revision = ?)`)
      .bind(source.id, userId, source.name.trim(), source.origin, source.owner, source.freq,
        source.key || '', JSON.stringify(source.cols), JSON.stringify(source.rules), created, now,
        latest?.score ?? null, latest?.time ?? null, source.runs.length, userId, revision + 1))
    for (const run of source.runs) {
      statements.push(env.DB.prepare(`INSERT INTO import_runs
        (id,dataset_id,user_id,file_name,imported_at,row_count,score,error_count)
        SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM workspaces WHERE user_id = ? AND revision = ?)`)
        .bind(run.id, source.id, userId, run.file, run.time, run.rows.length, run.score,
          run.errors.length, userId, revision + 1))
    }
  }
  return statements
}

async function getWorkspace(user, env, origin) {
  const row = await env.DB.prepare('SELECT object_key,revision FROM workspaces WHERE user_id = ?')
    .bind(user.id).first()
  if (!row) throw new ApiError(404, 'Não foi possível abrir os dados desta conta.')
  const headers = corsHeaders(origin)
  headers.set('ETag', `"${row.revision}"`)
  if (!row.object_key) {
    headers.set('Content-Type', 'application/json; charset=utf-8')
    return new Response(JSON.stringify({ sources: [], revision: row.revision }), { status: 200, headers })
  }
  const object = await env.STORAGE.get(row.object_key)
  if (!object) throw new ApiError(503, 'O arquivo da conta está temporariamente indisponível.')
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('Content-Encoding', 'gzip')
  // R2 already stores gzip bytes. Prevent Workers from encoding them twice.
  return new Response(object.body, { status: 200, headers, encodeBody: 'manual' })
}

async function putWorkspace(request, user, env, origin, ctx) {
  const match = request.headers.get('If-Match')?.replaceAll('"', '')
  if (!match || !/^\d+$/.test(match)) throw new ApiError(428, 'Atualize a página antes de salvar.')
  const revision = Number(match)
  const row = await env.DB.prepare('SELECT object_key,revision FROM workspaces WHERE user_id = ?')
    .bind(user.id).first()
  if (!row) throw new ApiError(404, 'Não foi possível abrir os dados desta conta.')
  if (row.revision !== revision) throw new ApiError(409, 'Os dados mudaram em outra janela. Atualize a página e tente novamente.')

  const statedLength = Number(request.headers.get('Content-Length') || 0)
  if (statedLength > MAX_COMPRESSED_WORKSPACE) throw new ApiError(413, 'O histórico é grande demais para salvar.')
  const compressed = new Uint8Array(await request.arrayBuffer())
  if (compressed.byteLength > MAX_COMPRESSED_WORKSPACE) throw new ApiError(413, 'O histórico é grande demais para salvar.')
  const contentType = request.headers.get('Content-Type') || ''
  let text
  let gzip
  if (contentType.toLowerCase().includes('application/gzip')) {
    text = await decompressWorkspace(compressed)
    gzip = compressed
  } else {
    if (compressed.byteLength > MAX_WORKSPACE_BYTES) throw new ApiError(413, 'O histórico é grande demais para salvar.')
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(compressed) }
    catch { throw new ApiError(400, 'O arquivo de dados não está codificado em UTF-8.') }
    gzip = new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer())
  }
  let sources
  try { sources = validateWorkspace(JSON.parse(text)) }
  catch (error) { if (error instanceof ApiError) throw error; throw new ApiError(400, 'Os dados enviados não puderam ser lidos.') }

  const now = Date.now()
  const objectKey = `workspaces/${user.id}/${crypto.randomUUID()}.json.gz`
  await env.STORAGE.put(objectKey, gzip, {
    httpMetadata: {
      contentType: 'application/json; charset=utf-8',
      contentEncoding: 'gzip',
      cacheControl: 'private, no-store',
    },
  })
  const statements = datasetStatements(env, user.id, sources, revision, now)
  statements[0] = env.DB.prepare(`UPDATE workspaces
    SET object_key = ?, revision = revision + 1, updated_at = ?, dataset_count = ?, run_count = ?, row_count = ?
    WHERE user_id = ? AND revision = ?`)
    .bind(objectKey, now, sources.length, sources.reduce((n, s) => n + s.runs.length, 0),
      sources.reduce((n, s) => n + s.runs.reduce((m, r) => m + r.rows.length, 0), 0), user.id, revision)
  let result
  try { result = await env.DB.batch(statements) }
  catch (error) {
    await env.STORAGE.delete(objectKey)
    throw error
  }
  if (result[0]?.meta?.changes !== 1) {
    await env.STORAGE.delete(objectKey)
    throw new ApiError(409, 'Os dados mudaram em outra janela. Atualize a página e tente novamente.')
  }
  if (row.object_key) ctx.waitUntil(env.STORAGE.delete(row.object_key).catch(() => {}))
  const nextRevision = revision + 1
  return json({ ok: true, revision: nextRevision }, 200, origin, { ETag: `"${nextRevision}"` })
}

async function route(request, env, ctx) {
  const origin = request.headers.get('Origin')
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json({ error: 'Origem não autorizada.' }, 403, null)
  if (request.method === 'OPTIONS') {
    if (!origin || !ALLOWED_ORIGINS.has(origin)) return json({ error: 'Origem não autorizada.' }, 403, null)
    const headers = corsHeaders(origin)
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS')
    headers.set('Access-Control-Allow-Headers', 'Content-Type, If-Match')
    headers.set('Access-Control-Max-Age', '600')
    return new Response(null, { status: 204, headers })
  }
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/$/, '') || '/'

  if (request.method === 'GET' && path === '/health') {
    await env.DB.prepare('SELECT 1 AS ok').first()
    if (!env.STORAGE || typeof env.PASSWORD_PEPPER !== 'string' || env.PASSWORD_PEPPER.length < 32) {
      throw new ApiError(503, 'A configuração de armazenamento e autenticação está incompleta.')
    }
    await env.STORAGE.head('system/health-check')
    return json({ ok: true, service: 'aferia-api', database: 'connected', storage: 'connected', authentication: 'ready' }, 200, origin)
  }
  if (request.method === 'POST' && path === '/auth/register') return register(request, env, origin)
  if (request.method === 'POST' && path === '/auth/challenge') return passwordChallenge(request, env, origin)
  if (request.method === 'POST' && path === '/auth/login') return login(request, env, origin)
  if (request.method === 'POST' && path === '/auth/logout') return logout(request, env, origin)
  if (request.method === 'GET' && path === '/auth/me') {
    const user = await sessionUser(request, env)
    return json({ user: { email: user.email } }, 200, origin)
  }
  if (request.method === 'POST' && path === '/auth/password') return changePassword(request, env, origin)
  if (request.method === 'GET' && path === '/api/workspace') {
    const user = await sessionUser(request, env)
    return getWorkspace(user, env, origin)
  }
  if (request.method === 'PUT' && path === '/api/workspace') {
    const user = await sessionUser(request, env)
    return putWorkspace(request, user, env, origin, ctx)
  }
  throw new ApiError(404, 'Este endereço da API não existe.')
}

export default {
  async fetch(request, env, ctx) {
    try { return await route(request, env, ctx) }
    catch (error) {
      if (error instanceof ApiError) return json({ error: error.message }, error.status, request.headers.get('Origin'))
      console.error('Aferia API error', error?.name || 'Error')
      return json({ error: 'Não foi possível concluir a solicitação agora.' }, 500, request.headers.get('Origin'))
    }
  },
}
