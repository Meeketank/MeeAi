/** Removes secrets from text before it goes to any model, even a local one. */
function luhn(d: string): boolean {
  let sum = 0
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i])
    if (i % 2) { n *= 2; if (n > 9) n -= 9 }
    sum += n
  }
  return sum % 10 === 0
}

export function redact(text: string): string {
  return text
    .replace(/\b\d(?:[ -]?\d){12,18}\b/g, (m) => (luhn(m.replace(/\D/g, '')) ? '[card number]' : m))
    .replace(/\b(?:sk|pk|rk|ghp|gho|xox[bap]|AKIA|AIza)[-_A-Za-z0-9]{12,}\b/g, '[key]')
    .replace(/\b[A-Za-z0-9+/_-]{32,}={0,2}\b/g, (m) => (/[0-9]/.test(m) && /[A-Za-z]/.test(m) ? '[secret]' : m))
    .replace(/\b\d{6}\b(?=.*\b(otp|code|pin)\b)/gi, '[code]')
}
