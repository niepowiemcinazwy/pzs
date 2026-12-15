// Serwer HTTP backendu (PZS-87): REST API + zdarzenia na żywo (Server-Sent Events).
// Bez frameworków: sam node:http, żeby nie było zależności do instalowania na serwerze.
import { createServer } from 'node:http'
import { BladDanych, STATUSY_OSOBY } from './baza.js'
import { sprawdz, nowyToken, skrotTokenu } from './hasla.js'

const MAX_CIALO = 64 * 1024
// logowanie: po tylu nieudanych próbach na jedno konto z jednego adresu trzeba odczekać
const MAX_PROB = 10
const OKNO_PROB = 15 * 60 * 1000

class BladHttp extends Error {
  constructor(kod, komunikat) { super(komunikat); this.kod = kod }
}

/**
 * Tworzy serwer. baza = instancja Baza. Zwraca http.Server (jeszcze nie słucha).
 * Dodatkowo server.zdarzenia daje dostęp do huba zdarzeń (testy).
 */
export function utworzSerwer(baza, { log = () => {} } = {}) {
  // ---------------------------------------------------------------- zdarzenia na żywo
  // osoba -> Set(odpowiedzi SSE). Osoba z co najmniej jednym połączeniem jest "w aplikacji".
  const polaczenia = new Map()
  const online = (id) => (polaczenia.get(id)?.size ?? 0) > 0

  /** Zamyka strumienie osoby, których sesja już nie istnieje (wylogowanie, zmiana hasła, koniec ważności). */
  function zamknijNiewazne(osoba) {
    for (const res of [...(polaczenia.get(osoba) ?? [])]) if (!baza.osobaSesji(res.sesja)) res.end()
  }

  // ---------------------------------------------------------------- limit prób logowania
  const proby = new Map()
  function kluczProby(req, email) {
    // za proxy (Caddy na tym samym serwerze) prawdziwy adres jest w X-Forwarded-For
    const gniazdo = req.socket.remoteAddress ?? ''
    const lokalne = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(gniazdo)
    const ip = (lokalne && req.headers['x-forwarded-for']?.split(',').pop().trim()) || gniazdo
    return `${ip}|${email.trim().toLowerCase().slice(0, 200)}`
  }
  function nieudanaProba(klucz) {
    const t = Date.now()
    if (proby.size > 1000) for (const [k, p] of proby) if (p.do < t) proby.delete(k)
    const p = proby.get(klucz)
    if (p && p.do > t) p.ile++
    else proby.set(klucz, { ile: 1, do: t + OKNO_PROB })
  }

  function wyslij(res, zdarzenie, dane) {
    // strumień zamknięty przez zamknijNiewazne() może jeszcze czekać na zdarzenie close
    if (res.writableEnded) return
    res.write(`event: ${zdarzenie}\ndata: ${JSON.stringify(dane)}\n\n`)
  }
  /** do: id osoby, tablica id albo '*' (wszyscy zalogowani). */
  function emituj(doKogo, zdarzenie, dane) {
    const lista = doKogo === '*' ? [...polaczenia.keys()] : [].concat(doKogo)
    for (const id of new Set(lista)) for (const res of polaczenia.get(id) ?? []) wyslij(res, zdarzenie, dane)
  }

  // ---------------------------------------------------------------- widok danych dla klienta
  const osobaDlaKlienta = (p) => p && ({
    id: p.id, imie: p.imie, nazwisko: p.nazwisko, email: p.email, rola: p.rola, dzial: p.dzial,
    status: online(p.id) ? p.status : 'offline', wybranyStatus: p.status,
    wAplikacji: online(p.id), ostatnioWidziany: p.ostatnio_widziany,
  })
  const imie = (id) => { const p = baza.pracownik(id); return p ? `${p.imie} ${p.nazwisko}` : id }
  function powiadom(osoba, dane) {
    const p = baza.powiadom(osoba, dane)
    emituj(osoba, 'powiadomienie', p)
    return p
  }
  const ogloszObecnosc = (id) => emituj('*', 'obecnosc', osobaDlaKlienta(baza.pracownik(id)))

  // ---------------------------------------------------------------- pomocnicze HTTP
  function odpowiedz(res, kod, dane) {
    const tresc = dane === undefined ? '' : JSON.stringify(dane)
    res.writeHead(kod, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(tresc)
  }

  async function cialo(req) {
    let rozmiar = 0
    const kawalki = []
    for await (const k of req) {
      rozmiar += k.length
      if (rozmiar > MAX_CIALO) throw new BladHttp(413, 'Za duże zapytanie.')
      kawalki.push(k)
    }
    if (!kawalki.length) return {}
    try { return JSON.parse(Buffer.concat(kawalki).toString('utf8')) } catch { throw new BladHttp(400, 'Niepoprawny JSON.') }
  }

  function tokenZZapytania(req, url) {
    const naglowek = req.headers.authorization ?? ''
    if (naglowek.startsWith('Bearer ')) return naglowek.slice(7)
    // EventSource w przeglądarce nie umie wysłać nagłówka, więc dla /api/zdarzenia token idzie w adresie
    return url.searchParams.get('token')
  }

  function zalogowany(req, url) {
    const token = tokenZZapytania(req, url)
    const osoba = token ? baza.osobaSesji(skrotTokenu(token)) : null
    if (!osoba) throw new BladHttp(401, 'Zaloguj się.')
    baza.widziany(osoba)
    return osoba
  }

  function wymagaj(warunek, kod, komunikat) { if (!warunek) throw new BladHttp(kod, komunikat) }

  // ---------------------------------------------------------------- trasy
  // [metoda, wzorzec, funkcja(ctx)]; ctx = { req, res, url, param, osoba, dane }
  const trasy = [
    ['GET', '/api/zdrowie', () => ({ ok: true, nazwa: 'Team Environment API', czas: Date.now() }), { publiczna: true }],

    ['POST', '/api/logowanie', async ({ req, dane }) => {
      wymagaj(typeof dane.email === 'string' && typeof dane.haslo === 'string', 400, 'Podaj e-mail i hasło.')
      const klucz = kluczProby(req, dane.email)
      const p = proby.get(klucz)
      wymagaj(!p || p.do < Date.now() || p.ile < MAX_PROB, 429, 'Za dużo nieudanych prób. Spróbuj ponownie za 15 minut.')
      const konto = baza.kontoPoEmailu(dane.email)
      // ten sam komunikat dla złego e-maila i złego hasła
      if (!konto || !sprawdz(dane.haslo, konto.haslo)) {
        nieudanaProba(klucz)
        throw new BladHttp(401, 'Nieprawidłowy e-mail lub hasło.')
      }
      proby.delete(klucz)
      const token = nowyToken()
      baza.zapiszSesje(skrotTokenu(token), konto.id)
      baza.widziany(konto.id)
      return { token, osoba: osobaDlaKlienta(baza.pracownik(konto.id)) }
    }, { publiczna: true }],

    ['POST', '/api/wyloguj', ({ req, url, osoba }) => {
      baza.usunSesje(skrotTokenu(tokenZZapytania(req, url)))
      zamknijNiewazne(osoba)
      return { ok: true }
    }],

    ['GET', '/api/ja', ({ osoba }) => osobaDlaKlienta(baza.pracownik(osoba))],

    ['PATCH', '/api/ja', ({ osoba, dane }) => {
      wymagaj(STATUSY_OSOBY.includes(dane.status), 400, `Status musi być jednym z: ${STATUSY_OSOBY.join(', ')}.`)
      baza.ustawStatus(osoba, dane.status)
      ogloszObecnosc(osoba)
      return osobaDlaKlienta(baza.pracownik(osoba))
    }],

    ['PUT', '/api/ja/haslo', ({ req, url, osoba, dane }) => {
      wymagaj(typeof dane.stare === 'string' && sprawdz(dane.stare, baza.hasloOsoby(osoba)), 400, 'Obecne hasło się nie zgadza.')
      wymagaj(typeof dane.nowe === 'string' && dane.nowe.length >= 6, 400, 'Nowe hasło musi mieć co najmniej 6 znaków.')
      // inne urządzenia zostają wylogowane, zostaje tylko to, na którym zmieniono hasło
      baza.zmienHaslo(osoba, dane.nowe, skrotTokenu(tokenZZapytania(req, url)))
      zamknijNiewazne(osoba)
      return { ok: true }
    }],

    ['GET', '/api/pracownicy', () => baza.pracownicy().map(osobaDlaKlienta)],

    // ---- zadania
    ['GET', '/api/zadania', ({ url }) => baza.zadania({ osoba: url.searchParams.get('osoba') || undefined })],

    ['POST', '/api/zadania', ({ osoba, dane }) => {
      const z = baza.dodajZadanie({ ...dane, zlecil: osoba })
      emituj('*', 'zadanie', { typ: 'nowe', zadanie: z, przez: osoba })
      if (z.osoba !== osoba) powiadom(z.osoba, { typ: 'zadanie', tekst: `${imie(osoba)} zlecił(a) Ci ${z.klucz} „${z.tytul}”`, dotyczy: osoba })
      return z
    }, { kod: 201 }],

    ['GET', '/api/zadania/:klucz', ({ param }) => {
      const z = baza.zadanie(param.klucz)
      wymagaj(z, 404, 'Nie ma takiego zadania.')
      return { ...z, komentarze: baza.komentarze(z.klucz) }
    }],

    ['PATCH', '/api/zadania/:klucz', ({ osoba, param, dane }) => {
      const stare = baza.zadanie(param.klucz)
      wymagaj(stare, 404, 'Nie ma takiego zadania.')
      // zadanie zmienia osoba, która je dostała, albo ta, która je zleciła
      wymagaj(stare.osoba === osoba || stare.zlecil === osoba, 403, 'Możesz zmieniać tylko swoje zadania i te, które zleciłeś.')
      const z = baza.zmienZadanie(param.klucz, dane)
      emituj('*', 'zadanie', { typ: 'zmiana', zadanie: z, przez: osoba })
      const drugaStrona = osoba === z.osoba ? z.zlecil : z.osoba
      if (stare.status !== z.status && drugaStrona && drugaStrona !== osoba) {
        const typ = z.status === 'zrobione' ? 'sukces' : 'zadanie'
        const nazwa = { do_zrobienia: 'Do zrobienia', w_trakcie: 'W trakcie', do_review: 'Do review', zrobione: 'Zrobione' }[z.status]
        powiadom(drugaStrona, { typ, tekst: `${imie(osoba)}: ${z.klucz} „${z.tytul}” → ${nazwa}`, dotyczy: osoba })
      }
      if (stare.osoba !== z.osoba && z.osoba !== osoba) powiadom(z.osoba, { typ: 'zadanie', tekst: `${imie(osoba)} przekazał(a) Ci ${z.klucz} „${z.tytul}”`, dotyczy: osoba })
      return z
    }],

    ['DELETE', '/api/zadania/:klucz', ({ osoba, param }) => {
      const z = baza.zadanie(param.klucz)
      wymagaj(z, 404, 'Nie ma takiego zadania.')
      wymagaj(z.zlecil === osoba, 403, 'Usunąć zadanie może tylko osoba, która je zleciła.')
      baza.usunZadanie(z.klucz)
      emituj('*', 'zadanie', { typ: 'usuniete', zadanie: z, przez: osoba })
      return { ok: true }
    }],

    ['POST', '/api/zadania/:klucz/komentarze', ({ osoba, param, dane }) => {
      const z = baza.zadanie(param.klucz)
      wymagaj(z, 404, 'Nie ma takiego zadania.')
      const k = baza.dodajKomentarz(z.klucz, osoba, dane.tekst)
      emituj('*', 'komentarz', k)
      for (const kto of new Set([z.osoba, z.zlecil])) {
        if (kto && kto !== osoba) powiadom(kto, { typ: 'wiadomosc', tekst: `${imie(osoba)} skomentował(a) ${z.klucz}: „${k.tekst.slice(0, 60)}”`, dotyczy: osoba })
      }
      return k
    }, { kod: 201 }],

    // ---- wiadomości
    ['GET', '/api/wiadomosci', ({ osoba, url }) => {
      const z = url.searchParams.get('z')
      return { wiadomosci: z ? baza.rozmowa(osoba, z) : baza.wiadomosciOsoby(osoba), nieprzeczytane: baza.nieprzeczytane(osoba) }
    }],

    ['POST', '/api/wiadomosci', ({ osoba, dane }) => {
      const w = baza.wyslijWiadomosc(osoba, dane.do, dane.tekst)
      emituj([w.od, w.do], 'wiadomosc', w)
      return w
    }, { kod: 201 }],

    ['POST', '/api/wiadomosci/przeczytane', ({ osoba, dane }) => {
      const n = baza.oznaczPrzeczytane(osoba, dane.z)
      // nadawca widzi, że przeczytano
      if (n) emituj([osoba, dane.z], 'przeczytane', { przez: osoba, z: dane.z })
      return { zmieniono: n }
    }],

    ['POST', '/api/pisze', ({ osoba, dane }) => {
      if (dane.do && dane.do !== osoba) emituj(dane.do, 'pisze', { od: osoba, pisze: !!dane.pisze })
      return { ok: true }
    }],

    // ---- powiadomienia
    ['GET', '/api/powiadomienia', ({ osoba }) => baza.powiadomienia(osoba)],
    ['POST', '/api/powiadomienia/przeczytane', ({ osoba }) => ({ zmieniono: baza.oznaczPowiadomienia(osoba) })],

    // ---- zdalny pulpit (na razie sama prośba i zgoda; połączenie WebRTC to PZS-14)
    ['GET', '/api/pulpit', ({ osoba }) => baza.prosbyOsoby(osoba)],

    ['POST', '/api/pulpit', ({ osoba, dane }) => {
      const p = baza.poprosOPulpit(osoba, dane.do)
      emituj([p.od, p.do], 'pulpit', p)
      powiadom(p.do, { typ: 'pulpit', tekst: `${imie(osoba)} prosi o dostęp do Twojego pulpitu`, dotyczy: osoba })
      return p
    }, { kod: 201 }],

    ['PATCH', '/api/pulpit/:id', ({ osoba, param, dane }) => {
      const p = baza.prosba(Number(param.id))
      wymagaj(p, 404, 'Nie ma takiej prośby.')
      // zgodę daje tylko osoba, której pulpit dotyczy; zakończyć może każda strona
      if (dane.stan === 'zakonczono') wymagaj(p.od === osoba || p.do === osoba, 403, 'To nie Twoja prośba.')
      else wymagaj(p.do === osoba && p.stan === 'oczekuje', 403, 'Na tę prośbę nie możesz już odpowiedzieć.')
      const nowa = baza.zmienProsbe(p.id, dane.stan)
      emituj([p.od, p.do], 'pulpit', nowa)
      if (dane.stan !== 'zakonczono') {
        powiadom(p.od, { typ: 'pulpit', tekst: `${imie(osoba)} ${dane.stan === 'zaakceptowano' ? 'zaakceptował(a)' : 'odrzucił(a)'} prośbę o zdalny pulpit`, dotyczy: osoba })
      }
      return nowa
    }],

    // ---- spotkania
    ['GET', '/api/spotkania', () => {
      const dzis = new Date(); dzis.setHours(0, 0, 0, 0)
      return { trwajace: baza.trwajaceSpotkanie(), dzisiaj: baza.spotkaniaOd(dzis.getTime()) }
    }],

    ['POST', '/api/spotkania', ({ osoba, dane }) => {
      wymagaj(dane.uczestnicy === undefined || (Array.isArray(dane.uczestnicy) && dane.uczestnicy.every((u) => typeof u === 'string')), 400, 'Uczestnicy to lista osób.')
      // cudzego spotkania nie kończymy; własne nowe zastępuje, a zapomniane przestaje blokować po 4 godzinach
      const trwa = baza.trwajaceSpotkanie()
      wymagaj(!trwa || trwa.uczestnicy.includes(osoba) || trwa.od < Date.now() - 4 * 3600000, 409, `Trwa już spotkanie „${trwa?.temat}”. Poczekaj, aż się skończy.`)
      const s = baza.zwolajSpotkanie(osoba, dane.temat, dane.uczestnicy)
      emituj('*', 'spotkanie', { typ: 'start', spotkanie: s, przez: osoba })
      for (const kto of s.uczestnicy) if (kto !== osoba) powiadom(kto, { typ: 'spotkanie', tekst: `${imie(osoba)} zaprasza na spotkanie „${s.temat}” w sali konferencyjnej`, dotyczy: osoba })
      return s
    }, { kod: 201 }],

    ['POST', '/api/spotkania/:id/koniec', ({ osoba, param }) => {
      const s = baza.spotkanie(Number(param.id))
      wymagaj(s, 404, 'Nie ma takiego spotkania.')
      wymagaj(s.uczestnicy.includes(osoba), 403, 'Zakończyć spotkanie może jego uczestnik.')
      const k = baza.zakonczSpotkanie(s.id)
      emituj('*', 'spotkanie', { typ: 'koniec', spotkanie: k, przez: osoba })
      return k
    }],
  ].map(([metoda, wzorzec, fn, opcje = {}]) => {
    const nazwy = []
    const re = new RegExp('^' + wzorzec.replace(/:(\w+)/g, (_, n) => { nazwy.push(n); return '([^/]+)' }) + '$')
    return { metoda, re, nazwy, fn, ...opcje }
  })

  function zdarzeniaSSE(req, res, url) {
    const osoba = zalogowany(req, url)
    res.sesja = skrotTokenu(tokenZZapytania(req, url))
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
    res.write('retry: 3000\n\n')
    const bylOnline = online(osoba)
    if (!polaczenia.has(osoba)) polaczenia.set(osoba, new Set())
    polaczenia.get(osoba).add(res)
    wyslij(res, 'witaj', { osoba })
    if (!bylOnline) ogloszObecnosc(osoba)
    // co 25 s komentarz, żeby proxy nie zamknęło cichego połączenia
    const puls = setInterval(() => { zamknijNiewazne(osoba); if (!res.writableEnded) res.write(': puls\n\n') }, 25000)
    res.on('close', () => {
      clearInterval(puls)
      polaczenia.get(osoba)?.delete(res)
      if (!online(osoba)) { baza.widziany(osoba); ogloszObecnosc(osoba) }
    })
  }

  const serwer = createServer(async (req, res) => {
    // aplikacja działa z innego adresu (Electron z pliku, Vite na innym porcie), więc pozwalamy na CORS;
    // dostęp i tak daje dopiero token sesji
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
    if (req.headers['access-control-request-private-network']) res.setHeader('Access-Control-Allow-Private-Network', 'true')
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }

    let sciezka = '?'
    try {
      // niepoprawny adres (np. "//") nie może wywrócić całego serwera
      let url
      try { url = new URL(req.url, 'http://localhost') } catch { throw new BladHttp(400, 'Niepoprawny adres.') }
      sciezka = url.pathname
      if (req.method === 'GET' && url.pathname === '/api/zdarzenia') { zdarzeniaSSE(req, res, url); return }
      const trasa = trasy.find((t) => t.metoda === req.method && t.re.test(url.pathname))
      if (!trasa) {
        const inna = trasy.some((t) => t.re.test(url.pathname))
        throw new BladHttp(inna ? 405 : 404, inna ? 'Ta metoda nie jest obsługiwana.' : 'Nie ma takiego adresu.')
      }
      const dopasowanie = url.pathname.match(trasa.re)
      let param
      try { param = Object.fromEntries(trasa.nazwy.map((n, i) => [n, decodeURIComponent(dopasowanie[i + 1])])) } catch { throw new BladHttp(400, 'Niepoprawny adres.') }
      const osoba = trasa.publiczna ? null : zalogowany(req, url)
      const dane = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await cialo(req) : {}
      if (typeof dane !== 'object' || dane === null || Array.isArray(dane)) throw new BladHttp(400, 'Oczekiwano obiektu JSON.')
      // pola są zwykłymi wartościami; jedyna lista to uczestnicy spotkania
      for (const [pole, w] of Object.entries(dane)) wymagaj(pole === 'uczestnicy' || w === null || typeof w !== 'object', 400, `Niepoprawna wartość pola: ${pole}.`)
      const wynik = await trasa.fn({ req, res, url, param, osoba, dane })
      log(`${req.method} ${url.pathname} ${trasa.kod ?? 200}${osoba ? ' ' + osoba : ''}`)
      odpowiedz(res, trasa.kod ?? 200, wynik)
    } catch (e) {
      // ERR_INVALID_ARG_TYPE: klient przysłał np. obiekt tam, gdzie baza oczekuje tekstu
      const zlyTyp = e.code === 'ERR_INVALID_ARG_TYPE'
      const kod = e instanceof BladHttp ? e.kod : e instanceof BladDanych || zlyTyp ? 400 : 500
      if (kod === 500) console.error(e)
      log(`${req.method} ${sciezka} ${kod}`)
      if (res.headersSent) { res.end(); return }
      odpowiedz(res, kod, { blad: kod === 500 ? 'Błąd serwera.' : zlyTyp ? 'Niepoprawne dane.' : e.message })
    }
  })
  serwer.zdarzenia = { emituj, online }
  return serwer
}
