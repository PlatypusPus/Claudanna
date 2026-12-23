import test from 'node:test'
import assert from 'node:assert/strict'
import { checkTrigger } from './trigger.js'

const now = 1_800_000_000
const state = () => ({ startedAt: now - 1000, now, handled: new Set(['DUP', 'BOTSENT']) })
const msg = (text, { key, ctx, ...rest } = {}) => ({
  key: { id: 'A1', remoteJid: '123@g.us', fromMe: true, ...key },
  messageTimestamp: now - 5,
  message: ctx ? { extendedTextMessage: { text, contextInfo: ctx } } : { conversation: text },
  ...rest
})
const run = (...a) => checkTrigger(msg(...a), state())
const Q = '@claude explain recursion'

test('owner message triggers, in the same chat', () => {
  const t = run(Q)
  assert.equal(t.question, 'explain recursion')
  assert.equal(t.jid, '123@g.us')
  assert.equal(run('  @CLAUDE hi ').question, 'hi')
})
test("someone else's identical message", () => {
  assert.equal(run(Q, { key: { fromMe: false } }), null)
  assert.equal(run(Q, { key: { fromMe: undefined } }), null)
  assert.equal(run(Q, { key: { fromMe: 'true' } }), null)
})
test("someone else quoting the owner's trigger", () =>
  assert.equal(run('lol', { key: { fromMe: false }, ctx: { quotedMessage: { conversation: Q } } }), null))
test('owner quoting a trigger without typing one', () =>
  assert.equal(run('lol', { ctx: { quotedMessage: { conversation: Q } } }), null))
test('bot replies', () => {
  assert.equal(run('[Claude] @claude hi'), null)
  assert.equal(run(Q, { key: { id: 'BOTSENT' } }), null)
})
test('forwarded', () => {
  assert.equal(run(Q, { ctx: { isForwarded: true } }), null)
  assert.equal(run(Q, { ctx: { forwardingScore: 1 } }), null)
})
test('edits', () => {
  assert.equal(run('', { message: { editedMessage: { message: { conversation: Q } } } }), null)
  assert.equal(run('', { message: { protocolMessage: { editedMessage: { conversation: Q } } } }), null)
})
test('old, pre-start or undated messages', () => {
  assert.equal(run(Q, { messageTimestamp: now - 61 }), null)
  assert.equal(run(Q, { messageTimestamp: undefined }), null)
  assert.equal(checkTrigger(msg(Q), { ...state(), startedAt: now }), null)
})
test('duplicate ID', () => assert.equal(run(Q, { key: { id: 'DUP' } }), null))
test('near misses', () => {
  for (const t of ['@claudette hi', '@claude', '@claude ', '@claude, hi', 'hey @claude hi']) assert.equal(run(t), null, t)
})
test('status and channels', () => {
  assert.equal(run(Q, { key: { remoteJid: 'status@broadcast' } }), null)
  assert.equal(run(Q, { key: { remoteJid: '1@newsletter' } }), null)
})
test('quoted text and disappearing chats', () => {
  const t = run('@claude explain', { ctx: { quotedMessage: { imageMessage: { caption: 'E=mc2' } }, expiration: 86400 } })
  assert.equal(t.quoted, 'E=mc2')
  assert.equal(t.expiration, 86400)
  assert.ok(run('', { message: { ephemeralMessage: { message: { conversation: Q } } } }))
})
test('on and off', () => {
  assert.equal(run('@claude OFF').command, 'off')
  assert.equal(run('@claude on').command, 'on')
  assert.equal(run('@claude off topic question').command, null)
})
