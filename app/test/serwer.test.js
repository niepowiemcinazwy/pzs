// Testy backendu (PZS-87): REST API na prawdziwym serwerze HTTP z bazą SQLite w pamięci.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { Baza } from '../serwer/baza.js'
import { utworzSerwer } from '../serwer/app.js'
import { sprawdz, zahaszuj } from '../serwer/hasla.js'
import { HASLO_DEMO } from '../src/dane/konta.js'

let serwer, adres, baza

before(async () => {
  baza = new Baza(':memory:')
  serwer = utworzSerwer(baza)
  await new Promise((r) => serwer.listen(0, '127.0.0.1', r))
  adres = `http://127.0.0.1:${serwer.address().port}`
})
after(() => { serwer.closeAllConnections(); serwer.close(); baza.zamknij() })

async function api(metoda, sciezka, { token, dane } = {}) {
  const naglowki = {}
  if (token) naglowki.Authorization = `Bearer ${token}`
  if (dane !== undefined) naglowki['Content-Type'] = 'application/json'
  const odp = await fetch(adres + sciezka, { method: metoda, headers: naglowki, body: dane === undefined ? undefined : JSON.stringify(dane) })
  const tekst = await odp.text()
  return { status: odp.status, json: tekst ? JSON.parse(tekst) : null }
}

async function zaloguj(email) {
  const { status, json } = await api('POST', '/api/logowanie', { dane: { email, haslo: HASLO_DEMO } })
  assert.equal(status, 200)
  return json.token
}

/** Otwiera strumień zdarzeń i zwraca funkcję czekającą na zdarzenie o danej nazwie. */
async function strumien(token) {
  const ac = new AbortController()
  const odp = await fetch(`${adres}/api/zdarzenia?token=${token}`, { signal: ac.signal })
  assert.equal(odp.status, 200)
  const czytnik = odp.body.getReader()
  const dekoder = new TextDecoder()
  let bufor = ''
  const zdarzenia = []
  ;(async () => {
    try {
      for (;;) {
        const { value, done } = await czytnik.read()
        if (done) break
        bufor += dekoder.decode(value, { stream: true })
        let i
        while ((i = bufor.indexOf('\n\n')) >= 0) {
          const blok = bufor.slice(0, i); bufor = bufor.slice(i + 2)
          const nazwa = blok.match(/^event: (.*)$/m)?.[1]
          const dane = blok.match(/^data: (.*)$/m)?.[1]
          if (nazwa) zdarzenia.push({ nazwa, dane: JSON.parse(dane) })
        }
      }
    } catch { /* zamknięte przez abort */ }
  })()
  const czekaj = async (nazwa, warunek = () => true) => {
    for (let i = 0; i < 100; i++) {
      const z = zdarzenia.find((e) => e.nazwa === nazwa && warunek(e.dane))
      if (z) return z.dane
      await new Promise((r) => setTimeout(r, 20))
    }
    throw new Error(`Nie przyszło zdarzenie ${nazwa}`)
  }
  return { czekaj, zamknij: () => ac.abort() }
}

test('hasła: skrót z solą, dobre hasło przechodzi, złe nie', () => {
  const a = zahaszuj('tajne1'), b = zahaszuj('tajne1')
  assert.notEqual(a, b)
  assert.ok(sprawdz('tajne1', a))
  assert.ok(!sprawdz('tajne2', a))
  assert.ok(!sprawdz('tajne1', 'zepsute'))
})

test('baza startuje z trzema osobami zespołu i ich zadaniami', () => {
  assert.deepEqual(baza.pracownicy().map((p) => p.id).sort(), ['dawid', 'kamil', 'mateusz'])
  assert.ok(baza.zadania({ osoba: 'kamil' }).length > 0)
  assert.ok(!JSON.stringify(baza.db.prepare('SELECT haslo FROM pracownicy').all()).includes(HASLO_DEMO))
})

test('zdrowie odpowiada bez logowania', async () => {
  const { status, json } = await api('GET', '/api/zdrowie')
  assert.equal(status, 200)
  assert.equal(json.ok, true)
})

