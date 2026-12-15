// Warstwa danych aplikacji. Cały interfejs korzysta TYLKO z tych funkcji.
// Dwa tryby:
//  - serwer: osoby, zadania, wiadomości, powiadomienia, prośby o pulpit i spotkania są w bazie backendu (app/serwer),
//    a zmiany od innych osób przychodzą na żywo (Server-Sent Events);
//  - demo:   backend nie odpowiada, wszystko dzieje się lokalnie na danych z przykladowe.js (jak przed backendem).
// Ruch postaci po biurze (kto idzie na kawę, kto siedzi) zawsze liczy się lokalnie – to tylko animacja.
import { DZIALY, PRACOWNICY, ZADANIA, CZAT, SERWERY, POMIESZCZENIA, ZALOGOWANY_ID, FIRMA } from './przykladowe.js'
import * as serwer from './serwer.js'

const sluchacze = new Map()
export function na(zdarzenie, fn) {
  if (!sluchacze.has(zdarzenie)) sluchacze.set(zdarzenie, new Set())
  sluchacze.get(zdarzenie).add(fn)
  return () => sluchacze.get(zdarzenie).delete(fn)
}
function emituj(zdarzenie, dane) {
  sluchacze.get(zdarzenie)?.forEach((fn) => { try { fn(dane) } catch (e) { console.error(e) } })
  sluchacze.get('*')?.forEach((fn) => { try { fn({ zdarzenie, dane }) } catch (e) { console.error(e) } })
}

const opoznienie = (ms = 120) => new Promise((r) => setTimeout(r, ms))
const godzina = (d = new Date()) => d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
/** Godzina dla dzisiejszych wiadomości, data dla starszych. */
function kiedy(ts) {
  const d = new Date(ts)
  return d.toDateString() === new Date().toDateString() ? godzina(d) : d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' })
}

// ---- stan (w trybie serwera: kopia danych z bazy, aktualizowana zdarzeniami)
let tryb = 'demo'
let ja = ZALOGOWANY_ID
let strumien = null

function osobaLokalna(p, zSerwera = {}) {
  const wzor = PRACOWNICY.find((x) => x.id === p.id) ?? {}
  return {
    wyglad: {}, stanowisko: null, zespolProjektu: false,
    ...wzor,
    ...p,
    email: p.email ?? emailZ(p),
    telefon: '+48 5' + String(10000000 + Math.floor(hashTekstu(p.id) % 89999999)).slice(0, 8).replace(/(\d{2})(\d{3})(\d{3})/, '$1 $2 $3'),
    tryb: 'biuro',          // biuro | zdalnie | nieobecny
    status: 'dostepny',     // dostepny | zajety | spotkanie | zaraz_wracam | offline
    wAplikacji: true,
    ostatnioWidziany: Date.now(),
    aktywnosc: 'Przy biurku',
    pokoj: null,
    nastroj: 70 + (hashTekstu(p.id) % 25),
    ...zSerwera,
  }
}

const stan = {
  pracownicy: PRACOWNICY.map((p) => osobaLokalna(p)),
  zadania: ZADANIA.map((z) => ({ ...z, opis: z.opis ?? '', zlecil: 'dawid', utworzono: Date.now() - (hashTekstu(z.klucz) % 9) * 86400000 })),
  czat: structuredClone(CZAT),
  nieprzeczytane: { mateusz: 1, kamil: 1 },
  przeczytaneDo: {},
  powiadomienia: [],
  prosbyPulpit: {},
  prosbyDoMnie: [],
  spotkanieNaSerwerze: null,
  licznikZadan: 60,
}

function emailZ(p) {
  return `${bezPolskich(p.imie).toLowerCase()}.${bezPolskich(p.nazwisko).toLowerCase()}@atlas-software.pl`
}
function bezPolskich(t) {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
}
function hashTekstu(t) {
  let h = 2166136261
  for (const c of t) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) }
  return h >>> 0
}

// ================================================================== połączenie z backendem

/**
 * Łączy z backendem i wczytuje dane. Wywołać przed zbudowaniem biura.
 * Zwraca { tryb: 'serwer' | 'demo', zaloguj?: true } – zaloguj = backend działa, ale nie ma ważnej sesji.
 */
