# Program Manhattan – kasa, wspólnicy, umowy

Program Spółki Kupieckiej „Manhattan”: **Raport kasowy (RapKas)** i **Księga udziałów** w jednym.

- Strona programu: https://mwardawa-star.github.io/manhattan/
- **Dane są tylko na Dysku Google właściciela**, w folderze „Manhattan – dane programu”. W tym repozytorium jest wyłącznie kod programu, bez żadnych danych wspólników ani kasy.

## Jak to działa

1. Otwierasz stronę programu (na laptopie w Edge/Chrome albo na iPhonie: Safari → Udostępnij → „Do ekranu początkowego”).
2. **Zaloguj kontem Google.** Program dostaje uprawnienie `drive.file`, czyli widzi wyłącznie pliki, które sam utworzył. Reszta Twojego Dysku jest dla niego niewidoczna.
3. Potem program pyta o **hasło do programu** (użytkownicy z Ustawień, tak jak w wersji na MEGA).

Bazy to te same pliki SQLite co wcześniej: `Księga udziałów/ksiega.sqlite` i `RapKas/rapkas.sqlite`. Na Dysku leżą też:
- `kopie`: kopie zapasowe przy każdym otwarciu,
- `RapKas/Faktury`: PDF-y faktur dodane przyciskiem „Dodaj pliki PDF…”,
- `Archiwum/RRRR-MM-DD`: archiwum tygodniowe (Excel, CSV, kopie baz).

**Archiwum na laptopie:** w nagłówku kliknij „📁 ustaw archiwum na laptopie” i wskaż folder `D:\Archiwum\Manhattan`. Od tej pory przy każdym otwarciu programu na laptopie (Edge/Chrome) brakujące archiwa z Dysku Google dokopiowują się do tego folderu. Dotyczy to też archiwów zrobionych na telefonie. Gdy przeglądarka poprosi o ponowną zgodę, w nagłówku pojawi się „📁 zapisz archiwum na laptopie”: wystarczy kliknąć.

**Ochrona przed nadpisaniem:** jeśli w czasie pracy dane zmieni inne urządzenie, program wstrzyma zapis i poprosi o odświeżenie (F5). Nic nie zostanie nadpisane.

## Pierwsze uruchomienie (przeniesienie danych z MEGA)

Na laptopie, w Edge albo Chrome: zaloguj się kontem Google, kliknij **„Przenieś dane z laptopa na Dysk Google”** i wskaż folder `D:\MegaSync\Manhattan\Dokumenty`. Program skopiuje obie bazy, plik dla Worda i faktury PDF. W folderze `Program Manhattan` na MEGA zostawi plik „DANE PRZENIESIONE NA DYSK GOOGLE.txt”. Od tej chwili nie używaj już starej wersji z MEGA.

## Podpis na raporcie kasowym (od 5.12.2026)

Ustawienia → **Kasa i nominały** → „Mój podpis” → **Wgraj podpis…** (PNG lub JPG). Program sam usuwa jasne tło, przycina obraz i zapisuje go w bazie kasy (`rapkas.sqlite`, tabela `ustawienia`, klucze `podpis_img` i `podpis_raport`), czyli na Dysku Google. Obraz podpisu nie trafia do tego repozytorium. Na ekranie raportu kasowego obok przycisku drukowania jest pole „z moim podpisem”. Gdy jest zaznaczone, podpis drukuje się w polu „sporządził”.

## Formularz „Raport dobowy” dla wiceprezesa (od 6.12.2026)

Strona na iPhone'a: **https://mwardawa-star.github.io/manhattan/raport.html** (Safari → Udostępnij → „Do ekranu początkowego”, ikona „Raport dobowy”).

