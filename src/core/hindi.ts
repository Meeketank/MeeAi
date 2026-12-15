/**
 * Hindi, Hinglish and English in one reader. Hindi puts the verb last ("notepad kholo"),
 * so each clause is turned around into the English command form the parser already knows.
 * Works for Roman Hinglish and Devanagari. Nothing here calls a model.
 */

// Common words in Devanagari mapped to the words Windows and apps show in English.
const WORDS: Record<string, string> = {
  'नोटपैड': 'notepad', 'एक्सेल': 'excel', 'वर्ड': 'word', 'क्रोम': 'chrome', 'एज': 'edge', 'कैलकुलेटर': 'calculator',
  'पावरपॉइंट': 'powerpoint', 'पेंट': 'paint', 'सेटिंग्स': 'settings', 'सेटिंग': 'settings', 'फ़ाइल': 'file', 'फाइल': 'file',
  'सेव': 'save', 'डिलीट': 'delete', 'ओके': 'ok', 'कैंसल': 'cancel', 'हाँ': 'yes', 'नहीं': 'no', 'एंटर': 'enter',
  'एक्सपोर्ट': 'export', 'प्रिंट': 'print', 'भेजें': 'send', 'सेंड': 'send', 'ब्राउज़र': 'browser', 'टर्मिनल': 'terminal',
  'स्प्रेडशीट': 'spreadsheet', 'डॉक्यूमेंट': 'document', 'नंबर': 'numbers', 'टैब': 'tab', 'विंडो': 'window',
}

const DIGITS: Record<string, string> = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' }

// "phir", "uske baad", "फिर", "और फिर" all mean "then".
const THEN = /\s*,?\s*(?:(?:aur|or|और)\s+)?(?:phir|fir|uske\s+baad|iske\s+baad|फिर|उसके\s+बाद|इसके\s+बाद)\s+/gi

const S = '(?:\\s+|$)'
const v = (alts: string) => new RegExp(`^(.+?)\\s+(?:${alts})${S}(?:do|dena|dijiye|दो|दीजिए)?\\s*$`, 'i')
const ON = '(?:pe|par|per|पर|पे|ko|को)'

