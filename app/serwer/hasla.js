// Hasła i tokeny sesji (PZS-46). Hasła trzymamy w bazie tylko jako skrót scrypt z losową solą.
import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto'

const DLUGOSC = 32

/** Zwraca "sol:skrót" w hex, gotowe do zapisania w bazie. */
export function zahaszuj(haslo) {
  const sol = randomBytes(16).toString('hex')
  const skrot = scryptSync(String(haslo), sol, DLUGOSC).toString('hex')
  return `${sol}:${skrot}`
}

/** Sprawdza hasło ze skrótem z bazy. Porównanie w stałym czasie. */
export function sprawdz(haslo, zapisane) {
  const [sol, skrot] = String(zapisane ?? '').split(':')
  if (!sol || !skrot) return false
  const policzony = scryptSync(String(haslo), sol, DLUGOSC)
  const wzor = Buffer.from(skrot, 'hex')
  return wzor.length === policzony.length && timingSafeEqual(wzor, policzony)
}

/** Nowy losowy token sesji (dostaje go przeglądarka). */
export const nowyToken = () => randomBytes(32).toString('base64url')

/** W bazie trzymamy tylko skrót tokenu, żeby wyciek bazy nie dawał gotowych sesji. */
export const skrotTokenu = (token) => createHash('sha256').update(String(token)).digest('hex')