- Logowanie tym samym kontem Google co program. Formularz **nie zmienia bazy kasy**: tylko ją odczytuje (nominały, numery RFD) i zapisuje plik `RFD <nr>.json` w folderze `RapKas/Z telefonu` na Dysku Google.
- **Zdjęcie raportu dobowego jest obowiązkowe.** Telefon zamienia je w czarno-biały „skan” (progowanie adaptacyjne jak w programach do skanowania: papier biały, druk czarny, bez cieni) i zapisuje jako **PDF** w archiwum dla kontroli skarbowej: `RapKas/Raporty dobowe – skany/<rok>/RFD <nr> z <RRRR-MM-DD>.pdf` (data raportu, nie dzień wysłania). Obraz ma maks. 2000 px dłuższego boku, strona PDF – rozmiar skanu przy 200 dpi. Zostaje w archiwum także po zatwierdzeniu; przy odrzuceniu raportu idzie do kosza razem z nim.
- Wiceprezes wpisuje datę, numer raportu dobowego (podpowiada się następny), kwotę z raportu i nominały (banknoty i monety osobno, przyciski −/+). Na dole widać na bieżąco: zgadza się / brakuje / nadwyżka. Numer, który już jest w kasie, jest odrzucany. Wpisane dane zostają w formularzu, nawet gdy zamknie aplikację przed wysłaniem.
- Po wysłaniu przycisk **„Wyślij SMS do prezesa”** otwiera Wiadomości z gotowym tekstem. Numer telefonu ustawia się w programie: Ustawienia → „Telefon do SMS z formularza „Raport dobowy”” (zapisany w bazie kasy, nie w tym repozytorium).
- W programie, na ekranie Raport kasowy, pojawia się pasek **„📱 Raporty dobowe z telefonu do zatwierdzenia”**. „Wpisz do kasy” otwiera zwykły formularz RFD z danymi z telefonu (można poprawić), przy raporcie jest link do zdjęcia, a po zapisaniu plik trafia do `Z telefonu/zatwierdzone`. „Odrzuć” przenosi plik do kosza Dysku Google.
- Logowanie z formularza wraca przez stronę główną programu (to jedyny adres zarejestrowany w Google Cloud), która od razu odsyła z powrotem do formularza (`dysk.js`, `manhattan_wroc`).

### Raport miesięczny (RFM) – zakładka w tym samym formularzu (od 8.12.2026)

- Druga zakładka **„Raport miesięczny”**: miesiąc (domyślnie poprzedni), kwota z raportu miesięcznego, obowiązkowe zdjęcie – bez nominałów i bez zatwierdzania.
- Skan (ta sama obróbka co raporty dobowe) idzie do `RapKas/Raporty miesięczne – skany/<rok>/RFM - <rok> - <MM>.pdf`, obok plik `.json` z kwotą i wynikiem sprawdzenia. Ponowne wysłanie za ten sam miesiąc zastępuje poprzednie (po pytaniu).
- **Sprawdzenie:** formularz sumuje raporty dobowe z dat tego miesiąca (zatwierdzone w kasie + czekające z telefonu), porównuje z kwotą RFM i wypisuje **brakujące numery RFD** w ciągu (licząc od ostatniego numeru z poprzedniego miesiąca).
- Na zakładce dobowej, dopóki nie wysłano RFM za poprzedni miesiąc, wisi przypomnienie „Nie wysłano jeszcze raportu miesięcznego za …”.
- W programie, na ekranie Raport kasowy danego miesiąca: karta „📅 Raport miesięczny RFM - rok - MM” z kwotą, sumą RFD w kasie (liczoną na bieżąco), różnicą, brakującymi numerami i linkiem do skanu. Dla minionego miesiąca bez RFM – szara informacja.

### Przyciski „📂 Raporty dobowe / 📂 Raporty miesięczne” (od 10.12.2026)

Na ekranie Raport kasowy, obok wyboru miesiąca. Otwierają w nowej karcie (na iPhonie – w aplikacji Dysk Google, jeśli jest zainstalowana) główny folder skanów na Dysku Google konta programu: `RapKas/Raporty dobowe – skany` albo `RapKas/Raporty miesięczne – skany`. W środku są podfoldery lat, więc przycisk nie wymaga zmian, gdy przybywa lat i plików. Folder jest tworzony przy pierwszym kliknięciu, jeśli jeszcze go nie ma. Widoczne tylko w wersji na Dysku Google.

## Wygląd programu (od 12.2026)

