// Only expose player-facing fields. The structured report also contains internal
// instructions, project memory and replay data that belong outside the chat.
export function replyText(raw: string): string {
  const text = raw.trim()
  if (!/^(?:\{|\[\s*(?:[{"\]]|$)|```(?:json)?\s*[\[{])/.test(text)) return text
  try {
    const value = JSON.parse(text.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, ''))
    for (const field of ['reply', 'answer', 'note', 'observations', 'introduction', 'research']) {
      const result = value?.[field]
      if (typeof result === 'string' && result.trim()) return result.trim()
    }
    if (Array.isArray(value?.tasks)) return value.tasks.map((t: any) => t?.title).filter(Boolean).join('\n')
  } catch { /* An interrupted structured response may end mid-field. */ }
  return ''
}