export async function polacz() {
  if (!(await serwer.dostepny())) { tryb = 'demo'; return { tryb } }
  if (!serwer.token()) return { tryb: 'serwer', zaloguj: true }
  let mojeDane
  try {
    mojeDane = await serwer.zapytanie('GET', '/api/ja')
  } catch (e) {
    if (e.status === 401) { serwer.ustawToken(null); return { tryb: 'serwer', zaloguj: true } }
    console.warn('Backend nie odpowiada, tryb demo:', e.message)
    tryb = 'demo'
    return { tryb }
  }
  const [osoby, zadania, wiad, pow, pulpit, spotkania] = await Promise.all([
    serwer.zapytanie('GET', '/api/pracownicy'),
    serwer.zapytanie('GET', '/api/zadania'),
    serwer.zapytanie('GET', '/api/wiadomosci'),
    serwer.zapytanie('GET', '/api/powiadomienia'),
    serwer.zapytanie('GET', '/api/pulpit'),
    serwer.zapytanie('GET', '/api/spotkania'),
  ])
  tryb = 'serwer'
  ja = mojeDane.id
  stan.pracownicy = osoby.map((p) => osobaLokalna(p, polaOsobyZSerwera(p)))
  stan.zadania = zadania
  stan.czat = {}
  stan.nieprzeczytane = { ...wiad.nieprzeczytane }
  for (const w of wiad.wiadomosci) dodajWiadomoscZSerwera(w)
  stan.powiadomienia = pow.map(powiadomienieZSerwera)
  stan.prosbyPulpit = {}
  stan.prosbyDoMnie = []
  for (const p of pulpit) przyjmijProsbe(p, { cicho: true })
  stan.spotkanieNaSerwerze = spotkania.trwajace
  otworzStrumien()
  return { tryb }
}

export const trybSerwera = () => tryb === 'serwer'
export const mojeId = () => ja

/** Wylogowanie: usuwa sesję na serwerze i w przeglądarce. */
export async function wyloguj() {
  try { if (tryb === 'serwer') await serwer.zapytanie('POST', '/api/wyloguj') } catch { /* i tak czyścimy lokalnie */ }
  strumien?.close()
  serwer.ustawToken(null)
  try { sessionStorage.removeItem('te-sesja') } catch { /* brak sessionStorage */ }
}

function polaOsobyZSerwera(p) {
  return { status: p.status, wybranyStatus: p.wybranyStatus, wAplikacji: p.wAplikacji, ostatnioWidziany: p.ostatnioWidziany ?? Date.now(), rola: p.rola, dzial: p.dzial, email: p.email }
}

function otworzStrumien() {
  strumien?.close()
  strumien = serwer.strumienZdarzen()
  const sluchaj = (nazwa, fn) => strumien.addEventListener(nazwa, (e) => { try { fn(JSON.parse(e.data)) } catch (b) { console.error(b) } })
  sluchaj('obecnosc', (p) => {
    let o = pracownik(p.id)
    if (!o) { o = osobaLokalna(p, polaOsobyZSerwera(p)); stan.pracownicy.push(o) } else Object.assign(o, polaOsobyZSerwera(p))
    emituj('obecnosc', o)
    emituj('obecnosc-serwer', o)
  })
  sluchaj('zadanie', ({ typ, zadanie, przez }) => przyjmijZadanie(zadanie, typ, przez))
  sluchaj('wiadomosc', (w) => {
    const nowa = dodajWiadomoscZSerwera(w)
    if (!nowa) return
    const rozmowca = w.od === ja ? w.do : w.od
    if (w.do === ja) stan.nieprzeczytane[w.od] = (stan.nieprzeczytane[w.od] ?? 0) + 1
    emituj('pisze', { id: rozmowca, pisze: false })
    emituj('wiadomosc', { id: rozmowca, wiadomosc: nowa })
  })
  sluchaj('przeczytane', ({ przez, z }) => {
    if (przez === ja) return
    if (z === ja) { stan.przeczytaneDo[przez] = Date.now(); emituj('wiadomosc', { id: przez }) }
  })
  sluchaj('pisze', ({ od, pisze }) => emituj('pisze', { id: od, pisze }))
  sluchaj('powiadomienie', (p) => {
    const lok = powiadomienieZSerwera(p)
    stan.powiadomienia.unshift(lok)
    if (stan.powiadomienia.length > 60) stan.powiadomienia.pop()
    emituj('powiadomienie', lok)
  })
  sluchaj('pulpit', (p) => przyjmijProsbe(p))
  sluchaj('spotkanie', ({ typ, spotkanie, przez }) => {
    stan.spotkanieNaSerwerze = typ === 'start' ? spotkanie : null
    emituj('spotkanie', { typ, spotkanie, przez, odeMnie: przez === ja })
  })
  sluchaj('komentarz', (k) => emituj('komentarz', k))
  strumien.onerror = () => emituj('polaczenie', { ok: false })
  strumien.addEventListener('witaj', () => emituj('polaczenie', { ok: true }))
}