test('logowanie: złe hasło i nieznany e-mail dają 401 i ten sam komunikat', async () => {
  const a = await api('POST', '/api/logowanie', { dane: { email: 'kamil.styn@atlas-software.pl', haslo: 'zle' } })
  const b = await api('POST', '/api/logowanie', { dane: { email: 'nie.ma@atlas-software.pl', haslo: HASLO_DEMO } })
  assert.equal(a.status, 401)
  assert.equal(b.status, 401)
  assert.equal(a.json.blad, b.json.blad)
})

test('bez tokenu API odpowiada 401, z tokenem zwraca zalogowaną osobę', async () => {
  assert.equal((await api('GET', '/api/zadania')).status, 401)
  assert.equal((await api('GET', '/api/ja', { token: 'zmyslony' })).status, 401)
  const token = await zaloguj(' Kamil.Styn@atlas-software.pl ')
  const { json } = await api('GET', '/api/ja', { token })
  assert.equal(json.id, 'kamil')
})

test('wylogowanie unieważnia token', async () => {
  const token = await zaloguj('kamil.styn@atlas-software.pl')
  assert.equal((await api('POST', '/api/wyloguj', { token })).status, 200)
  assert.equal((await api('GET', '/api/ja', { token })).status, 401)
})

test('zlecenie zadania zapisuje się w bazie i powiadamia pracownika', async () => {
  const dawid = await zaloguj('dawid.wawer@atlas-software.pl')
  const kamil = await zaloguj('kamil.styn@atlas-software.pl')
  const { status, json: z } = await api('POST', '/api/zadania', { token: dawid, dane: { osoba: 'kamil', tytul: 'Testy backendu', priorytet: 'wysoki', termin: '2026-12-20' } })
  assert.equal(status, 201)
  assert.match(z.klucz, /^SCRUM-\d+$/)
  assert.equal(z.zlecil, 'dawid')
  assert.equal(z.status, 'do_zrobienia')
  assert.ok(baza.zadanie(z.klucz))
  const { json: pow } = await api('GET', '/api/powiadomienia', { token: kamil })
  assert.ok(pow.some((p) => p.tekst.includes(z.klucz)))
})

test('zadanie bez tytułu albo dla nieznanej osoby jest odrzucane (400)', async () => {
  const dawid = await zaloguj('dawid.wawer@atlas-software.pl')
  assert.equal((await api('POST', '/api/zadania', { token: dawid, dane: { osoba: 'kamil', tytul: '  ' } })).status, 400)
  assert.equal((await api('POST', '/api/zadania', { token: dawid, dane: { osoba: 'nikt', tytul: 'x' } })).status, 400)
  assert.equal((await api('POST', '/api/zadania', { token: dawid, dane: { osoba: 'kamil', tytul: 'x', priorytet: 'pilne' } })).status, 400)
})

test('status zadania zmienia wykonawca albo zlecający, ktoś trzeci dostaje 403', async () => {
  const dawid = await zaloguj('dawid.wawer@atlas-software.pl')
  const kamil = await zaloguj('kamil.styn@atlas-software.pl')
  const mateusz = await zaloguj('mateusz.sobczak@atlas-software.pl')
  const { json: z } = await api('POST', '/api/zadania', { token: dawid, dane: { osoba: 'kamil', tytul: 'Do zmiany' } })
  assert.equal((await api('PATCH', `/api/zadania/${z.klucz}`, { token: mateusz, dane: { status: 'w_trakcie' } })).status, 403)
  const { json: w } = await api('PATCH', `/api/zadania/${z.klucz}`, { token: kamil, dane: { status: 'zrobione' } })
  assert.equal(w.status, 'zrobione')
  assert.equal(w.postep, 100)
  assert.equal((await api('PATCH', `/api/zadania/${z.klucz}`, { token: kamil, dane: { status: 'gotowe' } })).status, 400)
  // zlecający dostał powiadomienie o zamknięciu
  const { json: pow } = await api('GET', '/api/powiadomienia', { token: dawid })
  assert.ok(pow.some((p) => p.typ === 'sukces' && p.tekst.includes(z.klucz)))
  // usunąć może tylko zlecający
  assert.equal((await api('DELETE', `/api/zadania/${z.klucz}`, { token: kamil })).status, 403)
  assert.equal((await api('DELETE', `/api/zadania/${z.klucz}`, { token: dawid })).status, 200)
  assert.equal(baza.zadanie(z.klucz), undefined)
})