- **Menu boczne z działami**, każdy w swoim kolorze: Kasa (złoty), Wspólnicy i lokale (niebieski), Woda (turkusowy), Dokumenty (fioletowy), Ustawienia (szary). Kolor działu mają też jego przyciski, zakładki i nagłówek, więc od razu widać, gdzie się jest.
- **Nagłówek działu** u góry strony: nazwa, jedno zdanie opisu i zakładki z widokami tego działu (przyklejony przy przewijaniu).
- **Ekran Start** (program otwiera się na nim; wraca się klikając logo albo „Start”): najczęstsze czynności i wszystkie działy z krótkim opisem każdego widoku.
- **Raport kasowy:** przyciski dodawania podzielone na grupy „Przychód” i „Rozchód”, wyróżniony kafelek „Stan kasy”.
- **Zaznaczony wiersz:** kliknięcie wiersza tabeli zaznacza go na stałe (kolor działu i pasek z lewej) – zostaje po Alt+Tab, po przeliczeniu tabeli i po powrocie do widoku. Najechanie myszą daje tylko lekkie podświetlenie.
- Na węższym ekranie menu zwija się do ikon, na telefonie przechodzi na dół ekranu (jak w aplikacjach na iPhone'a).
- Definicja działów, ich opisów i ikon: `SEKCJE` i `IKONY` w `index.html`; kolory: CSS `body[data-sekcja=…]` w części „NOWY WYGLĄD”. Wydruki (raporty, KP/KW, umowy, pisma) się nie zmieniły.

## Numeracja dokumentów i kasy fiskalne (od 14.12.2026)

- **KP i KW** numerują się od 1 w każdym roku. Rok wynika z **daty dokumentu**, więc zaległe KP z grudnia wpisane w styczniu dostaje kolejny numer grudniowy. Ręczne numery typu „123/1” działają jak dotąd.
- **Raporty dobowe (RFD)** numerują się dalej przez lata, ale **osobno dla każdej kasy fiskalnej**. Ustawienia → Kasa i nominały → „Kasy fiskalne”: numer unikatowy kasy, data jej pierwszego raportu, pojemność pamięci. Po wymianie kasy kliknij „+ Nowa kasa (po wymianie)”. Od tej daty numeracja RFD zaczyna się od 1 i nie zderza się z numerami starej kasy (kontrola duplikatów, podpowiedź następnego numeru, brakujące numery w karcie RFM, formularz na telefonie). Lista jest w bazie kasy: tabela `ustawienia`, klucz `kasy_fiskalne` (JSON). Bez wpisu program przyjmuje jedną kasę EAP 2001208420.
- Przy wpisywaniu RFD program ostrzega, gdy w numeracji jest dziura albo numer jest wcześniejszy niż ostatni.
- **Licznik pamięci kasy** na ekranie Raport kasowy (bieżący miesiąc): ostatni RFD, ile zostało do 1830 (minimum z przepisów, liczba orientacyjna) i na ile wystarczy przy obecnym tempie. Od 90% albo poniżej 6 miesięcy karta robi się czerwona.
- Skany raportów mają w nazwie datę raportu (`RFD <nr> z <data>.pdf`), więc pliki nowej kasy nie nadpiszą starych.
- Ekran startowy na iPhonie: karta ma stałe miejsce na napisy i pokazuje się dopiero wtedy, gdy program nie przechodzi do logowania Google. Wcześniej przy tym przejściu iPhone na chwilę pokazywał pasek Safari i karta skakała.

## Woda – rozliczenie wody i ścieków (od 12.2026)

Sekcja „💧 Woda”, kod w `woda.js`. Dane w `ksiega.sqlite`: tabele `woda_liczniki`, `woda_odczyty`, `woda_stany`, `woda_rozliczenia`, `woda_pozycje` (program zakłada je sam). W repozytorium nie ma żadnych odczytów ani nazwisk.

- **Odczyty liczników:** wpisane ręcznie, zatwierdzone z telefonu albo wczytane z arkusza Excel (zakładka „liczniki”, kolumny „stan na: data”). Stany i zużycie mają 3 miejsca po przecinku (jak na liczniku). Zużycie liczy się od ostatniego znanego stanu. Wymiana licznika ma osobne pola: stary na koniec, nowy na początku.
- **Rozliczenia:** faktura Wodociągów z PDF (numer, okres, m³, netto). Stawka = netto ÷ m³. Wodę wspólną płacą kioski z jedynką: albo zużycie z liczników wspólnych (Socjal + Obwoźny), albo faktura minus kioski. Na ekranie zawsze widać różnicę do faktury.
- **Liczniki:** przy każdym kiosku „Ma licznik” (bez licznika = tylko woda wspólna, nie ma go w odczycie), „Płaci za wodę wspólną” i „Rozliczany” (odznaczony = bez odczytu, wody wspólnej i faktury). Arkusz do wczytania może mieć kolumny „ma licznik” i „rozliczany”.
- **Pozycje faktury:** 1. woda wspólna (1 szt. × kwota), 2. zużycie (m³ × stawka w pełnych groszach). Okresy z bufora łączą się z bieżącym przy tej samej kwocie lub stawce, przy innej są osobną pozycją.
- **Bufor:** kiosk dostaje fakturę dopiero, gdy bieżący okres razem z tym, co czeka, przekroczy limit netto (domyślnie 20 zł, zakładka Liczniki; `ustawienia.woda_limit`). Mniejsza kwota, po stawce ze swojego okresu, czeka na następne rozliczenie. Decyzję można zmienić ptaszkiem.
- **Kioski jednego właściciela (od 21.12.2026):** płatnikiem jest cesjonariusz kiosku, a bez cesji – właściciel/najemca z „Kioski i pomieszczenia”. Kioski tego samego płatnika (ta sama osoba/firma z „Osoby i firmy”) dostają jedną fakturę z pozycjami „Kiosk N: …”, a próg bufora liczy się od sumy wszystkich jego kiosków. Grupy liczą się na bieżąco z Kiosków – zmiana właściciela lub cesja od razu je zmienia. Przycisk „Przelicz bufor” ustawia ptaszki od nowa (np. w zapisanym rozliczeniu).
- **Pozycje wspólnej faktury** sumują się: woda wspólna – liczba sztuk przy tej samej kwocie (np. 3 szt. × 7,03 i 2 szt. × 5,50 z bufora), zużycie – m³ przy tej samej stawce. W rozliczeniu ramka „Jedna faktura” przy pierwszym kiosku grupy, na liście do faktur i w Excelu – pozycje zsumowane.
- **Woda wspólna:** z liczników, faktura minus kioski albo stała kwota na kiosk.
- **Arkusz do wczytania** może mieć zakładkę „rozliczenie” (pole | wartość: odczyt, faktura, data_faktury, okres_od, okres_do, m3, netto, kwota_wspolna) – wtedy od razu powstaje rozliczenie.
- **Telefon:** zakładka „💧 Woda” w `raport.html`. Czyta `Woda/liczniki.json` (zapisuje go program po otwarciu sekcji Woda), wysyła `Woda/Z telefonu/Woda <data>.json` do zatwierdzenia. PDF-y faktur: `Woda/Faktury`.

## Zapomniane hasło do programu

Inny użytkownik może nadać nowe hasło w Ustawieniach. Jeśli nikt nie pamięta hasła, trzeba usunąć wpis `uzytkownicy` z tabeli `ustawienia` w pliku `ksiega.sqlite` na Dysku Google, np. z pomocą Claude. Program otworzy się wtedy bez hasła (logowanie Google zostaje).

## Budowa techniczna

- `index.html` powstaje z lokalnego `Manhattan.html` skryptem `narzedzia/zbuduj.py`, który robi kilka dokładnych podmian: nagłówek, ekran startowy, logowanie Google, faktury PDF.
- `dysk.js` zawiera logowanie Google (Google Identity Services) i obsługę plików przez Google Drive API v3. Udaje „folder” w tym samym stylu co File System Access API, więc logika programu jest bez zmian.
- `config.js` zawiera identyfikator logowania Google (OAuth Client ID). Dozwolone źródło JavaScript: `https://mwardawa-star.github.io`.
- Biblioteki w `lib/`: sql.js 1.11.0, SheetJS 0.18.5, pdf.js 3.11.174.
