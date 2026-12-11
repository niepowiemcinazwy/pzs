// Strona „Moje zadania” (PZS-5): zadania zalogowanej osoby ze zmianą statusu.
import './strona.css'
import './moje-zadania.css'
import '@fontsource/pixelify-sans/400.css'
import '@fontsource/pixelify-sans/700.css'
import '@fontsource/pixelify-sans/latin-ext-400.css'
import '@fontsource/pixelify-sans/latin-ext-700.css'
import '@fontsource/tiny5/400.css'
import '@fontsource/tiny5/latin-ext-400.css'
import { PRACOWNICY } from './dane/przykladowe.js'
import { mojeZadania, zmienStatus, podsumowanie, zalogowanaOsoba, STATUSY, NAZWY_STATUSOW, KLUCZ_SESJI, STRONA_LOGOWANIA } from './dane/mojeZadania.js'
import { dostepny, token, ustawToken, zapytanie } from './dane/serwer.js'

const KLUCZ_ZMIAN = 'te-zmiany-statusow'
const kto = document.getElementById('kto')
const lista = document.getElementById('zadania')
const suma = document.getElementById('podsumowanie')

function czytajZmiany() {
  try { return JSON.parse(localStorage.getItem(KLUCZ_ZMIAN)) ?? {} } catch { return {} }
}
function zapiszZmiany(z) {
  // w trybie prywatnym zapis może się nie udać: zmiana zostaje wtedy tylko do odświeżenia strony
  try { localStorage.setItem(KLUCZ_ZMIAN, JSON.stringify(z)) } catch { /* brak dostępu do localStorage */ }
}

// Tryb serwera (PZS-87): zadania i zmiany statusu idą do bazy. Tryb demo: dane przykładowe + zmiany w localStorage.
const naSerwerze = (await dostepny()) && !!token()
let osoba = zalogowanaOsoba(sessionStorage)
let pracownik = null
let zadaniaZSerwera = null
let zmiany = naSerwerze ? {} : czytajZmiany()

if (naSerwerze) {
  try {
    const ja = await zapytanie('GET', '/api/ja')
    osoba = ja.id
    pracownik = ja
    zadaniaZSerwera = await zapytanie('GET', `/api/zadania?osoba=${encodeURIComponent(osoba)}`)
  } catch (e) {
    if (e.status === 401) ustawToken(null)
    osoba = null
  }
} else {
  pracownik = PRACOWNICY.find((p) => p.id === osoba)
}

async function zmienStatusZadania(klucz, status) {
  if (!naSerwerze) {
    zmiany = zmienStatus(zmiany, klucz, status)
    zapiszZmiany(zmiany)
    return
  }
  const z = await zapytanie('PATCH', `/api/zadania/${encodeURIComponent(klucz)}`, { status })
  zadaniaZSerwera = zadaniaZSerwera.map((x) => (x.klucz === klucz ? z : x))
}

function element(tag, klasa, tekst) {
  const el = document.createElement(tag)
  if (klasa) el.className = klasa
  if (tekst !== undefined) el.textContent = tekst
  return el
}

function wiersz(z) {
  const li = element('li', 'zadanie' + (z.status === 'zrobione' ? ' zrobione' : ''))
  const opis = element('div')
  opis.append(element('b', '', z.klucz), ' ', element('span', '', z.tytul), element('small', '', `termin ${z.termin} · priorytet ${z.priorytet}`))
  const wybor = element('select')
  wybor.setAttribute('aria-label', `Status ${z.klucz}`)
  for (const s of STATUSY) wybor.add(new Option(NAZWY_STATUSOW[s], s, false, s === z.status))
  wybor.addEventListener('change', async () => {
    try { await zmienStatusZadania(z.klucz, wybor.value) } catch (e) { suma.textContent = 'Nie zapisano: ' + e.message; wybor.value = z.status; return }
    pokaz()
  })
  li.append(opis, wybor)
  return li
}

function pokaz() {
  const zadania = mojeZadania(osoba, zadaniaZSerwera ?? undefined, zmiany)
  const liczby = podsumowanie(zadania)
  suma.textContent = STATUSY.map((s) => `${NAZWY_STATUSOW[s]}: ${liczby[s]}`).join(' · ')
  lista.replaceChildren(...(zadania.length ? zadania.map(wiersz) : [element('li', 'zadanie', 'Nie masz przypisanych zadań.')]))
}

if (!pracownik) {
  const link = element('a', '', 'Zaloguj się')
  link.href = STRONA_LOGOWANIA
  kto.replaceChildren('Nie jesteś zalogowany. ', link, ', żeby zobaczyć swoje zadania.')
  document.getElementById('wyloguj').hidden = true
} else {
  kto.textContent = `${pracownik.imie} ${pracownik.nazwisko} · ${pracownik.rola}`
  document.getElementById('wyloguj').addEventListener('click', async (e) => {
    e.preventDefault()
    if (naSerwerze) await zapytanie('POST', '/api/wyloguj').catch(() => {})
    ustawToken(null)
    sessionStorage.removeItem(KLUCZ_SESJI)
    location.href = STRONA_LOGOWANIA
  })
  pokaz()
}