test('komentarz do zadania zapisuje się i trafia do drugiej strony', async () => {
  const dawid = await zaloguj('dawid.wawer@atlas-software.pl')
  const kamil = await zaloguj('kamil.styn@atlas-software.pl')
  const { json: z } = await api('POST', '/api/zadania', { token: dawid, dane: { osoba: 'kamil', tytul: 'Z komentarzem' } })
  assert.equal((await api('POST', `/api/zadania/${z.klucz}/komentarze`, { token: kamil, dane: { tekst: 'Mam pytanie' } })).status, 201)
  const { json } = await api('GET', `/api/zadania/${z.klucz}`, { token: dawid })
  assert.equal(json.komentarze.length, 1)
  assert.equal(json.komentarze[0].autor, 'kamil')
})

test('wiadomość zapisuje się w bazie, liczy jako nieprzeczytana i przychodzi na żywo', async () => {
  const dawid = await zaloguj('dawid.wawer@atlas-software.pl')
  const mateusz = await zaloguj('mateusz.sobczak@atlas-software.pl')
  const s = await strumien(mateusz)
  try {
    const { status, json: w } = await api('POST', '/api/wiadomosci', { token: dawid, dane: { do: 'mateusz', tekst: 'Cześć, backend działa?' } })
    assert.equal(status, 201)
    const przyszla = await s.czekaj('wiadomosc', (d) => d.id === w.id)
    assert.equal(przyszla.tekst, 'Cześć, backend działa?')
    const { json: skrzynka } = await api('GET', '/api/wiadomosci?z=dawid', { token: mateusz })
    assert.ok(skrzynka.wiadomosci.some((x) => x.id === w.id))
    assert.ok(skrzynka.nieprzeczytane.dawid >= 1)
    await api('POST', '/api/wiadomosci/przeczytane', { token: mateusz, dane: { z: 'dawid' } })
    assert.equal(baza.nieprzeczytane('mateusz').dawid, undefined)
  } finally { s.zamknij() }
})

test('pusta wiadomość i wiadomość do siebie są odrzucane', async () => {
  const dawid = await zaloguj('dawid.wawer@atlas-software.pl')
  assert.equal((await api('POST', '/api/wiadomosci', { token: dawid, dane: { do: 'kamil', tekst: '   ' } })).status, 400)
  assert.equal((await api('POST', '/api/wiadomosci', { token: dawid, dane: { do: 'dawid', tekst: 'hej' } })).status, 400)
})

test('obecność: po otwarciu strumienia osoba jest w aplikacji, po zamknięciu offline', async () => {
  const kamil = await zaloguj('kamil.styn@atlas-software.pl')
  const dawid = await zaloguj('dawid.wawer@atlas-software.pl')
  const s = await strumien(kamil)
  await s.czekaj('witaj')
  let { json } = await api('GET', '/api/pracownicy', { token: dawid })
  assert.equal(json.find((p) => p.id === 'kamil').wAplikacji, true)
  await api('PATCH', '/api/ja', { token: kamil, dane: { status: 'zajety' } })
  ;({ json } = await api('GET', '/api/pracownicy', { token: dawid }))
  assert.equal(json.find((p) => p.id === 'kamil').status, 'zajety')
  s.zamknij()
  for (let i = 0; i < 50 && serwer.zdarzenia.online('kamil'); i++) await new Promise((r) => setTimeout(r, 20))
  ;({ json } = await api('GET', '/api/pracownicy', { token: dawid }))
  assert.equal(json.find((p) => p.id === 'kamil').status, 'offline')
  assert.equal((await api('PATCH', '/api/ja', { token: kamil, dane: { status: 'na_urlopie' } })).status, 400)
})