function dodajWiadomoscZSerwera(w) {
  const rozmowca = w.od === ja ? w.do : w.od
  const lista = (stan.czat[rozmowca] ??= [])
  if (lista.some((x) => x.id === w.id)) return null
  const lok = { id: w.id, od: w.od === ja ? 'ja' : w.od, tekst: w.tekst, czas: kiedy(w.utworzono), utworzono: w.utworzono, przeczytano: w.przeczytano }
  lista.push(lok)
  if (w.od === ja && w.przeczytano) stan.przeczytaneDo[rozmowca] = Math.max(stan.przeczytaneDo[rozmowca] ?? 0, w.przeczytano)
  return lok
}

function powiadomienieZSerwera(p) {
  return { id: 's' + p.id, typ: p.typ, tekst: p.tekst, osoba: p.dotyczy, czas: kiedy(p.utworzono), przeczytane: !!p.przeczytane }
}

function przyjmijZadanie(z, typ, przez) {
  const i = stan.zadania.findIndex((x) => x.klucz === z.klucz)
  if (typ === 'usuniete') {
    if (i >= 0) stan.zadania.splice(i, 1)
    emituj('zadanie', { typ, zadanie: z })
    return
  }
  if (i >= 0) {
    const stare = stan.zadania[i]
    if (stare.zmieniono === z.zmieniono) return // już mamy tę wersję (np. sami ją wysłaliśmy)
    stan.zadania[i] = { ...stare, ...z }
    emituj('zadanie', { typ: 'zmiana', zadanie: stan.zadania[i], przez })
  } else {
    const nowe = { ...z, nowe: true }
    stan.zadania.unshift(nowe)
    emituj('zadanie', { typ: 'nowe', zadanie: nowe, przez })
  }
}

function przyjmijProsbe(p, { cicho = false } = {}) {
  if (p.od === ja) {
    stan.prosbyPulpit[p.do] = p.stan === 'zakonczono' ? undefined : { id: p.id, stan: p.stan, od: p.zmieniono }
    if (!cicho) emituj('pulpit', { id: p.do })
  }
  if (p.do === ja) {
    stan.prosbyDoMnie = stan.prosbyDoMnie.filter((x) => x.id !== p.id)
    if (p.stan === 'oczekuje') stan.prosbyDoMnie.push(p)
    if (!cicho) emituj('prosba-pulpit', { prosba: p })
  }
}

// ================================================================== odczyt
export const firma = () => ({ ...FIRMA })
export const zalogowany = () => stan.pracownicy.find((p) => p.id === ja) ?? stan.pracownicy[0]
export const dzialy = () => DZIALY
export const dzial = (id) => DZIALY.find((d) => d.id === id)
export const pomieszczenie = (id) => POMIESZCZENIA[id]
export const pracownicy = () => stan.pracownicy
export const pracownik = (id) => stan.pracownicy.find((p) => p.id === id)
export const pracownicyDzialu = (id) => stan.pracownicy.filter((p) => p.dzial === id)
export const zadaniaOsoby = (id) => stan.zadania.filter((z) => z.osoba === id)
export const zadaniaDzialu = (id) => stan.zadania.filter((z) => pracownik(z.osoba)?.dzial === id)
export const serwerSzafy = (id) => SERWERY[id]
export { serwerSzafy as serwer }
export const rozmowa = (id) => stan.czat[id] ?? []
export const nieprzeczytane = (id) => stan.nieprzeczytane[id] ?? 0
export const sumaNieprzeczytanych = () => Object.values(stan.nieprzeczytane).reduce((a, b) => a + b, 0)
export const powiadomienia = () => stan.powiadomienia
export const prosbaPulpit = (id) => stan.prosbyPulpit[id]
export const prosbyDoMnie = () => stan.prosbyDoMnie
/** Kiedy rozmówca ostatnio przeczytał moje wiadomości (tylko tryb serwera). */
export const przeczytaneDo = (id) => stan.przeczytaneDo[id] ?? 0
export const trwajaceSpotkanie = () => stan.spotkanieNaSerwerze
export function imieNazwisko(id) { const p = pracownik(id); return p ? `${p.imie} ${p.nazwisko}` : (id ?? '–') }
/** Czy zalogowana osoba może zmieniać zadanie (dostała je albo je zleciła). */
export const mozeZmieniac = (z) => z.osoba === ja || z.zlecil === ja

