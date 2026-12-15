import { distance } from './locate'
import { APP_ALIASES } from './parser'

/**
 * Fixes misspelt command words ("opetion" -> "option", "notpad" -> "notepad") before the sentence is
 * read. Only words MeeAi knows can be the result, and text the person wants typed (after "type",
 * "write", "saying", quotes...) is never touched.
 */
const WORDS = `open close start launch run switch go show hide find search type write draft compose send message chat call play pause
stop resume next previous mute unmute volume brightness screenshot screen record lock settings setting option options microphone mic camera
bluetooth wifi network internet display sound audio battery power keyboard mouse language notifications privacy update updates theme themes
dark mode night light wallpaper background storage printers apps time date folder folders file files downloads documents desktop pictures
photos music videos recent recycle bin new blank document workbook presentation slide sheet letter paragraph email mail inbox gmail outlook
minimize maximize minimise maximise centre colour restore snap split left right side tab tabs window windows full copy paste cut undo redo select all save print bold italic
underline center align justify font size table chart filter sort insert delete rename create remind alarm timer weather youtube spotify
whatsapp teams telegram chrome edge firefox notepad word excel powerpoint calculator paint explorer terminal store clock photos maps
scroll up down top bottom page zoom read translate bookmark history restart shutdown sleep sign out help
click press double then with from into onto this that here there please enter escape button field menu number numbers drag move wait
seconds only instead actually change rather cancel back forward home edit view again everything also just want need make give take turn`.split(/\s+/)

const STOP = /^(?:type|write|saying|say|that|called|named|about|subject|body|text|with|to|for)$/i

export function spellFix(text: string, extra: string[] = []): { text: string; fixes: [string, string][] } {
  const known = new Set([...WORDS, ...Object.keys(APP_ALIASES).flatMap((k) => k.split(' ')), ...extra.flatMap((e) => e.toLowerCase().split(/[^a-z0-9]+/))].filter((w) => w.length > 1))
  const fixes: [string, string][] = []
  let free = false
  const out = text.split(/(\s+)/).map((tok) => {
    if (free || /["“'”]/.test(tok)) { if (/["“]/.test(tok)) free = true; return tok }
    const w = tok.toLowerCase().replace(/[^a-z]/g, '')
    if (STOP.test(w)) { if (w !== 'to' && w !== 'for' && w !== 'with') free = true; return tok }
    if (w.length < 4 || known.has(w) || /\d/.test(tok)) return tok
    const limit = w.length >= 8 ? 2 : 1
    const near = [...known].filter((k) => Math.abs(k.length - w.length) <= limit && k[0] === w[0]).map((k) => ({ k, d: distance(w, k) })).filter((x) => x.d <= limit).sort((a, b) => a.d - b.d)
    if (!near.length || (near[1] && near[1].d === near[0].d)) return tok
    fixes.push([tok, near[0].k])
    return near[0].k
  })
  return { text: out.join(''), fixes }
}
