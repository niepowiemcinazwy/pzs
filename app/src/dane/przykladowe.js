// DANE STARTOWE.
// Bez backendu aplikacja działa na tych danych (tryb demo). Z backendem (app/serwer) osoby, zadania i wiadomości
// przychodzą z bazy, a stąd brany jest tylko wygląd postaci, ich biurka i opisy działów.
// W firmie są tylko trzy osoby z zespołu projektu: Dawid, Mateusz i Kamil.

export const FIRMA = {
  nazwa: 'Atlas Software sp. z o.o.',
  miasto: 'Gdańsk',
}

/** Zalogowany użytkownik aplikacji (później z logowania). */
export const ZALOGOWANY_ID = 'dawid'

export const DZIALY = [
  {
    id: 'zarzad', nazwa: 'Zarząd', kolor: '#ff7a45', ikona: '★',
    opis: 'Strategia firmy, budżet, priorytety produktu i kontakt z klientami kluczowymi.',
    kierownik: 'dawid',
    cele: ['Zamknięcie budżetu na Q4', 'Plan rozwoju produktu na 2027', 'Rekrutacja 3 osób do Development'],
  },
  {
    id: 'kierownictwo', nazwa: 'Kierownictwo', kolor: '#ffc145', ikona: '◆',
    opis: 'Planowanie projektów, harmonogramy, koordynacja działów i raporty dla zarządu.',
    kierownik: null,
    cele: ['Harmonogram sprintów do końca roku', 'Raport z realizacji projektów za wrzesień'],
  },
  {
    id: 'hr', nazwa: 'Kadry i HR', kolor: '#3ddc84', ikona: '♥',
    opis: 'Rekrutacja, onboarding nowych osób, urlopy, szkolenia i sprawy kadrowe.',
    kierownik: null,
    cele: ['Onboarding 2 nowych osób', 'Plan szkoleń na listopad'],
  },
  {
    id: 'marketing', nazwa: 'Marketing', kolor: '#b48cff', ikona: '✦',
    opis: 'Kampanie, social media, materiały graficzne i strona internetowa firmy.',
    kierownik: null,
    cele: ['Kampania jesienna w social media', 'Nowa strona produktu', 'Materiały na targi IT'],
  },
  {
    id: 'dev', nazwa: 'Development', kolor: '#2ec4b6', ikona: '⌘',
    opis: 'Programowanie aplikacji: frontend, backend, API i aplikacja mobilna.',
    kierownik: null,
    cele: ['Sprint 14: moduł zleceń', 'Migracja API do wersji 2', 'Poprawki wydajności widoku 3D'],
  },
  {
    id: 'qa', nazwa: 'Quality Assurance', kolor: '#6fd3ff', ikona: '✓',
    opis: 'Testy manualne i automatyczne, scenariusze testowe, weryfikacja przed wdrożeniem.',
    kierownik: 'kamil',
    cele: ['Scenariusze testów dla modułu zleceń', 'Automatyzacja testów logowania'],
  },
  {
    id: 'infra', nazwa: 'Infrastruktura i serwerownia', kolor: '#5ab8ff', ikona: '▤',
    opis: 'Serwery, sieć, kopie zapasowe, pipeline CI/CD i wdrożenia na środowiska.',
    kierownik: 'mateusz',
    cele: ['Konfiguracja serwera deweloperskiego (VPS)', 'Pipeline CI/CD', 'Monitoring szaf serwerowych'],
  },
]

/** Pomieszczenia wspólne (nie są działami, ale też da się je kliknąć). */
export const POMIESZCZENIA = {
  sala: {
    nazwa: 'Sala konferencyjna', opis: 'Sala na 8 osób z ekranem. Tu odbywają się spotkania zwołane z aplikacji.',
    rezerwacje: [
      { godz: '09:30', tytul: 'Daily zespołu Development' },
      { godz: '11:00', tytul: 'Przegląd sprintu 14' },
      { godz: '14:00', tytul: 'Spotkanie z klientem: Nordbud' },
      { godz: '16:30', tytul: 'Retrospektywa' },
    ],
  },
  kuchnia: {
    nazwa: 'Kuchnia', opis: 'Ekspres do kawy, lodówka i stolik. Najpopularniejsze miejsce w biurze.',
    rezerwacje: [],
  },
}

