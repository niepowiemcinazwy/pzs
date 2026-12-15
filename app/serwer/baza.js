// Baza danych backendu (PZS-87): SQLite wbudowany w Node.js (node:sqlite), jeden plik na dysku.
// Cały SQL jest w tym pliku; reszta serwera woła tylko metody klasy Baza.
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { zahaszuj } from './hasla.js'
import { PRACOWNICY, ZADANIA, CZAT } from '../src/dane/przykladowe.js'
import { emailPracownika, HASLO_DEMO } from '../src/dane/konta.js'

export const STATUSY_OSOBY = ['dostepny', 'zajety', 'spotkanie', 'zaraz_wracam']
export const STATUSY_ZADAN = ['do_zrobienia', 'w_trakcie', 'do_review', 'zrobione']
export const PRIORYTETY = ['niski', 'średni', 'wysoki']
export const STANY_PULPITU = ['oczekuje', 'zaakceptowano', 'odrzucono', 'zakonczono']

const DOBA = 86400000
const WAZNOSC_SESJI = 7 * DOBA

/** Tytuł zadania po przycięciu; rzuca BladDanych, gdy jest pusty albo za długi. */
function poprawnyTytul(tytul) {
  const t = String(tytul ?? '').trim()
  if (!t) throw new BladDanych('Zadanie musi mieć tytuł.')
  if (t.length > 120) throw new BladDanych('Tytuł może mieć najwyżej 120 znaków.')
  return t
}

/** Sprawdza format i to, czy taki dzień istnieje (2026-02-31 odpada). */
function poprawnyTermin(termin) {
  if (typeof termin !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(termin)) throw new BladDanych('Termin ma format RRRR-MM-DD.')
  const d = new Date(termin + 'T00:00:00Z')
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== termin) throw new BladDanych('Nie ma takiej daty.')
  return termin
}

const SCHEMAT = `
CREATE TABLE IF NOT EXISTS pracownicy (
  id TEXT PRIMARY KEY,
  imie TEXT NOT NULL,
  nazwisko TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  rola TEXT NOT NULL,
  dzial TEXT NOT NULL,
  haslo TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'dostepny',
  ostatnio_widziany INTEGER
);
CREATE TABLE IF NOT EXISTS sesje (
  token TEXT PRIMARY KEY,
  osoba TEXT NOT NULL REFERENCES pracownicy(id),
  utworzono INTEGER NOT NULL,
  wygasa INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS zadania (
  klucz TEXT PRIMARY KEY,
  numer INTEGER NOT NULL,
  tytul TEXT NOT NULL,
  opis TEXT NOT NULL DEFAULT '',
  osoba TEXT NOT NULL REFERENCES pracownicy(id),
  zlecil TEXT REFERENCES pracownicy(id),
  status TEXT NOT NULL DEFAULT 'do_zrobienia',
  postep INTEGER NOT NULL DEFAULT 0,
  priorytet TEXT NOT NULL DEFAULT 'średni',
  termin TEXT NOT NULL,
  utworzono INTEGER NOT NULL,
  zmieniono INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS komentarze (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  klucz TEXT NOT NULL REFERENCES zadania(klucz) ON DELETE CASCADE,
  autor TEXT NOT NULL REFERENCES pracownicy(id),
  tekst TEXT NOT NULL,
  utworzono INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wiadomosci (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  od TEXT NOT NULL REFERENCES pracownicy(id),
  do TEXT NOT NULL REFERENCES pracownicy(id),
  tekst TEXT NOT NULL,
  utworzono INTEGER NOT NULL,
  przeczytano INTEGER
);
CREATE INDEX IF NOT EXISTS wiadomosci_rozmowa ON wiadomosci (od, do, id);
CREATE TABLE IF NOT EXISTS powiadomienia (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  osoba TEXT NOT NULL REFERENCES pracownicy(id),
  typ TEXT NOT NULL,
  tekst TEXT NOT NULL,
  dotyczy TEXT,
  utworzono INTEGER NOT NULL,
  przeczytane INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pulpit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  od TEXT NOT NULL REFERENCES pracownicy(id),
  do TEXT NOT NULL REFERENCES pracownicy(id),
  stan TEXT NOT NULL DEFAULT 'oczekuje',
  utworzono INTEGER NOT NULL,
  zmieniono INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS spotkania (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  temat TEXT NOT NULL,
  organizator TEXT NOT NULL REFERENCES pracownicy(id),
  uczestnicy TEXT NOT NULL,
  od INTEGER NOT NULL,
  koniec INTEGER
);
CREATE TABLE IF NOT EXISTS liczniki (
  nazwa TEXT PRIMARY KEY,
  wartosc INTEGER NOT NULL
);
`