const RULES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^(?:awaaz|awaz|aawaz|volume|आवाज़|आवाज|वॉल्यूम)\s+(?:badhao|tez\s+karo|badha\s+do|बढ़ाओ|बढ़ा\s+दो|तेज़\s+करो)$/i, () => 'volume up'],
  [/^(?:awaaz|awaz|aawaz|volume|आवाज़|आवाज|वॉल्यूम)\s+(?:kam\s+karo|ghatao|kam\s+kar\s+do|कम\s+करो|घटाओ)$/i, () => 'volume down'],
  [/^(?:awaaz|awaz|aawaz|आवाज़|आवाज)\s+(?:band\s+karo|band\s+kar\s+do|बंद\s+करो)$/i, () => 'mute'],
  [/^(?:gaana|gana|music|गाना|म्यूज़िक)\s+(?:roko|chalao|bajao|रोको|चलाओ|बजाओ)$/i, () => 'pause the music'],
  [/^(?:agla|next|अगला)\s+(?:gaana|gana|song|गाना)$/i, () => 'next song'],
  [/^(?:screenshot|स्क्रीनशॉट)\s+(?:lo|le\s+lo|kheecho|लो|ले\s+लो|खींचो)$/i, () => 'take a screenshot'],
  [/^(?:ye|yeh|isko|ise|screen|यह|ये|इसे|स्क्रीन)\s+(?:padho|padh\s+do|padhke\s+sunao|पढ़ो|पढ़\s+दो|पढ़कर\s+सुनाओ)$|^(?:padho|पढ़ो)$/i, () => 'read this'],
  [/^(?:pc|computer|laptop|पीसी|कंप्यूटर)\s+(?:lock\s+karo|lock\s+kar\s+do|लॉक\s+करो)$/i, () => 'lock my pc'],
  [/^(?:numbers?|number\s+wale|नंबर)\s+(?:dikhao|dikha\s+do|दिखाओ|दिखा\s+दो)$/i, () => 'show numbers'],
  [/^(?:numbers?|नंबर)\s+(?:hatao|hata\s+do|band\s+karo|हटाओ|हटा\s+दो)$/i, () => 'hide numbers'],
  [new RegExp(`^(.+?)\\s+${ON}\\s+(?:double|डबल)\\s+(?:click|क्लिक)\\s+(?:karo|kar\\s+do|kijiye|करो|कर\\s+दो|कीजिए)$`, 'i'), (m) => `double click ${m[1]}`],
  [new RegExp(`^(.+?)\\s+${ON}\\s+(?:right|राइट)\\s+(?:click|क्लिक)\\s+(?:karo|kar\\s+do|kijiye|करो|कर\\s+दो|कीजिए)$`, 'i'), (m) => `right click ${m[1]}`],
  [new RegExp(`^(.+?)\\s+${ON}\\s+(?:click|क्लिक|tap)\\s+(?:karo|kar\\s+do|kijiye|करो|कर\\s+दो|कीजिए)$`, 'i'), (m) => /^\d+$/.test(m[1].trim()) ? `click ${m[1]}` : `click ${m[1]}`],
  [/^(\d{1,3})\s+(?:dabao|daba\s+do|दबाओ|दबा\s+दो)$/i, (m) => `click ${m[1]}`],
  [/^(?:neeche|niche|नीचे)\s+(?:scroll|स्क्रॉल)(?:\s+(?:karo|kar\s+do|करो|कर\s+दो))?$/i, () => 'scroll down'],
  [/^(?:upar|oopar|ऊपर)\s+(?:scroll|स्क्रॉल)(?:\s+(?:karo|kar\s+do|करो|कर\s+दो))?$/i, () => 'scroll up'],
  [/^(\d+(?:\.\d+)?)\s*(?:second|seconds|sec|सेकंड)\s+(?:ruko|rukna|wait\s+karo|रुको|रुकिए)$/i, (m) => `wait ${m[1]} seconds`],
  [/^(?:sab|sabhi|sab\s+kuch|सब|सब\s+कुछ)\s+(?:select|चुनो|सेलेक्ट)\s*(?:karo|करो)?$/i, () => 'select all'],
  [/^(?:copy|कॉपी)\s+(?:karo|kar\s+lo|करो|कर\s+लो)$/i, () => 'copy'],
  [/^(?:paste|पेस्ट)\s+(?:karo|kar\s+do|करो|कर\s+दो)$/i, () => 'paste'],
  [/^(?:undo|अनडू|wapas\s+karo|वापस\s+करो)$/i, () => 'undo'],
  [v('save\\s+karo|save\\s+kar|सेव\\s+करो|सेव\\s+कर'), (m) => `${m[1]} save`],
  [/^(?:save|सेव)\s+(?:karo|kar\s+do|करो|कर\s+दो)$/i, () => 'save'],
  [v('(?:wapas\\s+)?(?:jao|chalo|जाओ|चलो)|पर\\s+जाओ|par\\s+jao|pe\\s+jao'), (m) => /^[a-z]{1,3}\d{1,7}(?:\s+(?:pe|par|पर|पे))?$/i.test(m[1].trim()) ? `go to ${m[1].trim().split(/\s+/)[0]}` : `switch to ${m[1].replace(new RegExp(`\\s+${ON}$`, 'i'), '').replace(/\s+(?:wapas|वापस)$/i, '')}`],
  [v('band\\s+karo|band\\s+kar|बंद\\s+करो|बंद\\s+कर'), (m) => `close ${m[1]}`],
  [v('bada\\s+karo|बड़ा\\s+करो'), () => 'maximize window'],
  [v('chhota\\s+karo|छोटा\\s+करो'), () => 'minimize window'],
  [v('kholo|khol|open\\s+karo|open\\s+kar|chalu\\s+karo|start\\s+karo|chalao|खोलो|खोल|चालू\\s+करो|चलाओ|ओपन\\s+करो'), (m) => `open ${m[1]}`],
  [v('likho|likh|type\\s+karo|type\\s+kar|लिखो|लिख|टाइप\\s+करो|टाइप\\s+कर'), (m) => `type ${m[1].replace(/^["“'](.*)["”']$/, '"$1"')}`],
  [v('search\\s+karo|search\\s+kar|khojo|dhoondo|dhundo|सर्च\\s+करो|खोजो|ढूंढो'), (m) => `search for ${m[1]}`],
  [v('dabao|press\\s+karo|दबाओ|प्रेस\\s+करो'), (m) => `press ${m[1]}`],
  [/^(.+?)\s+(?:kahan\s+hai|kaha\s+hai|dikhao|dikha\s+do|कहाँ\s+है|कहां\s+है|दिखाओ|दिखा\s+दो)$/i, (m) => `where is ${m[1]}`],
]

export const HINDI_STOP = /^(?:ruko|roko|ruk\s+jao|bas|band\s+karo|thahro|rukiye|रुको|रोको|रुक\s+जाओ|बस|बंद\s+करो|ठहरो|रुकिए)(?:\s|[,.!]|$)/i

export function hasDevanagari(s: string): boolean {
  return /[ऀ-ॿ]/.test(s)
}

/** Replaces known Devanagari words with their English equivalents and digits with 0-9. */
export function normaliseWords(s: string): string {
  let out = s.replace(/[०-९]/g, (d) => DIGITS[d])
  for (const [hi, en] of Object.entries(WORDS)) out = out.split(hi).join(en)
  return out.replace(/।/g, '.')
}

/** Rewrites one Hindi or Hinglish clause into the English command form. English passes through unchanged. */
export function hindiClause(c: string): string {
  const s = c.trim().replace(/[.!।]+$/, '')
  for (const [re, f] of RULES) {
    const m = s.match(re)
    if (m) return f(m).replace(/\s+/g, ' ').trim()
  }
  return s
}

/** Whole sentence: split on "phir" and friends, then rewrite each clause. */
export function fromHindi(text: string): string {
  const looksHindi = hasDevanagari(text) || /\b(kholo|khol|likho|likh|karo|kar do|dabao|phir|fir|ruko|jao|dikhao|band|pe|par|mat|uske baad|badhao|padho|lo|bajao|chalao|roko)\b/i.test(text)
  if (!looksHindi) return text
  const quoted: string[] = []
  const masked = text.replace(/["“]([^"”]*)["”]/g, (_, q) => { quoted.push(q); return `"\u0000${quoted.length - 1}\u0000"` })
  const norm = normaliseWords(masked)
  return norm.split(THEN).map(hindiClause).join(' then ').replace(/\u0000(\d+)\u0000/g, (_, i) => quoted[Number(i)])
}