// ================================================================== zapis

/**
 * Aktualizacja obecności z symulacji biura (gdzie postać jest i co robi).
 * W trybie serwera status (dostępny / zajęty / offline) pochodzi z backendu, więc symulacja go nie zmienia.
 */
export function aktualizujObecnosc(id, zmiany) {
  const p = pracownik(id)
  if (!p) return
  if (tryb === 'serwer') { zmiany = { ...zmiany }; delete zmiany.status }
  let zmiana = false
  for (const k in zmiany) if (p[k] !== zmiany[k]) { p[k] = zmiany[k]; zmiana = true }
  if (tryb === 'demo' && p.tryb !== 'nieobecny') p.ostatnioWidziany = Date.now()
  if (zmiana) emituj('obecnosc', p)
}

/** Mój status widoczny dla innych (tylko tryb serwera). */
export async function ustawMojStatus(status) {
  if (tryb !== 'serwer') { aktualizujObecnosc(ja, { status }); return }
  const p = await serwer.zapytanie('PATCH', '/api/ja', { status })
  Object.assign(pracownik(ja), polaOsobyZSerwera(p))
  emituj('obecnosc', pracownik(ja))
  emituj('obecnosc-serwer', pracownik(ja))
}

export async function dodajZadanie({ osoba, tytul, opis = '', priorytet = 'średni', termin }) {
  let z
  if (tryb === 'serwer') {
    z = await serwer.zapytanie('POST', '/api/zadania', { osoba, tytul, opis, priorytet, termin })
    przyjmijZadanie(z, 'nowe', ja)
    z = stan.zadania.find((x) => x.klucz === z.klucz)
  } else {
    await opoznienie()
    z = {
      klucz: `SCRUM-${++stan.licznikZadan}`, tytul, opis, osoba, zlecil: ja, status: 'do_zrobienia', postep: 0, priorytet,
      termin: termin || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10), utworzono: Date.now(), nowe: true,
    }
    stan.zadania.unshift(z)
    emituj('zadanie', { typ: 'nowe', zadanie: z })
  }
  powiadom({ typ: 'zadanie', tekst: `Zlecono ${z.klucz} „${tytul}” → ${imieNazwisko(osoba)}`, osoba })
  return z
}

/** Zmiana zadania przez użytkownika (status, postęp…). W trybie serwera zapis w bazie. */
export async function zmienZadanie(klucz, zmiany) {
  if (tryb !== 'serwer') { aktualizujZadanie(klucz, zmiany); return stan.zadania.find((x) => x.klucz === klucz) }
  const z = await serwer.zapytanie('PATCH', `/api/zadania/${encodeURIComponent(klucz)}`, zmiany)
  przyjmijZadanie(z, 'zmiana', ja)
  return z
}

/** Lokalna zmiana zadania (tryb demo i symulacja postępu w demo). */
export function aktualizujZadanie(klucz, zmiany) {
  const z = stan.zadania.find((x) => x.klucz === klucz)
  if (!z) return
  const byloZrobione = z.status === 'zrobione'
  Object.assign(z, zmiany)
  if (z.status === 'zrobione') z.postep = 100
  emituj('zadanie', { typ: 'zmiana', zadanie: z })
  if (!byloZrobione && z.status === 'zrobione') powiadom({ typ: 'sukces', tekst: `${imieNazwisko(z.osoba)} zamknął(a) ${z.klucz} „${z.tytul}”`, osoba: z.osoba })
}

