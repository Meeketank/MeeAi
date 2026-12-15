const NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1 }
const FORMAT: Record<string, string> = { bold: 'ctrl+b', italic: 'ctrl+i', italicize: 'ctrl+i', underline: 'ctrl+u', highlight: 'ctrl+alt+h', capitalize: 'shift+f3' }

const press = (keys: string[]) => keys.map((k) => `press ${k}`).join(', ')

/**
 * While dictating, a few spoken phrases are edits, not text: "bold the last 3 words", "bold that",
 * "new line", "delete that". lastWords is how many words the previous phrase typed ("these words").
 * Returns a command sentence, or null when the phrase should be typed as it is.
 */
export function dictationCommand(said: string, lastWords: number): string | null {
  const s = said.trim().toLowerCase().replace(/[.!?]+$/, '')
  let m: RegExpMatchArray | null
  if (/^(?:new line|next line|line break)$/.test(s)) return press(['shift+enter'])
  if (/^(?:new paragraph|next paragraph|press enter|enter)$/.test(s)) return press(['enter'])
  if ((m = s.match(/^(bold|italic|italicize|underline|highlight|capitalize)\s+(?:the\s+)?(?:last|previous)\s+(\d+|\w+)\s+words?$/)) && (Number(m[2]) || NUM[m[2]]))
    return press([...Array(Math.min(Number(m[2]) || NUM[m[2]], 60)).fill('ctrl+shift+left'), FORMAT[m[1]], 'right'])
  if ((m = s.match(/^(bold|italic|italicize|underline|highlight|capitalize)\s+(?:the\s+)?(?:last|previous)\s+word$/))) return press(['ctrl+shift+left', FORMAT[m[1]], 'right'])
  if ((m = s.match(/^(bold|italic|italicize|underline|highlight|capitalize)\s+(?:that|this|it|these words|those words|what i (?:just )?said)$/)) && lastWords)
    return press([...Array(Math.min(lastWords, 60)).fill('ctrl+shift+left'), FORMAT[m[1]], 'right'])
  if ((m = s.match(/^(bold|italic|italicize|underline|highlight|capitalize)\s+(?:the\s+)?(?:line|this line|whole line|last line)$/))) return press(['home', 'shift+end', FORMAT[m[1]], 'end'])
  if (/^(?:delete|remove|scratch|erase)\s+(?:that|this|it|what i (?:just )?said)$/.test(s) && lastWords) return press(Array(Math.min(lastWords, 60)).fill('ctrl+backspace'))
  if (/^(?:delete|remove)\s+(?:the\s+)?(?:last|previous)\s+word$/.test(s)) return press(['ctrl+backspace'])
  if (/^undo(?: that)?$/.test(s)) return press(['ctrl+z'])
  if (/^(?:select all|save|save it|save the file)$/.test(s)) return press([s.startsWith('select') ? 'ctrl+a' : 'ctrl+s'])
  return null
}
