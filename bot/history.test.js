import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHistory, summaryCount } from './history.js'

const q = (question, quoted = '') => summaryCount({ question, quoted })
const line = (id, body, who = 'Friend') => `[2026-01-01 10:00:00] [ID: ${id}] [read_state: unknown] Chat: Some chat From: ${who}: ${body}\n`

test('summary requests', () => {
  for (const s of ['summarize', 'Summarize this chat', 'summerize this chat', 'summarise the group.', 'summarize this']) assert.equal(q(s), 100, s)
  assert.equal(q('summarize last 50'), 50)
  assert.equal(q('summarize this chat last 20 messages'), 20)
  assert.equal(q('summarize the last 9999'), 100)
})
test('not chat summaries', () => {
  for (const s of ['summarize xyz', 'summarize my chat with Bob', 'summarize the French Revolution', 'explain this chat']) assert.equal(q(s), null, s)
  assert.equal(q('summarize this', 'a quoted message'), null)
  assert.equal(q('summarize this chat', 'a quoted message'), 100)
})
test('refuses when the triggering message is not in the list', () => {
  assert.equal(parseHistory(line('A', 'private note'), 'TRIG', 100), null)
  assert.equal(parseHistory('No messages to display.', 'TRIG', 100), null)
})
test('cleans, orders and limits messages', () => {
  const text = line('TRIG', '@claude summarize', 'Me') + line('C', 'third\nsecond line') + line('B', '[Claude] old reply', 'Me') +
    line('A', '[image - Message ID: A - Chat JID: 1@g.us] first [reply to ID: Z "hey"]') + 'next_cursor: abc\n'
  assert.equal(parseHistory(text, 'TRIG', 100), '[2026-01-01 10:00:00] Friend: [image] first [reply to "hey"]\n[2026-01-01 10:00:00] Friend: third\nsecond line')
  assert.equal(parseHistory(text, 'TRIG', 1), '[2026-01-01 10:00:00] Friend: third\nsecond line')
})
test('deleted messages are left out', () => {
  const text = line('TRIG', 'x', 'Me') + line('A', '[deleted] secret') + line('B', '[deleted 2026-01-01 10:01:00 UTC] secret') +
    line('C', '[image - Message ID: C - Chat JID: 1@g.us] [deleted] secret')
  assert.equal(parseHistory(text, 'TRIG', 100), '')
})
