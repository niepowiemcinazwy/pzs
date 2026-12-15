# Team Environment – jak uruchomić

## Najprościej (bez instalowania niczego)

Odpal plik **`TeamEnvironment-0.4.1.exe`** (leży w folderze `projekt zespołowy`, obok repozytorium).
Pierwsze uruchomienie trwa kilka sekund dłużej, bo program się rozpakowuje.

## Z kodu (dla programistów)

Potrzebny jest Node.js **22** (backend używa wbudowanej bazy SQLite z `node:sqlite`).

```
cd app
npm install
npm start
```

`npm start` buduje front, uruchamia **backend** (http://localhost:3001) i okno aplikacji.
Najpierw pokaże się logowanie – konta (hasło dla wszystkich: `demo123`):

| Osoba | E-mail |
|---|---|
| Dawid Wawer | dawid.wawer@atlas-software.pl |
| Mateusz Sobczak | mateusz.sobczak@atlas-software.pl |
| Kamil Styn | kamil.styn@atlas-software.pl |

Albo dwuklik na **`Uruchom.bat`** w folderze `app` – sam zainstaluje zależności i uruchomi aplikację.

### Sam backend

```
cd app
npm run backend
```

- Port: `PORT=3001`, adres nasłuchu: `HOST=127.0.0.1` (na serwerze `HOST=0.0.0.0`), plik bazy: `BAZA=serwer/dane/team-environment.db`.
- Publiczny serwer: `PRODUKCJA=1` i `HASLO_STARTOWE=...` (poza repo). Bez hasła startowego pusta baza się nie utworzy.
- Baza tworzy się sama przy pierwszym starcie (3 konta, ich zadania i kilka wiadomości). Plik bazy nie trafia do gita.
- Żeby zacząć od czystej bazy: zatrzymaj backend i usuń folder `app/serwer/dane`.
- Front szuka backendu pod `http://localhost:3001`. Inny port na tym komputerze: dopisz `?api=http://localhost:port`
  do adresu strony (zapamiętuje się). Inny komputer albo serwer: zbuduj z `VITE_API=https://adres`, bo obce adresy w `?api=` są odrzucane.
- Bez backendu aplikacja startuje w **trybie demo** (dane przykładowe, nic się nie zapisuje) – tak działa np. wersja na GitHub Pages.
  `?demo` w adresie wymusza tryb demo.

### Sprawdzenie w dwie osoby na jednym komputerze

1. `npm run backend` w jednym terminalu.
2. `npm run dev` w drugim i otwórz http://localhost:5199 w dwóch przeglądarkach (np. Chrome i Chrome incognito).
3. Zaloguj się jako Dawid w jednej i jako Kamil w drugiej – wiadomości, zadania, prośby o pulpit i spotkania
   przechodzą między oknami na żywo.

Zbudowanie nowego pliku .exe: `npm run dist` (plik pojawi się w `app/release/`).

## Sterowanie

| Co | Jak |
|----|-----|
| Przybliżanie / oddalanie | kółko myszy – przybliża w miejsce, gdzie jest kursor |
| Przesuwanie po biurze | przeciągnij myszą |
| Pracownik | kliknij postać albo plakietkę nad głową – kamera się do niej przybliża i za nią podąża |
| Odznaczenie | kliknij obok / `Esc` / krzyżyk – kamera wraca do widoku całego biura |
| Dział | kliknij tabliczkę z nazwą działu, podłogę pokoju albo dział w lewym panelu |
| Serwer | kliknij szafę w serwerowni |
| Wyszukiwarka | `Ctrl + K` |
| Tryb prezentacji | `F10` (wyjście: `Esc`) |
| Cały widok biura | przycisk w prawym dolnym rogu |

## Co jest w aplikacji

- Biuro w izometrycznym pixel-arcie: Zarząd, Kierownictwo, Kadry i HR, Sala konferencyjna, Kuchnia, Marketing,
  Development, Quality Assurance, Infrastruktura i serwerownia.
- Zespół: Dawid, Mateusz i Kamil (role jak w prezentacji), każdy ma własny wygląd (fryzura, ubranie, dodatki).
- Postacie same chodzą po biurze: praca przy biurku, kawa, konsultacje, obchód działu, serwerownia, zgłaszanie błędów.
- Nad głową: imię i nazwisko, rola, dział, status i dymki z tym, co robią. Nad biurkami: zadanie i pasek postępu.
- Panel pracownika: status, czy jest w aplikacji firmowej, kiedy był widziany, co teraz robi, zadania, kontakt.
  Przyciski: **Zleć zadanie**, **Napisz**, **Poproś o zdalny pulpit**, **Śledź w biurze**.
- Panel działu: liczba osób, kto co robi (na żywo), zadania, obciążenie, cele, zadanie dla całego działu, spotkanie działu.
- Czat (dymek w górnym pasku), powiadomienia (dzwonek), zwoływanie spotkań w sali konferencyjnej,
  serwerownia z wykresami i alarmem przegrzania, dźwięki 8-bit, tryb prezentacji (F10).

## Dane i backend

W firmie są tylko trzy osoby z zespołu: **Dawid, Mateusz i Kamil**. Postacie dalej same chodzą po biurze
(kawa, konsultacje, serwerownia) – to animacja liczona lokalnie.

Z backendem (`app/serwer`) w bazie SQLite zapisują się:

- **konta i logowanie** – hasła jako skrót scrypt z solą, sesja to losowy token (w bazie tylko jego skrót), ważny 7 dni;
- **zadania** – zlecanie osobie albo całemu działowi, zmiana statusu (osoba, która je dostała, albo ta, która je zleciła),
  komentarze, usuwanie (tylko zlecający); każda zmiana od razu widać u wszystkich;
- **wiadomości** – czat 1:1 zapisany w bazie, nieprzeczytane, „pisze…”, „przeczytane”;
- **powiadomienia** – nowe zadanie, zmiana statusu, komentarz, prośba o pulpit, zaproszenie na spotkanie;
- **obecność** – kto jest w aplikacji (otwarte połączenie), wybrany status (dostępny / zajęty / na spotkaniu / zaraz wracam);
- **prośby o zdalny pulpit** – druga osoba dostaje okno „Akceptuj / Odrzuć” (samo połączenie WebRTC to PZS-14);
- **spotkania** – zwołane spotkanie widzą wszyscy (postacie idą do sali), uczestnicy dostają zaproszenie.

API (wszystko poza logowaniem wymaga nagłówka `Authorization: Bearer <token>`):

| Metoda i adres | Co robi |
|---|---|
| `GET /api/zdrowie` | czy backend działa |
| `POST /api/logowanie` | `{ email, haslo }` → `{ token, osoba }` |
| `POST /api/wyloguj` | usuwa sesję |
| `GET /api/ja`, `PATCH /api/ja` | moje dane, zmiana statusu `{ status }` |
| `PUT /api/ja/haslo` | `{ stare, nowe }` |
| `GET /api/pracownicy` | osoby z obecnością |
| `GET /api/zadania[?osoba=]`, `POST /api/zadania` | lista, nowe zadanie `{ osoba, tytul, opis, priorytet, termin }` |
| `GET/PATCH/DELETE /api/zadania/:klucz` | szczegóły z komentarzami, zmiana, usunięcie |
| `POST /api/zadania/:klucz/komentarze` | `{ tekst }` |
| `GET /api/wiadomosci[?z=]`, `POST /api/wiadomosci` | moje rozmowy, nowa wiadomość `{ do, tekst }` |
| `POST /api/wiadomosci/przeczytane`, `POST /api/pisze` | `{ z }`, `{ do, pisze }` |
| `GET /api/powiadomienia`, `POST /api/powiadomienia/przeczytane` | moje powiadomienia |
| `GET/POST /api/pulpit`, `PATCH /api/pulpit/:id` | prośby o pulpit, odpowiedź `{ stan }` |
| `GET/POST /api/spotkania`, `POST /api/spotkania/:id/koniec` | spotkania |
| `GET /api/zdarzenia?token=` | zdarzenia na żywo (Server-Sent Events) |

Testy backendu: `npm test` (plik `test/serwer.test.js`, serwer z bazą w pamięci).

## Struktura kodu

```
app/
  electron/main.cjs        okno aplikacji (Electron)
  src/main.js              start i główna pętla
  src/engine2d/            silnik 2D: izometria, kamera, plan biura, podłogi i ściany, bryły, postacie, ruch
  src/ui/                  interfejs: pasek, panele, czat, okna, plakietki, ikony, dźwięki, tryb prezentacji
  src/dane/                dane startowe, warstwa API (api.js) i połączenie z backendem (serwer.js)
  serwer/                  backend: start.js (uruchomienie), app.js (REST + zdarzenia), baza.js (SQLite), hasla.js
  public/sprites/          sprite'y mebli (licencje: public/sprites/LICENCJE.txt)
  narzedzia/               skrypt przygotowujący sprite'y
```

## Grafika

- Meble: darmowa paczka „Isometric pixel bedroom” (Sweeetpotatoo, itch.io) + kilka elementów z arkusza projektu
  Playground (lekko przerobione).
- Ściany, podłogi, okna, szafy serwerowe, stół, kuchnia, kanapy, krzesła biurowe, postacie i ikony są rysowane w kodzie.
- Szczegóły: `public/sprites/LICENCJE.txt`.