export class Baza {
  /**
   * sciezka: plik bazy albo ':memory:' (testy).
   * hasloStartowe: hasło kont zakładanych w pustej bazie; null = nie zakładaj kont bez podanego hasła.
   */
  constructor(sciezka = ':memory:', { teraz = () => Date.now(), hasloStartowe = HASLO_DEMO } = {}) {
    this.hasloStartowe = hasloStartowe
    if (sciezka !== ':memory:') mkdirSync(dirname(sciezka), { recursive: true })
    this.db = new DatabaseSync(sciezka)
    this.teraz = teraz
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;')
    this.db.exec(SCHEMAT)
    if (!this.db.prepare('SELECT COUNT(*) AS n FROM pracownicy').get().n) this.zasiej()
  }

  zamknij() { this.db.close() }

  _transakcja(fn) {
    this.db.exec('BEGIN')
    try { const w = fn(); this.db.exec('COMMIT'); return w } catch (e) { this.db.exec('ROLLBACK'); throw e }
  }

  /** Dane startowe: trzy konta zespołu (hasło demo), ich zadania i kilka wiadomości. */
  zasiej() {
    if (!this.hasloStartowe) throw new Error('Pusta baza: ustaw HASLO_STARTOWE (hasło pierwszych kont).')
    const t = this.teraz()
    this._transakcja(() => {
      const osoba = this.db.prepare('INSERT INTO pracownicy (id, imie, nazwisko, email, rola, dzial, haslo, ostatnio_widziany) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      for (const p of PRACOWNICY) osoba.run(p.id, p.imie, p.nazwisko, emailPracownika(p), p.rola, p.dzial, zahaszuj(this.hasloStartowe), t)
      const zad = this.db.prepare('INSERT INTO zadania (klucz, numer, tytul, opis, osoba, zlecil, status, postep, priorytet, termin, utworzono, zmieniono) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      ZADANIA.forEach((z, i) => {
        const numer = Number(z.klucz.split('-')[1])
        const kiedy = t - (ZADANIA.length - i) * 3600000
        zad.run(z.klucz, numer, z.tytul, z.opis ?? '', z.osoba, 'dawid', z.status, z.postep ?? 0, z.priorytet, z.termin, kiedy, kiedy)
      })
      const wiad = this.db.prepare('INSERT INTO wiadomosci (od, do, tekst, utworzono, przeczytano) VALUES (?, ?, ?, ?, ?)')
      for (const [kto, lista] of Object.entries(CZAT)) {
        lista.forEach((w, i) => {
          const kiedy = t - (lista.length - i) * 600000
          const od = w.od === 'ja' ? 'dawid' : w.od
          const doKogo = w.od === 'ja' ? kto : 'dawid'
          wiad.run(od, doKogo, w.tekst, kiedy, kiedy)
        })
      }
    })
  }

  // ------------------------------------------------------------------ pracownicy
  pracownicy() {
    return this.db.prepare('SELECT id, imie, nazwisko, email, rola, dzial, status, ostatnio_widziany FROM pracownicy ORDER BY nazwisko').all()
  }

  pracownik(id) {
    return this.db.prepare('SELECT id, imie, nazwisko, email, rola, dzial, status, ostatnio_widziany FROM pracownicy WHERE id = ?').get(id)
  }

  kontoPoEmailu(email) {
    return this.db.prepare('SELECT * FROM pracownicy WHERE email = ?').get(String(email).trim().toLowerCase())
  }

  hasloOsoby(id) {
    return this.db.prepare('SELECT haslo FROM pracownicy WHERE id = ?').get(id)?.haslo
  }

  /** Zmienia hasło i usuwa sesje osoby poza zostaw (skrót tokenu bieżącej sesji). */
  zmienHaslo(id, haslo, zostaw = '') {
    const skrot = zahaszuj(haslo)
    this._transakcja(() => {
      this.db.prepare('UPDATE pracownicy SET haslo = ? WHERE id = ?').run(skrot, id)
      this.db.prepare('DELETE FROM sesje WHERE osoba = ? AND token <> ?').run(id, zostaw)
    })
  }

