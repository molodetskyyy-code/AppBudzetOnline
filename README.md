# Mój Budżet

Mobilna aplikacja budżetowa z kartami, podkopertami i raportem PDF.

## Sprawdzenie na laptopie

1. Rozpakuj ZIP do jednego folderu. Otwórz w nim `index.html` w aktualnym Chrome, Edge, Firefox lub Safari.
2. Jeśli masz osobny plik `uklad-kopert.json`, wybierz **Wczytaj układ** na pustym pulpicie. Zobaczysz nazwy i hierarchię kopert z wersji desktopowej. Kwoty zaczną od zera.
3. Kliknij kartę koperty, żeby ją edytować, dodać podkopertę albo zapisać operację. Na pulpicie przycisk **Raport PDF** pobiera raport.

Dane zapisują się w tej przeglądarce pod adresem, z którego otwierasz aplikację. Przed przeniesieniem budżetu z laptopa na telefon wybierz **Ustawienia → Pobierz kopię**. Na telefonie wczytaj ten plik przez **Ustawienia → Importuj plik**. Nowy miesiąc zachowuje układ kopert i zeruje kwoty oraz operacje po potwierdzeniu.

## GitHub Pages

1. Utwórz repozytorium i dodaj zawartość rozpakowanego folderu tak, żeby `index.html` znajdował się w katalogu głównym. Plik `.nojekyll` też należy do projektu.
2. Wejdź w **Settings → Pages**, wybierz **Deploy from a branch**, gałąź `main` i katalog `/(root)`.
3. Otwórz adres GitHub Pages na telefonie po zakończeniu publikacji. W Safari na iPhonie wybierz **Udostępnij → Do ekranu początkowego**. W Chrome na Androidzie wybierz **Zainstaluj aplikację** lub **Dodaj do ekranu głównego**. Po pierwszym pełnym załadowaniu aplikacja działa też offline.

Plik `uklad-kopert.json`, kopie budżetu i raporty trzymaj poza repozytorium. GitHub Pages udostępnia publicznie pliki strony. Wpisy wprowadzone do aplikacji zapisują się lokalnie w przeglądarce.

[Instrukcja publikacji GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