test('prośba o pulpit: akceptuje tylko osoba, której dotyczy', async () => {
  const dawid = await zaloguj('dawid.wawer@atlas-software.pl')
  const mateusz = await zaloguj('mateusz.sobczak@atlas-software.pl')
  const kamil = await zaloguj('kamil.styn@atlas-software.pl')
  const { json: p } = await api('POST', '/api/pulpit', { token: dawid, dane: { do: 'mateusz' } })
  assert.equal(p.stan, 'oczekuje')
  assert.equal((await api('PATCH', `/api/pulpit/${p.id}`, { token: kamil, dane: { stan: 'zaakceptowano' } })).status, 403)
  assert.equal((await api('PATCH', `/api/pulpit/${p.id}`, { token: dawid, dane: { stan: 'zaakceptowano' } })).status, 403)
  const { json: ok } = await api('PATCH', `/api/pulpit/${p.id}`, { token: mateusz, dane: { stan: 'zaakceptowano' } })
  assert.equal(ok.stan, 'zaakceptowano')
})

test('spotkanie: zaproszenia dla uczestników i zakończenie', async () => {
  const dawid = await zaloguj('dawid.wawer@atlas-software.pl')
  const kamil = await zaloguj('kamil.styn@atlas-software.pl')
  const { status, json: s } = await api('POST', '/api/spotkania', { token: dawid, dane: { temat: 'Daily', uczestnicy: ['kamil', 'mateusz', 'nikt'] } })
  assert.equal(status, 201)
  assert.deepEqual(s.uczestnicy, ['dawid', 'kamil', 'mateusz'])
  assert.equal((await api('GET', '/api/spotkania', { token: kamil })).json.trwajace.id, s.id)
  const { json: pow } = await api('GET', '/api/powiadomienia', { token: kamil })
  assert.ok(pow.some((p) => p.typ === 'spotkanie' && p.tekst.includes('Daily')))
  assert.equal((await api('POST', `/api/spotkania/${s.id}/koniec`, { token: kamil })).status, 200)
  assert.equal((await api('GET', '/api/spotkania', { token: kamil })).json.trwajace, null)
})

test('zmiana hasła: stare przestaje działać, nowe działa', async () => {
  const b = new Baza(':memory:')
  const s = utworzSerwer(b)
  await new Promise((r) => s.listen(0, '127.0.0.1', r))
  const a = `http://127.0.0.1:${s.address().port}`
  const post = (sc, dane, token) => fetch(a + sc, { method: sc.endsWith('haslo') ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(dane) })
  try {
    const { token } = await (await post('/api/logowanie', { email: 'kamil.styn@atlas-software.pl', haslo: HASLO_DEMO })).json()
    assert.equal((await post('/api/ja/haslo', { stare: 'zle', nowe: 'nowehaslo' }, token)).status, 400)
    assert.equal((await post('/api/ja/haslo', { stare: HASLO_DEMO, nowe: 'nowehaslo' }, token)).status, 200)
    assert.equal((await post('/api/logowanie', { email: 'kamil.styn@atlas-software.pl', haslo: HASLO_DEMO })).status, 401)
    assert.equal((await post('/api/logowanie', { email: 'kamil.styn@atlas-software.pl', haslo: 'nowehaslo' })).status, 200)
  } finally { s.closeAllConnections(); s.close(); b.zamknij() }
})

test('nieznany adres to 404, zły JSON to 400', async () => {
  const dawid = await zaloguj('dawid.wawer@atlas-software.pl')
  assert.equal((await api('GET', '/api/nie-ma', { token: dawid })).status, 404)
  const odp = await fetch(adres + '/api/zadania', { method: 'POST', headers: { Authorization: `Bearer ${dawid}`, 'Content-Type': 'application/json' }, body: '{zepsuty' })
  assert.equal(odp.status, 400)
})

test('baza w pliku przetrwa restart serwera', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const katalog = mkdtempSync(join(tmpdir(), 'te-baza-'))
  const plik = join(katalog, 'test.db')
  try {
    const b1 = new Baza(plik)
    const z = b1.dodajZadanie({ osoba: 'mateusz', zlecil: 'dawid', tytul: 'Przetrwa restart' })
    b1.wyslijWiadomosc('kamil', 'dawid', 'Zapisane na dysku')
    b1.zamknij()
    const b2 = new Baza(plik)
    assert.equal(b2.zadanie(z.klucz).tytul, 'Przetrwa restart')
    assert.ok(b2.rozmowa('kamil', 'dawid').some((w) => w.tekst === 'Zapisane na dysku'))
    assert.equal(b2.pracownicy().length, 3) // nie zasiewa drugi raz
    b2.zamknij()
  } finally { rmSync(katalog, { recursive: true, force: true }) }
})
