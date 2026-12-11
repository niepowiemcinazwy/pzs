// Strona logowania (PZS-6): formularz -> zaloguj() -> sesja -> przejście do „Moje zadania” (albo do biura).
// Gdy działa backend (PZS-87), konto i hasło sprawdza serwer; bez backendu – konto demo (tryb demo).
import './strona.css'
import '@fontsource/pixelify-sans/400.css'
import '@fontsource/pixelify-sans/700.css'
import '@fontsource/pixelify-sans/latin-ext-400.css'
import '@fontsource/pixelify-sans/latin-ext-700.css'
import '@fontsource/tiny5/400.css'
import '@fontsource/tiny5/latin-ext-400.css'
import { zaloguj, zalogujNaSerwerze, zapiszSesje, PO_ZALOGOWANIU } from './dane/konta.js'
import { dostepny } from './dane/serwer.js'

const formularz = document.getElementById('logowanie')
const blad = document.getElementById('blad')
const podpowiedz = document.querySelector('.podpowiedz')

// ?dalej=index.html – biuro odsyła tu niezalogowanych; wracamy tylko na znane strony
const DOZWOLONE = ['index.html', PO_ZALOGOWANIU]
const dalej = new URLSearchParams(location.search).get('dalej')
const cel = DOZWOLONE.includes(dalej) ? dalej : PO_ZALOGOWANIU

const czySerwer = dostepny()
czySerwer.then((ok) => {
  if (podpowiedz) podpowiedz.textContent += ok ? ' (serwer: połączono)' : ' (serwer nie działa – tryb demo)'
})

formularz.addEventListener('submit', async (e) => {
  e.preventDefault()
  blad.textContent = ''
  const przycisk = formularz.querySelector('button')
  przycisk.disabled = true
  const wynik = (await czySerwer)
    ? await zalogujNaSerwerze(formularz.email.value, formularz.haslo.value)
    : await zaloguj(formularz.email.value, formularz.haslo.value)
  przycisk.disabled = false
  if (!wynik.ok) {
    blad.textContent = wynik.blad
    formularz.haslo.value = ''
    formularz.haslo.focus()
    return
  }
  zapiszSesje(sessionStorage, wynik.konto)
  location.href = cel
})
