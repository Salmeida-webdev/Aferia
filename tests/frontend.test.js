import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { it } from 'node:test'

const app = await readFile(new URL('../web/aferia.js', import.meta.url), 'utf8')
const papa = await readFile(new URL('../web/vendor/papaparse.min.js', import.meta.url), 'utf8')

it('conserva o valor ausente quando uma linha CSV tem menos colunas', () => {
  const context = {
    document: { querySelector: () => ({}) },
    crypto: { randomUUID },
  }
  runInNewContext(papa, context)
  runInNewContext(`${app}\nglobalThis.testRun = run`, context)

  const result = context.testRun({ cols: ['id', 'amount'], rules: [], runs: [], key: '' },
    'id;amount\nA-001\n', 'lote-incompleto.csv', 1)
  const mismatch = result.errors.find((item) => item.msg.includes('campos, esperados'))

  assert.ok(mismatch)
  assert.equal(mismatch.v, '')
})
