import { parse } from './parser'

const SEP = /\s*(?:,?\s+and then\s+|,?\s+then\s+|,?\s+and\s+(?=(?:open|click|type|write|press|scroll|search|switch|go to|copy|paste|close|save|select|bold|snap|maximi[sz]e|minimi[sz]e|draft|send|start|play|turn|google|look up|tell me|find out|find)\b)|;\s*|\.\s+|,\s+(?=(?:open|click|type|press|scroll|wait|search|switch|go)\b))/i

/** A sentence that stops on one of these is not finished: "draft a mail to", "open chrome and". */
const DANGLING = /\b(?:to|and|in|on|with|the|a|an|then|for|of|saying|called|named|into|about|from|at|my|this|that)$/i

/** A clause that can be acted on by itself, now. */
function ready(c: string): boolean {
  const p = parse(c)
  if (!p.actions.length || p.unknown.length) return false
  // A mail inbox or a bare browser waits for the rest: "open gmail in chrome and draft a mail ..." is one compose window.
  return !p.actions.some((a) => a.kind === 'open' && /^(?:https:\/\/(?:mail\.google\.com|outlook\.office\.com\/mail)\/?|(?:google )?chrome|(?:microsoft )?edge|firefox|brave|opera)$/i.test(a.app))
}

/**
 * Acts on a sentence while it is still being spoken. A clause is committed once a later clause has
 * started after it and it reads the same in two snapshots in a row, so speech-recognition revisions
 * of the last words never trigger an action. The final transcript commits whatever is left.
 */
export class ClauseCommitter {
  private done = 0
  private last: string[] = []

  push(partial: string): string[] {
    const parts = partial.split(SEP).map((p) => p.trim()).filter(Boolean)
    const complete = parts.slice(0, -1) // the last clause may still be growing
    const out: string[] = []
    for (let i = this.done; i < complete.length; i++) {
      const c = complete[i]
      if (this.last[i] !== c) break
      if (!ready(c)) break
      out.push(c)
      this.done = i + 1
    }
    this.last = parts
    return out
  }

  /**
   * The person paused: the clause still being spoken is acted on too, if it is a whole command on its own
   * ("open notepad" while they think about what to type). Call it when the words have not changed for a moment.
   */
  settle(): string[] {
    const out: string[] = []
    for (let i = this.done; i < this.last.length; i++) {
      const c = this.last[i]
      if (!ready(c) || DANGLING.test(c)) break
      out.push(c)
      this.done = i + 1
    }
    return out
  }

  /** Remainder of the final transcript, after the clauses already acted on. */
  final(text: string): string {
    const parts = text.split(SEP).map((p) => p.trim()).filter(Boolean)
    const rest = parts.slice(this.done).join(', then ')
    this.done = 0
    this.last = []
    return rest
  }

  get committed() { return this.done }
}
