// Połączenie frontu z backendem (PZS-87): adres serwera, token sesji i zapytania REST.
// Gdy backend nie odpowiada, aplikacja przechodzi w tryb demo (dane z przykladowe.js).

const KLUCZ_TOKENU = 'te-token'
const KLUCZ_ADRESU = 'te-api'
export const DOMYSLNY_ADRES = 'http://localhost:3001'

function magazyn() {
  try { return globalThis.localStorage ?? null } catch { return null }
}

/**
 * Czy wolno wysyłać tam token i hasło. Tylko ten komputer, adres tej strony i adres wbudowany przy budowaniu,
 * żeby link z ?api=obcy-adres nie wyniósł danych logowania.
 */
export function zaufanyAdres(adres) {
  let u
  try { u = new URL(adres) } catch { return false }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
  if (['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return true
  const znane = [import.meta.env?.VITE_API, globalThis.location?.origin]
  return znane.some((z) => { try { return new URL(z).origin === u.origin } catch { return false } })
}

/**
 * Adres backendu. Kolejność: ?api=... w adresie strony (zapamiętywany), zapisany wcześniej,
 * zmienna VITE_API przy budowaniu, a na końcu localhost:3001.
 */
export function adresSerwera() {
  const m = magazyn()
  try {
    const zAdresu = new URLSearchParams(globalThis.location?.search ?? '').get('api')
    if (zAdresu && zaufanyAdres(zAdresu)) m?.setItem(KLUCZ_ADRESU, zAdresu)
  } catch { /* brak location albo localStorage – zostaje adres domyślny */ }
  let zapisany = m?.getItem(KLUCZ_ADRESU)
  if (zapisany && !zaufanyAdres(zapisany)) { m.removeItem(KLUCZ_ADRESU); zapisany = null }
  return (zapisany || import.meta.env?.VITE_API || DOMYSLNY_ADRES).replace(/\/+$/, '')
}

/** ?demo w adresie strony wymusza tryb demo, nawet gdy backend działa. */
export function wymuszonyDemo() {
  try { return new URLSearchParams(globalThis.location?.search ?? '').has('demo') } catch { return false }
}

export const token = () => magazyn()?.getItem(KLUCZ_TOKENU) ?? null
export function ustawToken(t) {
  const m = magazyn()
  if (!m) return
  if (t) m.setItem(KLUCZ_TOKENU, t)
  else m.removeItem(KLUCZ_TOKENU)
}

/** Błąd z odpowiedzi serwera; status = kod HTTP (0 = brak połączenia). */
export class BladSerwera extends Error {
  constructor(status, komunikat) { super(komunikat); this.status = status }
}

/** Zapytanie do API. Zwraca sparsowany JSON albo rzuca BladSerwera. */
export async function zapytanie(metoda, sciezka, dane, { limitMs = 8000 } = {}) {
  const naglowki = { Accept: 'application/json' }
  const t = token()
  if (t) naglowki.Authorization = `Bearer ${t}`
  if (dane !== undefined) naglowki['Content-Type'] = 'application/json'
  let odp
  try {
    odp = await fetch(adresSerwera() + sciezka, {
      method: metoda, headers: naglowki, body: dane === undefined ? undefined : JSON.stringify(dane),
      signal: AbortSignal.timeout(limitMs),
    })
  } catch {
    throw new BladSerwera(0, 'Brak połączenia z serwerem.')
  }
  const tekst = await odp.text()
  let json = null
  try { json = tekst ? JSON.parse(tekst) : null } catch { /* odpowiedź nie jest JSON-em */ }
  if (!odp.ok) throw new BladSerwera(odp.status, json?.blad ?? `Błąd serwera (${odp.status}).`)
  return json
}

/** Czy backend odpowiada (krótki limit czasu, żeby tryb demo startował od razu). */
export async function dostepny(limitMs = 1500) {
  if (wymuszonyDemo()) return false
  try {
    const w = await zapytanie('GET', '/api/zdrowie', undefined, { limitMs })
    return !!w?.ok
  } catch { return false }
}

/** Strumień zdarzeń na żywo (Server-Sent Events). EventSource nie wysyła nagłówków, więc token idzie w adresie. */
export function strumienZdarzen() {
  return new EventSource(`${adresSerwera()}/api/zdarzenia?token=${encodeURIComponent(token() ?? '')}`)
}