  ustawStatus(id, status) {
    if (!STATUSY_OSOBY.includes(status)) throw new BladDanych(`Nieznany status: ${status}`)
    this.db.prepare('UPDATE pracownicy SET status = ? WHERE id = ?').run(status, id)
    return this.pracownik(id)
  }

  widziany(id) {
    this.db.prepare('UPDATE pracownicy SET ostatnio_widziany = ? WHERE id = ?').run(this.teraz(), id)
  }

  // ------------------------------------------------------------------ sesje
  zapiszSesje(skrot, osoba) {
    const t = this.teraz()
    this.db.prepare('DELETE FROM sesje WHERE wygasa < ?').run(t)
    this.db.prepare('INSERT INTO sesje (token, osoba, utworzono, wygasa) VALUES (?, ?, ?, ?)').run(skrot, osoba, t, t + WAZNOSC_SESJI)
  }

  osobaSesji(skrot) {
    return this.db.prepare('SELECT osoba FROM sesje WHERE token = ? AND wygasa > ?').get(skrot, this.teraz())?.osoba ?? null
  }

  usunSesje(skrot) {
    this.db.prepare('DELETE FROM sesje WHERE token = ?').run(skrot)
  }

  // ------------------------------------------------------------------ zadania
  zadania({ osoba } = {}) {
    return osoba
      ? this.db.prepare('SELECT * FROM zadania WHERE osoba = ? ORDER BY utworzono DESC').all(osoba)
      : this.db.prepare('SELECT * FROM zadania ORDER BY utworzono DESC').all()
  }

  zadanie(klucz) {
    return this.db.prepare('SELECT * FROM zadania WHERE klucz = ?').get(klucz)
  }