/** Pracownicy. wyglad = jak rysowana jest postać (pixel-art), stanowisko = id biurka z planu biura. */
export const PRACOWNICY = [
  { id: 'dawid', imie: 'Dawid', nazwisko: 'Wawer', rola: 'Lider zespołu / Product Owner / DevOps', dzial: 'zarzad', stanowisko: 'z1', wyglad: { skora: '#e8b48c', wlosy: '#6b3f22', fryzura: 'krotkie', gora: 'garnitur', kolorGory: '#2b3550', krawat: '#ff7a45', kolorDolu: '#232838' }, zespolProjektu: true },
  { id: 'kamil', imie: 'Kamil', nazwisko: 'Styn', rola: 'Quality Assurance / Infrastruktura', dzial: 'qa', stanowisko: 'qn0', wyglad: { skora: '#e8b48c', wlosy: '#2a2018', fryzura: 'grzywka', gora: 'koszula', kolorGory: '#4aa3d9', okulary: true, kolorDolu: '#2a3040' }, zespolProjektu: true },
  { id: 'mateusz', imie: 'Mateusz', nazwisko: 'Sobczak', rola: 'Quality Assurance / Infrastruktura', dzial: 'infra', stanowisko: 'i1', wyglad: { skora: '#e2a982', wlosy: '#1c1714', fryzura: 'krotkie', gora: 'bluza', kolorGory: '#3b5bdb', sluchawki: true, kolorDolu: '#252a36' }, zespolProjektu: true },
]

/** Teksty w dymkach nad głową podczas pracy (zależnie od działu). */
export const DYMKI_PRACY = {
  zarzad: ['Przegląd budżetu', 'Planowanie Q4', 'Mail do klienta', 'Priorytety backlogu', 'Akceptacja faktur'],
  kierownictwo: ['Harmonogram sprintu', 'Raport tygodniowy', 'Aktualizacja Jiry', 'Planowanie zasobów'],
  hr: ['Rozmowa rekrutacyjna', 'Wnioski urlopowe', 'Onboarding', 'Plan szkoleń'],
  marketing: ['Projekt banera', 'Post na LinkedIn', 'Analiza kampanii', 'Tekst na stronę'],
  dev: ['Kompiluje…', 'Code review', 'Poprawia buga', 'Pisze testy', 'Merge do main', 'Refaktoryzacja'],
  qa: ['Testuje logowanie', 'Zgłasza błąd', 'Scenariusz testowy', 'Testy regresji', 'Weryfikacja poprawki'],
  infra: ['Monitoring serwerów', 'Konfiguracja CI/CD', 'Kopia zapasowa', 'Aktualizacja systemu', 'Logi serwera'],
}

/** Zadania (format jak w Jirze). status: do_zrobienia | w_trakcie | do_review | zrobione */
export const ZADANIA = [
  { klucz: 'SCRUM-1', tytul: 'Widok firmy jako biuro 3D z działami', osoba: 'dawid', status: 'w_trakcie', postep: 70, priorytet: 'wysoki', termin: '2026-11-06' },
  { klucz: 'SCRUM-2', tytul: 'Zlecanie zadania pracownikowi z widoku biura', osoba: 'dawid', status: 'do_zrobienia', postep: 0, priorytet: 'wysoki', termin: '2026-11-20' },
  { klucz: 'SCRUM-3', tytul: 'Wiadomości prywatne i zdalny pulpit z widoku biura', osoba: 'dawid', status: 'do_zrobienia', postep: 0, priorytet: 'średni', termin: '2026-12-04' },
  { klucz: 'SCRUM-8', tytul: 'Przegląd backlogu przed sprintem 15', osoba: 'dawid', status: 'w_trakcie', postep: 40, priorytet: 'średni', termin: '2026-10-24' },
  { klucz: 'SCRUM-12', tytul: 'Konfiguracja serwera deweloperskiego (VPS)', osoba: 'mateusz', status: 'w_trakcie', postep: 60, priorytet: 'wysoki', termin: '2026-10-30' },
  { klucz: 'SCRUM-13', tytul: 'Pipeline CI/CD: build i testy przy każdym pushu', osoba: 'mateusz', status: 'do_zrobienia', postep: 0, priorytet: 'wysoki', termin: '2026-11-06' },
  { klucz: 'SCRUM-14', tytul: 'Klucze SSH dla całego zespołu', osoba: 'mateusz', status: 'zrobione', postep: 100, priorytet: 'średni', termin: '2026-10-17' },
  { klucz: 'SCRUM-15', tytul: 'Scenariusze testów modułu zleceń', osoba: 'kamil', status: 'w_trakcie', postep: 45, priorytet: 'wysoki', termin: '2026-10-31' },
  { klucz: 'SCRUM-16', tytul: 'Plan testów przed wdrożeniem sprintu 14', osoba: 'kamil', status: 'do_review', postep: 90, priorytet: 'średni', termin: '2026-10-23' },
  { klucz: 'SCRUM-17', tytul: 'Testy regresji widoku biura', osoba: 'kamil', status: 'do_zrobienia', postep: 0, priorytet: 'niski', termin: '2026-11-13' },
]

