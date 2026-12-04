import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Pure helpers, loaded against a throwaway data folder.
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sb-unit-'))
const { samePhone } = await import('../server/core.js')
const { parseWhen } = await import('../server/manager.js')
const { toWhatsApp, toWhatsAppInline } = await import('../server/manager-voice.js')
const { setSetting } = await import('../server/db.js')

test('a phone number matches however it was typed', () => {
  assert.ok(samePhone('60123456789', '60123456789'))
  assert.ok(samePhone('0123456789', '60123456789'), 'local format with a trunk 0')
  assert.ok(samePhone('+60 12-345 6789', '60123456789'))
  assert.ok(!samePhone('60123456789', '60129999999'), 'a different phone')
  assert.ok(!samePhone('60123456789', ''), 'no phone reported: never a match')
  assert.ok(!samePhone('', '60123456789'))
})

test('times the model writes are read in the owner\'s timezone', () => {
  setSetting('workspace', { timezoneOffsetMinutes: 480 })
  const want = Date.parse('2026-12-04T13:00:00Z') // 21:00 at UTC+8
  for (const v of ['2026-12-04T21:00', '2026-12-04T21:00+08:00', '2026-12-04T21:00+0800', '2026-12-04T21:00+08', '2026-12-04T21:00:00 +08:00', '2026-12-04T13:00Z'])
    assert.equal(parseWhen(v), want, v)
  assert.equal(parseWhen('2026-12-04'), Date.parse('2026-12-04T01:00:00Z'), 'a bare date means 9am local')
  assert.ok(Number.isNaN(parseWhen('soon')))
})

test('WhatsApp formatting leaves links and code names alone', () => {
  assert.equal(toWhatsAppInline('**Hi** see https://x.com/a__b__c and my_var__name'), '*Hi* see https://x.com/a__b__c and my_var__name')
  assert.deepEqual(toWhatsApp('a\n---\nb\n---\nc\n---\nd'), ['a', 'b', 'c\n\nd'])
})
