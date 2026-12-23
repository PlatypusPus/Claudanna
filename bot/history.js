// Reads recent messages of one chat from the local WhatsApp MCP server, for "@claude summarize this chat".
const URL = 'http://127.0.0.1:8765/mcp'
const MAX = 100
const MAX_CHARS = 40_000
const ENTRY = /^(?=\[\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\] \[ID: )/m

// Returns how many messages to read, or null if this is an ordinary question.
export function summaryCount({ question, quoted }) {
  const m = /^summ[ae]ri[sz]e(?: (?:this|the))?( chat| group| conversation)?(?: (?:the )?last (\d{1,4})(?: messages)?)?[.!?]*$/i.exec(question.trim())
  // "summarize this" while quoting a message means that message, not the chat.
  if (!m || (quoted && !m[1] && !m[2])) return null
  return Math.min(Math.max(Number(m[2] ?? MAX), 1), MAX)
}

// Returns null unless the triggering message is in the list. Its ID is unique,
// so this proves the messages belong to the chat the reply will go to.
export function parseHistory(text, triggerId, count) {
  const entries = text.replace(/^next_cursor: .*$/m, '').split(ENTRY)
  if (!entries.some(e => e.includes(`] [ID: ${triggerId}] `))) return null
  return entries
    .filter(e => !e.includes(`] [ID: ${triggerId}] `))
    .filter(e => /^\[\d{4}-/.test(e))
    .filter(e => !/(: |\] )\[deleted[ \]]/.test(e)) // the server keeps the text of deleted messages
    .map(e => e
      .replace(/^(\[[^\]]+\]) \[ID: [^\]]+\] (?:\[read_state: \w+\] )?(?:Chat: .*? )?From: /, '$1 ')
      .replace(/ - Message ID: \S+ - Chat JID: [^\]\s]+\]/, ']')
      .replace(/\[reply to ID: \S+/, '[reply to')
      .trim())
    .filter(e => !/^\[[^\]]+\] Me: (@claude |\[Claude\])/i.test(e))
    .slice(0, count) // newest first
    .reverse()
    .join('\n')
    .slice(-MAX_CHARS)
}

async function listMessages(jid) {
  const res = await fetch(URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_messages', arguments: { chat_jid: jid, limit: MAX, include_context: false } } }),
    signal: AbortSignal.timeout(10_000)
  })
  const body = await res.text()
  const json = body.trimStart().startsWith('{') ? body : body.split('\n').findLast(l => l.startsWith('data:'))?.slice(5)
  const { result } = JSON.parse(json)
  if (!result || result.isError) throw new Error('message server refused')
  return result.content[0].text
}

// jids: possible addresses of the chat. The ID check picks the right one.
export async function chatHistory(jids, triggerId, count) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise(r => setTimeout(r, 1500)) // the server may get the message a moment later
    for (const jid of jids) {
      const history = parseHistory(await listMessages(jid), triggerId, count)
      if (history !== null) return history
    }
  }
  throw new Error('chat could not be confirmed')
}