/** Historia czatu: id rozmówcy -> wiadomości (od: 'ja' lub id). */
export const CZAT = {
  mateusz: [
    { od: 'mateusz', tekst: 'Serwer deweloperski stoi, dorzucam jeszcze klucze SSH Kamila.', czas: '08:42' },
    { od: 'ja', tekst: 'Super, daj znać jak będzie CI/CD.', czas: '08:45' },
    { od: 'mateusz', tekst: 'Jasne, pipeline będzie do końca tygodnia.', czas: '08:47' },
  ],
  kamil: [
    { od: 'ja', tekst: 'Wrzucisz scenariusze testów do Jiry?', czas: '08:58' },
    { od: 'kamil', tekst: 'Scenariusze do modułu zleceń są już w Jirze (SCRUM-15).', czas: '09:10' },
  ],
}

/** Serwery w szafach (dane do panelu serwerowni). */
export const SERWERY = {
  'srv-01': { nazwa: 'srv-01', rola: 'Aplikacja (produkcja)', ip: '10.0.1.11', system: 'Ubuntu 24.04 LTS' },
  'srv-02': { nazwa: 'srv-02', rola: 'Aplikacja (produkcja)', ip: '10.0.1.12', system: 'Ubuntu 24.04 LTS' },
  'srv-03': { nazwa: 'srv-03', rola: 'Baza danych PostgreSQL', ip: '10.0.1.21', system: 'Ubuntu 24.04 LTS' },
  'srv-04': { nazwa: 'srv-04', rola: 'Baza danych (replika)', ip: '10.0.1.22', system: 'Ubuntu 24.04 LTS' },
  'srv-05': { nazwa: 'srv-05', rola: 'CI/CD (runner)', ip: '10.0.2.10', system: 'Ubuntu 22.04 LTS' },
  'srv-06': { nazwa: 'srv-06', rola: 'Serwer deweloperski', ip: '10.0.2.20', system: 'Ubuntu 24.04 LTS' },
  'srv-07': { nazwa: 'srv-07', rola: 'Kopie zapasowe', ip: '10.0.3.5', system: 'Debian 12' },
  'srv-08': { nazwa: 'srv-08', rola: 'Pliki i dokumenty', ip: '10.0.3.6', system: 'Debian 12' },
  'srv-09': { nazwa: 'srv-09', rola: 'Poczta', ip: '10.0.4.2', system: 'Ubuntu 22.04 LTS' },
  'srv-10': { nazwa: 'srv-10', rola: 'Monitoring', ip: '10.0.4.8', system: 'Ubuntu 24.04 LTS' },
  'srv-11': { nazwa: 'srv-11', rola: 'Zdalne pulpity (gateway)', ip: '10.0.5.1', system: 'Windows Server 2022' },
  'srv-12': { nazwa: 'srv-12', rola: 'Zapasowy', ip: '10.0.5.9', system: 'Ubuntu 24.04 LTS' },
}
