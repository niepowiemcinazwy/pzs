// Strona logowania (PZS-6): formularz -> zaloguj() -> sesja -> przejście do „Moje zadania” (albo do biura).
// Gdy działa backend (PZS-87), konto i hasło sprawdza serwer; bez backendu – konto demo (tryb demo).
import './strona.css'
import '@fontsource/pixelify-sans/400.css'
import '@fontsource/pixelify-sans/700.css'
import '@fontsource/pixelify-sans/latin-ext-400.css'
import '@fontsource/pixelify-sans/latin-ext-700.css'
import '@fontsource/tiny5/400.css'
import '@fontsource/tiny5/latin-ext-400.css'
import { zaloguj, zalogujNaSerwerze, zapiszSesje, emailPracownika, PO_ZALOGOWANIU } from './dane/konta.js'
import { PRACOWNICY, FIRMA } from './dane/przykladowe.js'
import { adresSerwera, dostepny } from './dane/serwer.js'
import { portret } from './engine2d/postacie.js'

const formularz = document.getElementById('logowanie')
const blad = document.getElementById('blad')
const przycisk = formularz.querySelector('button')
const stanSerwera = document.getElementById('serwer')
const podpowiedz = document.querySelector('.podpowiedz')

document.getElementById('firma').textContent = FIRMA.nazwa

// ?dalej=index.html – biuro odsyła tu niezalogowanych; wracamy tylko na znane strony
const DOZWOLONE = ['index.html', PO_ZALOGOWANIU]
const dalej = new URLSearchParams(location.search).get('dalej')
const cel = DOZWOLONE.includes(dalej) ? dalej : PO_ZALOGOWANIU

// szybki wybór konta: kliknięcie wpisuje e-mail i przenosi do hasła
const konta = document.getElementById('konta')
for (const p of PRACOWNICY) {
  const kafelek = document.createElement('button')
  kafelek.type = 'button'
  kafelek.className = 'lg-konto'
  kafelek.setAttribute('role', 'listitem')
  kafelek.style.setProperty('--kolor', p.wyglad?.kolorGory || '#9c8468')
  const img = document.createElement('img')
  img.alt = ''
  try { img.src = portret(p.id, p.wyglad) } catch { img.hidden = true }
  const imie = document.createElement('span')
  imie.textContent = p.imie
  const rola = document.createElement('small')
  rola.textContent = p.rola.split('/')[0].trim()
  kafelek.append(img, imie, rola)
  kafelek.addEventListener('click', () => {
    konta.querySelectorAll('.wybrane').forEach((el) => el.classList.remove('wybrane'))
    kafelek.classList.add('wybrane')
    formularz.email.value = emailPracownika(p)
    blad.textContent = ''
    formularz.haslo.focus()
  })
  konta.append(kafelek)
}

const czySerwer = dostepny()
czySerwer.then((ok) => {
  stanSerwera.classList.add(ok ? 'ok' : 'demo')
  stanSerwera.lastElementChild.textContent = ok ? 'Serwer połączony' : 'Brak serwera – tryb demo'
  // na publicznym serwerze konta mają własne hasła, więc podpowiedź z hasłem demo znika
  const lokalnie = ['localhost', '127.0.0.1'].includes(new URL(adresSerwera()).hostname)
  podpowiedz.hidden = ok && !lokalnie
})

formularz.addEventListener('submit', async (e) => {
  e.preventDefault()
  blad.textContent = ''
  przycisk.disabled = true
  przycisk.textContent = 'Loguję…'
  const wynik = (await czySerwer)
    ? await zalogujNaSerwerze(formularz.email.value, formularz.haslo.value)
    : await zaloguj(formularz.email.value, formularz.haslo.value)
  przycisk.disabled = false
  przycisk.textContent = 'Zaloguj'
  if (!wynik.ok) {
    blad.textContent = wynik.blad
    formularz.haslo.value = ''
    formularz.haslo.focus()
    return
  }
  zapiszSesje(sessionStorage, wynik.konto)
  location.href = cel
})
