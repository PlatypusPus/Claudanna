// Uses Baileys' own decoder, so an upgrade that changes who counts as "me" fails here.
import test from 'node:test'
import assert from 'node:assert/strict'
import { decodeMessageNode } from 'baileys'
import { checkTrigger } from './trigger.js'

const ME = '911111111111:7@s.whatsapp.net', MY_LID = '222222222222:7@lid'
const now = 1_800_000_000
const accepted = attrs => {
  const { fullMessage } = decodeMessageNode({ tag: 'message', attrs: { id: 'X1', t: String(now), type: 'text', ...attrs }, content: [] }, ME, MY_LID)
  fullMessage.message = { conversation: '@claude hi' }
  return checkTrigger(fullMessage, { startedAt: now - 10, now, handled: new Set() }) !== null
}

test('my own phone is accepted', () => {
  assert.ok(accepted({ from: '123-456@g.us', participant: '222222222222@lid', addressing_mode: 'lid', participant_pn: '911111111111@s.whatsapp.net' }))
  assert.ok(accepted({ from: '123-456@g.us', participant: '911111111111@s.whatsapp.net' }))
  assert.ok(accepted({ from: '911111111111@s.whatsapp.net', recipient: '933333333333@s.whatsapp.net' }))
})
test('other people are refused, even using my name', () => {
  for (const notify of ['Friend', 'Me', '911111111111']) {
    assert.ok(!accepted({ from: '123-456@g.us', participant: '933333333333@s.whatsapp.net', notify }))
    assert.ok(!accepted({ from: '123-456@g.us', participant: '444444444444@lid', addressing_mode: 'lid', notify }))
    assert.ok(!accepted({ from: '933333333333@s.whatsapp.net', notify }))
    assert.ok(!accepted({ from: '444444444444@lid', notify }))
  }
})
test('someone else claiming my number in the alternate-address field is refused', () => {
  assert.ok(!accepted({ from: '123-456@g.us', participant: '444444444444@lid', addressing_mode: 'lid', participant_pn: '911111111111@s.whatsapp.net' }))
  assert.ok(!accepted({ from: '444444444444@lid', sender_pn: '911111111111@s.whatsapp.net' }))
})