export async function wyslijWiadomosc(id, tekst) {
  if (tryb === 'serwer') {
    const w = await serwer.zapytanie('POST', '/api/wiadomosci', { do: id, tekst })
    const lok = dodajWiadomoscZSerwera(w) ?? stan.czat[id].find((x) => x.id === w.id)
    emituj('wiadomosc', { id, wiadomosc: lok })
    const p = pracownik(id)
    if (p && !p.wAplikacji && !piszacyOffline.has(id)) {
      piszacyOffline.add(id)
      stan.czat[id].push({ od: 'system', tekst: `${p.imie} nie jest teraz w aplikacji. Wiadomość czeka w bazie i zobaczy ją po zalogowaniu.`, czas: godzina() })
      emituj('wiadomosc', { id })
    }
    return lok
  }
  const lista = (stan.czat[id] ??= [])
  const w = { od: 'ja', tekst, czas: godzina() }
  lista.push(w)
  emituj('wiadomosc', { id, wiadomosc: w })
  zaplanujOdpowiedz(id, tekst)
  return w
}
const piszacyOffline = new Set()

let ostatnioPisze = 0
/** Informacja „pisze…” dla rozmówcy (najwyżej raz na 2 s). */
export function piszeDo(id, pisze = true) {
  if (tryb !== 'serwer') return
  const t = Date.now()
  if (pisze && t - ostatnioPisze < 2000) return
  ostatnioPisze = pisze ? t : 0
  serwer.zapytanie('POST', '/api/pisze', { do: id, pisze }).catch(() => {})
}

// odpowiedzi automatyczne są tylko w trybie demo (w trybie serwera odpisują prawdziwe osoby)
const ODPOWIEDZI = [
  'Jasne, już się tym zajmuję 👍', 'Ok, dam znać jak skończę.', 'Dzięki, zerknę za chwilę.',
  'Mogę po spotkaniu?', 'Zrobione!', 'Właśnie o tym myślałem/am :)', 'Jasne, wpadnę do Ciebie za 5 min.',
]

function zaplanujOdpowiedz(id, tekst) {
  const p = pracownik(id)
  if (!p) return
  if (!p.wAplikacji || p.status === 'offline') {
    setTimeout(() => {
      const lista = stan.czat[id]
      lista.push({ od: 'system', tekst: `${p.imie} jest offline. Wiadomość zostanie dostarczona, gdy wróci do aplikacji.`, czas: godzina() })
      emituj('wiadomosc', { id })
    }, 700)
    return
  }
  const zwloka = p.status === 'spotkanie' ? 9000 : p.status === 'zajety' ? 5000 : 2200
  setTimeout(() => emituj('pisze', { id, pisze: true }), Math.min(1200, zwloka / 2))
  setTimeout(() => {
    emituj('pisze', { id, pisze: false })
    let odp = ODPOWIEDZI[Math.floor(Math.random() * ODPOWIEDZI.length)]
    if (/\?/.test(tekst) && /dost[eę]pn|jeste[sś]/i.test(tekst)) odp = p.status === 'dostepny' ? 'Tak, jestem, o co chodzi?' : 'Teraz trochę zajęty/a, odezwę się za chwilę.'
    if (p.status === 'spotkanie') odp = 'Jestem na spotkaniu, odpiszę po nim.'
    const w = { od: id, tekst: odp, czas: godzina() }
    stan.czat[id].push(w)
    stan.nieprzeczytane[id] = (stan.nieprzeczytane[id] ?? 0) + 1
    emituj('wiadomosc', { id, wiadomosc: w })
  }, zwloka)
}

/** Wiadomość od pracownika w trybie demo (symulacja biura). */
export function wiadomoscPrzychodzaca(id, tekst) {
  if (tryb === 'serwer') return
  const lista = (stan.czat[id] ??= [])
  const w = { od: id, tekst, czas: godzina() }
  lista.push(w)
  stan.nieprzeczytane[id] = (stan.nieprzeczytane[id] ?? 0) + 1
  emituj('wiadomosc', { id, wiadomosc: w })
}

export function oznaczPrzeczytane(id) {
  if (!stan.nieprzeczytane[id]) return
  stan.nieprzeczytane[id] = 0
  emituj('wiadomosc', { id })
  if (tryb === 'serwer') serwer.zapytanie('POST', '/api/wiadomosci/przeczytane', { z: id }).catch((e) => console.warn(e.message))
}

