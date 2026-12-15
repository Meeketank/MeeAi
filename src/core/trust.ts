export type Trust = 'hands-off' | 'ask' | 'normal'

export type TrustMap = Record<string, Trust>

/** Programs that hold secrets are hands-off from the start. The person can loosen this, never silently. */
export const DEFAULT_TRUST: TrustMap = {
  keepass: 'hands-off', keepassxc: 'hands-off', '1password': 'hands-off', bitwarden: 'hands-off',
  lastpass: 'hands-off', dashlane: 'hands-off', authy: 'hands-off', 'windows security': 'hands-off',
  lockapp: 'hands-off', consent: 'hands-off', credentialuibroker: 'hands-off',
  cmd: 'ask', powershell: 'ask', pwsh: 'ask', wt: 'ask', regedit: 'ask', taskmgr: 'ask', mmc: 'ask',
}

export function trustFor(process: string, map: TrustMap): Trust {
  const key = process.toLowerCase().replace(/\.exe$/, '')
  return map[key] ?? DEFAULT_TRUST[key] ?? 'normal'
}