  dodajZadanie({ osoba, zlecil, tytul, opis = '', priorytet = 'średni', termin }) {
    tytul = poprawnyTytul(tytul)
    if (!this.pracownik(osoba)) throw new BladDanych(`Nie ma pracownika: ${osoba}`)
    if (!PRIORYTETY.includes(priorytet)) throw new BladDanych(`Nieznany priorytet: ${priorytet}`)
    const t = this.teraz()
    termin = poprawnyTermin(termin || new Date(t + 7 * DOBA).toISOString().slice(0, 10))
    return this._transakcja(() => {
      // licznik pamięta też numery usuniętych zadań, żeby nie dostało ich inne zadanie
      const numer = this.db.prepare("SELECT MAX(COALESCE((SELECT MAX(numer) FROM zadania), 0), COALESCE((SELECT wartosc FROM liczniki WHERE nazwa = 'zadania'), 0)) AS n").get().n + 1
      this.db.prepare("INSERT INTO liczniki (nazwa, wartosc) VALUES ('zadania', ?) ON CONFLICT (nazwa) DO UPDATE SET wartosc = excluded.wartosc").run(numer)
      const klucz = `SCRUM-${numer}`
      this.db.prepare('INSERT INTO zadania (klucz, numer, tytul, opis, osoba, zlecil, priorytet, termin, utworzono, zmieniono) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(klucz, numer, tytul, String(opis ?? '').trim(), osoba, zlecil, priorytet, termin, t, t)
      return this.zadanie(klucz)
    })
  }

  /** Zmienia wybrane pola zadania. Status "zrobione" ustawia postęp na 100, a cofnięcie z niego zeruje postęp. */
  zmienZadanie(klucz, zmiany) {
    const z = this.zadanie(klucz)
    if (!z) return null
    const nowe = { ...z }
    if ('status' in zmiany) {
      if (!STATUSY_ZADAN.includes(zmiany.status)) throw new BladDanych(`Nieznany status: ${zmiany.status}`)
      nowe.status = zmiany.status
      if (nowe.status === 'zrobione') nowe.postep = 100
      else if (z.status === 'zrobione') nowe.postep = 0
    }
    if ('postep' in zmiany) {
      const p = Number(zmiany.postep)
      if (!Number.isInteger(p) || p < 0 || p > 100) throw new BladDanych('Postęp to liczba od 0 do 100.')
      nowe.postep = p
    }
    if ('priorytet' in zmiany) {
      if (!PRIORYTETY.includes(zmiany.priorytet)) throw new BladDanych(`Nieznany priorytet: ${zmiany.priorytet}`)
      nowe.priorytet = zmiany.priorytet
    }
    if ('tytul' in zmiany) nowe.tytul = poprawnyTytul(zmiany.tytul)
    if ('opis' in zmiany) nowe.opis = String(zmiany.opis ?? '').trim()
    if ('termin' in zmiany) nowe.termin = poprawnyTermin(zmiany.termin)
    if ('osoba' in zmiany) {
      if (!this.pracownik(zmiany.osoba)) throw new BladDanych(`Nie ma pracownika: ${zmiany.osoba}`)
      nowe.osoba = zmiany.osoba
    }
    nowe.zmieniono = this.teraz()
    this.db.prepare('UPDATE zadania SET tytul = ?, opis = ?, osoba = ?, status = ?, postep = ?, priorytet = ?, termin = ?, zmieniono = ? WHERE klucz = ?')
      .run(nowe.tytul, nowe.opis, nowe.osoba, nowe.status, nowe.postep, nowe.priorytet, nowe.termin, nowe.zmieniono, klucz)
    return this.zadanie(klucz)
  }

  usunZadanie(klucz) {
    return this._transakcja(() => {
      this.db.prepare("INSERT INTO liczniki (nazwa, wartosc) SELECT 'zadania', MAX(numer) FROM zadania WHERE true ON CONFLICT (nazwa) DO UPDATE SET wartosc = MAX(wartosc, excluded.wartosc)").run()
      return this.db.prepare('DELETE FROM zadania WHERE klucz = ?').run(klucz).changes > 0
    })
  }

  komentarze(klucz) {
    return this.db.prepare('SELECT * FROM komentarze WHERE klucz = ? ORDER BY id').all(klucz)
  }

  dodajKomentarz(klucz, autor, tekst) {
    tekst = String(tekst ?? '').trim()
    if (!tekst) throw new BladDanych('Komentarz nie może być pusty.')
    const { lastInsertRowid } = this.db.prepare('INSERT INTO komentarze (klucz, autor, tekst, utworzono) VALUES (?, ?, ?, ?)').run(klucz, autor, tekst, this.teraz())
    return this.db.prepare('SELECT * FROM komentarze WHERE id = ?').get(lastInsertRowid)
  }

  // ------------------------------------------------------------------ wiadomości
  /** Wszystkie wiadomości, w których osoba jest nadawcą albo odbiorcą (najstarsze pierwsze). */
  wiadomosciOsoby(osoba, limit = 2000) {
    return this.db.prepare('SELECT * FROM (SELECT * FROM wiadomosci WHERE od = ? OR do = ? ORDER BY id DESC LIMIT ?) ORDER BY id').all(osoba, osoba, limit)
  }

  rozmowa(a, b, limit = 500) {
    return this.db.prepare('SELECT * FROM (SELECT * FROM wiadomosci WHERE (od = ? AND do = ?) OR (od = ? AND do = ?) ORDER BY id DESC LIMIT ?) ORDER BY id').all(a, b, b, a, limit)
  }

  wyslijWiadomosc(od, doKogo, tekst) {
    tekst = String(tekst ?? '').trim()
    if (!tekst) throw new BladDanych('Wiadomość nie może być pusta.')
    if (tekst.length > 2000) throw new BladDanych('Wiadomość może mieć najwyżej 2000 znaków.')
    if (od === doKogo) throw new BladDanych('Nie można pisać do siebie.')
    if (!this.pracownik(doKogo)) throw new BladDanych(`Nie ma pracownika: ${doKogo}`)
    const { lastInsertRowid } = this.db.prepare('INSERT INTO wiadomosci (od, do, tekst, utworzono) VALUES (?, ?, ?, ?)').run(od, doKogo, tekst, this.teraz())
    return this.db.prepare('SELECT * FROM wiadomosci WHERE id = ?').get(lastInsertRowid)
  }

  /** Oznacza jako przeczytane wiadomości od "od" do "doKogo". Zwraca liczbę zmienionych. */
  oznaczPrzeczytane(doKogo, od) {
    return this.db.prepare('UPDATE wiadomosci SET przeczytano = ? WHERE do = ? AND od = ? AND przeczytano IS NULL').run(this.teraz(), doKogo, od).changes
  }

  /** { id_nadawcy: liczba nieprzeczytanych } */
  nieprzeczytane(osoba) {
    const wiersze = this.db.prepare('SELECT od, COUNT(*) AS n FROM wiadomosci WHERE do = ? AND przeczytano IS NULL GROUP BY od').all(osoba)
    return Object.fromEntries(wiersze.map((w) => [w.od, w.n]))
  }

  // ------------------------------------------------------------------ powiadomienia
  powiadom(osoba, { typ = 'info', tekst, dotyczy = null }) {
    const { lastInsertRowid } = this.db.prepare('INSERT INTO powiadomienia (osoba, typ, tekst, dotyczy, utworzono) VALUES (?, ?, ?, ?, ?)').run(osoba, typ, tekst, dotyczy, this.teraz())
    return this.db.prepare('SELECT * FROM powiadomienia WHERE id = ?').get(lastInsertRowid)
  }

  powiadomienia(osoba, limit = 60) {
    return this.db.prepare('SELECT * FROM powiadomienia WHERE osoba = ? ORDER BY id DESC LIMIT ?').all(osoba, limit)
  }

  oznaczPowiadomienia(osoba) {
    return this.db.prepare('UPDATE powiadomienia SET przeczytane = 1 WHERE osoba = ? AND przeczytane = 0').run(osoba).changes
  }

  // ------------------------------------------------------------------ zdalny pulpit
  poprosOPulpit(od, doKogo) {
    if (od === doKogo) throw new BladDanych('Nie można prosić o własny pulpit.')
    if (!this.pracownik(doKogo)) throw new BladDanych(`Nie ma pracownika: ${doKogo}`)
    const t = this.teraz()
    // nowa prośba zastępuje starą oczekującą
    this.db.prepare("UPDATE pulpit SET stan = 'zakonczono', zmieniono = ? WHERE od = ? AND do = ? AND stan = 'oczekuje'").run(t, od, doKogo)
    const { lastInsertRowid } = this.db.prepare('INSERT INTO pulpit (od, do, utworzono, zmieniono) VALUES (?, ?, ?, ?)').run(od, doKogo, t, t)
    return this.prosba(lastInsertRowid)
  }

  prosba(id) {
    return this.db.prepare('SELECT * FROM pulpit WHERE id = ?').get(id)
  }

  /** Prośby, w których osoba bierze udział (ostatnie 24 h). */
  prosbyOsoby(osoba) {
    return this.db.prepare('SELECT * FROM pulpit WHERE (od = ? OR do = ?) AND zmieniono > ? ORDER BY id').all(osoba, osoba, this.teraz() - DOBA)
  }

  zmienProsbe(id, stan) {
    if (!STANY_PULPITU.includes(stan) || stan === 'oczekuje') throw new BladDanych(`Nieznany stan: ${stan}`)
    this.db.prepare('UPDATE pulpit SET stan = ?, zmieniono = ? WHERE id = ?').run(stan, this.teraz(), id)
    return this.prosba(id)
  }

  // ------------------------------------------------------------------ spotkania
  _spotkanie(w) { return w ? { ...w, uczestnicy: JSON.parse(w.uczestnicy) } : null }

  zwolajSpotkanie(organizator, temat, uczestnicy) {
    temat = String(temat ?? '').trim() || 'Spotkanie'
    const lista = [...new Set([organizator, ...(uczestnicy ?? [])])].filter((id) => this.pracownik(id))
    const t = this.teraz()
    this.db.prepare('UPDATE spotkania SET koniec = ? WHERE koniec IS NULL').run(t)
    const { lastInsertRowid } = this.db.prepare('INSERT INTO spotkania (temat, organizator, uczestnicy, od) VALUES (?, ?, ?, ?)').run(temat, organizator, JSON.stringify(lista), t)
    return this.spotkanie(lastInsertRowid)
  }

  spotkanie(id) { return this._spotkanie(this.db.prepare('SELECT * FROM spotkania WHERE id = ?').get(id)) }

  trwajaceSpotkanie() { return this._spotkanie(this.db.prepare('SELECT * FROM spotkania WHERE koniec IS NULL ORDER BY id DESC LIMIT 1').get()) }

  zakonczSpotkanie(id) {
    this.db.prepare('UPDATE spotkania SET koniec = ? WHERE id = ? AND koniec IS NULL').run(this.teraz(), id)
    return this.spotkanie(id)
  }

  spotkaniaOd(od) {
    return this.db.prepare('SELECT * FROM spotkania WHERE od >= ? ORDER BY od').all(od).map((w) => this._spotkanie(w))
  }
}

/** Błąd w danych od klienta (serwer odpowiada wtedy 400 z tym komunikatem). */
export class BladDanych extends Error {}