/** Prośba o zdalny pulpit. W trybie serwera trafia do tej osoby, a ona ją akceptuje albo odrzuca. */
export async function poprosOZdalnyPulpit(id) {
  const p = pracownik(id)
  if (tryb === 'serwer') {
    const pr = await serwer.zapytanie('POST', '/api/pulpit', { do: id })
    przyjmijProsbe(pr)
    powiadom({ typ: 'pulpit', tekst: `Wysłano prośbę o zdalny pulpit do: ${p.imie} ${p.nazwisko}`, osoba: id })
    return stan.prosbyPulpit[id]
  }
  await opoznienie(200)
  stan.prosbyPulpit[id] = { stan: 'oczekuje', od: Date.now() }
  emituj('pulpit', { id })
  powiadom({ typ: 'pulpit', tekst: `Wysłano prośbę o zdalny pulpit do: ${p.imie} ${p.nazwisko}`, osoba: id })
  if (p.wAplikacji && p.status !== 'offline') {
    setTimeout(() => {
      stan.prosbyPulpit[id] = { stan: 'zaakceptowano', od: Date.now() }
      emituj('pulpit', { id })
      powiadom({ typ: 'pulpit', tekst: `${p.imie} ${p.nazwisko} zaakceptował(a) prośbę o zdalny pulpit`, osoba: id })
    }, 5000 + Math.random() * 3000)
  }
  return stan.prosbyPulpit[id]
}

/** Odpowiedź na prośbę o mój pulpit: 'zaakceptowano' albo 'odrzucono'. */
export async function odpowiedzNaPulpit(idProsby, odpowiedz) {
  const p = await serwer.zapytanie('PATCH', `/api/pulpit/${idProsby}`, { stan: odpowiedz })
  przyjmijProsbe(p)
  return p
}

/** Spotkanie w trybie serwera: zapis w bazie i zaproszenia dla uczestników. Zwraca spotkanie albo null (demo). */
export async function zwolajSpotkanie(osoby, temat) {
  if (tryb !== 'serwer') return null
  const s = await serwer.zapytanie('POST', '/api/spotkania', { temat, uczestnicy: osoby })
  stan.spotkanieNaSerwerze = s
  return s
}

export async function zakonczSpotkanie(id) {
  if (tryb !== 'serwer' || !id) return
  stan.spotkanieNaSerwerze = null
  await serwer.zapytanie('POST', `/api/spotkania/${id}/koniec`).catch((e) => console.warn(e.message))
}

export function powiadom({ typ = 'info', tekst, osoba = null }) {
  const p = { id: Date.now() + Math.random(), typ, tekst, osoba, czas: godzina(), przeczytane: false }
  stan.powiadomienia.unshift(p)
  if (stan.powiadomienia.length > 60) stan.powiadomienia.pop()
  emituj('powiadomienie', p)
  return p
}

export function oznaczPowiadomieniaPrzeczytane() {
  stan.powiadomienia.forEach((p) => { p.przeczytane = true })
  emituj('powiadomienia-przeczytane', null)
  if (tryb === 'serwer') serwer.zapytanie('POST', '/api/powiadomienia/przeczytane').catch((e) => console.warn(e.message))
}

export const STATUSY = {
  dostepny: { nazwa: 'Dostępny', kolor: '#3ddc84' },
  zajety: { nazwa: 'Zajęty', kolor: '#ff7a45' },
  spotkanie: { nazwa: 'Na spotkaniu', kolor: '#b48cff' },
  zaraz_wracam: { nazwa: 'Zaraz wracam', kolor: '#ffc145' },
  offline: { nazwa: 'Offline', kolor: '#6c7d9b' },
}

export const STATUSY_ZADAN = {
  do_zrobienia: { nazwa: 'Do zrobienia', kolor: '#9fb0cc' },
  w_trakcie: { nazwa: 'W trakcie', kolor: '#2ec4b6' },
  do_review: { nazwa: 'Do review', kolor: '#ffc145' },
  zrobione: { nazwa: 'Zrobione', kolor: '#3ddc84' },
}

export function czasTemu(ts) {
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 45) return 'teraz'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min temu`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} godz. temu`
  return `${Math.round(h / 24)} dni temu`
}
