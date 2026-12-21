"use strict";
/* =====================================================================
   WODA – rozliczenie wody i ścieków (moduł Programu Manhattan, od 12.2026)
   Dane: tabele woda_* w bazie ksiega.sqlite. Pliki na Dysku Google:
     Woda/liczniki.json   – lista liczników i poprzednie stany dla formularza na telefonie (raport.html)
     Woda/Z telefonu      – odczyty wysłane z telefonu, czekają na zatwierdzenie
     Woda/Faktury         – PDF-y faktur z Wodociągów
   Moduł dostaje funkcje bazy i ekranu z Księgi udziałów (index.html, APP_K).
   ===================================================================== */
window.WODA = function (ctx) {
const {q, run, save, $, esc, fmtDate, fmtNum, show, root} = ctx;
const VAT = 8, DIR = 'Woda', DIR_TEL = 'Z telefonu', DIR_FV = 'Faktury', PLIK_L = 'liczniki.json';
const r2 = x => { const n = Number(x) || 0; return Math.sign(n) * Math.round((Math.abs(n) + 1e-9) * 100) / 100; };
const r3 = x => { const n = Number(x) || 0; return Math.sign(n) * Math.round((Math.abs(n) + 1e-9) * 1000) / 1000; };   // liczniki pokazują 3 miejsca po przecinku
const f3 = v => fmtNum(v, 3);
const LUZ = 0.01;   // dawne odczyty miały 2 miejsca – spadek do 0,01 m³ to zaokrąglenie, nie cofnięty licznik
const zl = v => fmtNum(r2(v)) + ' zł';
const liczba = s => { s = String(s ?? '').replace(/[\s ]|zł|m³/g, '').replace(',', '.'); if (!/^-?\d+(\.\d+)?$/.test(s)) return null; return parseFloat(s); };
const dzis = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const txt = v => v === null || v === undefined ? '' : String(v).replace('.', ',');
const bazaK = fn => { run('BEGIN'); try { const w = fn(); run('COMMIT'); return w; } catch (e) { run('ROLLBACK'); throw e; } };

/* ---------- tabele ---------- */
function migrate() {
  let zm = false;
  if (!q("SELECT name FROM sqlite_master WHERE type='table' AND name='woda_liczniki'").length) {
    bazaK(() => {
      run(`CREATE TABLE woda_liczniki (id INTEGER PRIMARY KEY AUTOINCREMENT, typ TEXT NOT NULL, nr INTEGER, nazwa TEXT NOT NULL UNIQUE,
        ma_licznik INTEGER NOT NULL DEFAULT 1, udzial INTEGER NOT NULL DEFAULT 1, aktywny INTEGER NOT NULL DEFAULT 1)`);
      // typ: kiosk | wspolny; ma_licznik 0 = kiosk bez licznika (tylko woda wspólna); udzial 1 = płaci za wodę wspólną; aktywny 0 = nie odczytujemy i nie fakturujemy
      run(`CREATE TABLE woda_odczyty (id INTEGER PRIMARY KEY AUTOINCREMENT, data TEXT NOT NULL UNIQUE, zrodlo TEXT, kiedy TEXT)`);
      run(`CREATE TABLE woda_stany (odczyt_id INTEGER NOT NULL, licznik_id INTEGER NOT NULL, stan REAL NOT NULL,
        wymiana INTEGER NOT NULL DEFAULT 0, stary_koniec REAL, nowy_start REAL, udzial INTEGER, PRIMARY KEY (odczyt_id, licznik_id))`);
      run(`CREATE TABLE woda_rozliczenia (id INTEGER PRIMARY KEY AUTOINCREMENT, odczyt_id INTEGER NOT NULL UNIQUE, faktura TEXT, data_faktury TEXT,
        okres_od TEXT, okres_do TEXT, m3 REAL NOT NULL, netto REAL NOT NULL, sposob TEXT NOT NULL, kwota_wspolna REAL, plik TEXT, zapisano TEXT)`);
      run(`CREATE TABLE woda_pozycje (rozliczenie_id INTEGER NOT NULL, licznik_id INTEGER NOT NULL, najemca TEXT, udzial INTEGER, zuzycie REAL,
        kw_zuzycie REAL, kw_wspolna REAL, prz_m3 REAL, prz_zuzycie REAL, prz_wspolna REAL, przenies INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (rozliczenie_id, licznik_id))`);
      for (const k of q("SELECT DISTINCT nr FROM kioski WHERE typ='Kiosk' AND nr IS NOT NULL ORDER BY nr")) dodajLicznik('kiosk', k.nr, 'Kiosk ' + k.nr);
      dodajLicznik('wspolny', null, 'Socjal'); dodajLicznik('wspolny', null, 'Obwoźny');
    });
    zm = true;
  }
  return zm;
}
function dodajLicznik(typ, nr, nazwa) { run('INSERT INTO woda_liczniki(typ,nr,nazwa,udzial) VALUES (?,?,?,?)', [typ, nr, nazwa, typ === 'kiosk' ? 1 : 0]); }

/* ---------- dane ---------- */
const liczniki = (wszystkie = false) => q(`SELECT * FROM woda_liczniki ${wszystkie ? '' : 'WHERE aktywny=1'} ORDER BY typ='wspolny', nr, id`);
const zLicznikiem = () => liczniki().filter(l => l.ma_licznik);
const odczyty = () => q('SELECT * FROM woda_odczyty ORDER BY data DESC');
const odczyt = id => q('SELECT * FROM woda_odczyty WHERE id=?', [id])[0];
/* nr kiosku → {najemca, co, ces, platnik, grupa} – na żywo z tabeli „Kioski i pomieszczenia”.
   Za wodę płaci cesjonariusz, a gdy kiosk nie ma cesji – właściciel/najemca. Kioski tego samego płatnika
   tworzą grupę: jedna faktura na płatnika, bufor liczony od sumy jego kiosków. */
function lokale() {
  const m = {}, nazwa = `coalesce(nullif(trim(o.nazwa_firmy),''), trim(coalesce(o.imie,'')||' '||coalesce(o.nazwisko,'')))`;
  let ces = false; try { q('SELECT 1 FROM kiosk_cesjonariusze LIMIT 1'); ces = true; } catch (e) {}
  for (const k of q(`SELECT k.nr, k.co_tam_jest AS co,
      (SELECT group_concat(${nazwa}, ', ') FROM kiosk_najemcy kn JOIN osoby o ON o.id=kn.osoba_id WHERE kn.kiosk_id=k.id) AS najemca,
      (SELECT group_concat(kn.osoba_id) FROM kiosk_najemcy kn WHERE kn.kiosk_id=k.id) AS idn
      ${ces ? `, (SELECT group_concat(${nazwa}, ', ') FROM kiosk_cesjonariusze kc JOIN osoby o ON o.id=kc.osoba_id WHERE kc.kiosk_id=k.id) AS ces,
      (SELECT group_concat(kc.osoba_id) FROM kiosk_cesjonariusze kc WHERE kc.kiosk_id=k.id) AS idc` : ''}
      FROM kioski k WHERE k.typ='Kiosk'`)) {
    const ids = String((k.idc ? k.idc : k.idn) || '').split(',').filter(Boolean).map(Number).sort((a, b) => a - b);
    if (k.idc && !k.ces) k.ces = '(cesjonariusz bez nazwy)';
    k.platnik = k.ces || k.najemca || k.co || ''; k.grupa = ids.length ? 'o' + ids.join('-') : 'k' + k.nr;
    m[k.nr] = k;
  }
  return m;
}
// ostatni znany stan licznika przed danym dniem (pominięty odczyt nie psuje następnego)
const poprzedni = (lid, data) => q(`SELECT s.stan, o.data FROM woda_stany s JOIN woda_odczyty o ON o.id=s.odczyt_id WHERE s.licznik_id=? AND o.data<? ORDER BY o.data DESC LIMIT 1`, [lid, data])[0] || null;
// {m3, uwaga} – zużycie; przy spadku bez wpisanej wymiany licznika m3=null, żeby nie policzyć bzdury
function zuzycie(s, pop) {
  if (!s || s.stan === null || s.stan === undefined) return {m3: null, uwaga: 'brak odczytu'};
  if (s.wymiana) {
    const stare = pop && s.stary_koniec !== null ? s.stary_koniec - pop.stan : 0, nowe = s.stan - (s.nowy_start || 0);
    return stare < -LUZ - 1e-6 || nowe < -1e-6 ? {m3: null, uwaga: 'błąd w wymianie licznika'} : {m3: r3(Math.max(0, stare) + nowe), uwaga: 'wymiana licznika', info: true};
  }
  if (!pop) return {m3: null, uwaga: 'brak poprzedniego stanu'};
  const d = r3(s.stan - pop.stan);
  if (d < 0 && d >= -LUZ) return {m3: 0, uwaga: ''};
  return d < 0 ? {m3: null, uwaga: 'stan niższy niż poprzedni'} : {m3: d, uwaga: ''};
}
function srednia(lid, data) {       // średnie zużycie z ostatnich 6 okresów – do ostrzegania o skokach
  const s = q(`SELECT s.stan, s.wymiana FROM woda_stany s JOIN woda_odczyty o ON o.id=s.odczyt_id WHERE s.licznik_id=? AND o.data<? ORDER BY o.data DESC LIMIT 7`, [lid, data]);
  const d = []; for (let i = 0; i + 1 < s.length; i++) if (!s[i].wymiana && s[i].stan >= s[i + 1].stan) d.push(s[i].stan - s[i + 1].stan);
  return d.length ? r3(d.reduce((a, b) => a + b, 0) / d.length) : null;
}
const skok = (m3, sr) => m3 !== null && sr !== null && m3 > sr * 3 + 2;
const stanyOdczytu = id => Object.fromEntries(q('SELECT * FROM woda_stany WHERE odczyt_id=?', [id]).map(s => [s.licznik_id, s]));

const limitFv = () => { const r = q("SELECT wartosc FROM ustawienia WHERE klucz='woda_limit'")[0], v = r ? liczba(r.wartosc) : null; return v === null ? 20 : v; };   // zł netto

// co czeka w buforze kiosku: kolejne okresy wstecz, aż do ostatniego zafakturowanego
function bufor(lid, data) {
  const out = [];
  for (const p of q(`SELECT p.*, r.m3 AS fm3, r.netto, o.data FROM woda_pozycje p JOIN woda_rozliczenia r ON r.id=p.rozliczenie_id JOIN woda_odczyty o ON o.id=r.odczyt_id
      WHERE p.licznik_id=? AND o.data<? ORDER BY o.data DESC`, [lid, data])) { if (!p.przenies) break; out.push({data: p.data, m3: p.zuzycie || 0, stawka: r2(p.netto / p.fm3), wspolna: p.kw_wspolna || 0}); }
  return out;
}
/* Pozycje faktury: 1. woda wspólna (szt. × kwota), 2. zużycie (m³ × stawka). Okresy z bufora łączą się z bieżącym,
   gdy kwota albo stawka jest ta sama; gdy inna – są osobną pozycją. */
function pozycjeFaktury(okresy) {
  const lacz = (nazwa, jm, cena, ile) => { const g = []; okresy.forEach((o, i) => { const c = cena(o), n = ile(o); if (!(c > 0 && n > 0)) return; let x = g.find(y => y.cena === c); if (!x) g.push(x = {nazwa, jm, cena: c, ilosc: 0, biezaca: false, daty: []}); x.ilosc = r3(x.ilosc + n); if (i === 0) x.biezaca = true; else x.daty.push(o.data); }); return g; };
  return [...lacz('Woda wspólna', 'szt.', o => o.wspolna, () => 1), ...lacz('Zużycie wody i ścieków', 'm³', o => o.stawka, o => o.m3)]
    .map(x => ({...x, opis: x.nazwa + (x.daty.length ? ` (${x.biezaca ? 'także ' : ''}odczyt z ${x.daty.map(fmtDate).join(', ')})` : ''), wartosc: r2(x.ilosc * x.cena)}));
}

/* ---------- obliczenie rozliczenia ----------
   sposob 'liczniki': woda wspólna = zużycie z liczników wspólnych (Socjal + Obwoźny) × stawka
   sposob 'faktura':  woda wspólna = faktura − zużycie kiosków (czyli razem z różnicą do faktury)
   sposob 'stala':    kwota na kiosk wpisana ręcznie (kwota_wspolna)
   Bufor: kiosk dostaje fakturę dopiero, gdy bieżące kwoty + to, co czeka z poprzednich okresów, przekroczą limit netto (20 zł).
   Wspólna dzieli się po równo między kioski z jedynką. */
function policz(R) {
  const o = odczyt(R.odczyt_id), st = stanyOdczytu(o.id), lok = lokale(), stawka = R.m3 > 0 ? r2(R.netto / R.m3) : 0;   // stawka w groszach – tak jak na fakturze: m³ × cena = wartość
  const zapis = R.id ? Object.fromEntries(q('SELECT * FROM woda_pozycje WHERE rozliczenie_id=?', [R.id]).map(p => [p.licznik_id, p])) : {};
  const prev = q(`SELECT r.id, o.data FROM woda_rozliczenia r JOIN woda_odczyty o ON o.id=r.odczyt_id WHERE o.data<? ORDER BY o.data DESC LIMIT 1`, [o.data])[0];
  const prz = {}; for (const l of liczniki(true)) { const b = bufor(l.id, o.data); if (b.length) prz[l.id] = b; }
  const ks = [], wsp = [];
  for (const l of liczniki(true)) {
    if (!l.aktywny && !zapis[l.id] && !prz[l.id] && !st[l.id]) continue;
    const pop = l.ma_licznik ? poprzedni(l.id, o.data) : null, s = st[l.id], z = l.ma_licznik ? zuzycie(s, pop) : {m3: 0, uwaga: 'bez licznika', info: true}, zp = zapis[l.id];
    const w = {l, pop, s, m3: z.m3, uwaga: z.uwaga, info: z.info, skok: skok(z.m3, srednia(l.id, o.data))};
    if (l.typ === 'wspolny') { wsp.push(w); continue; }
    w.udzial = zp ? zp.udzial : s && s.udzial !== null && s.udzial !== undefined ? s.udzial : (l.aktywny ? l.udzial : 0);
    w.najemca = zp ? zp.najemca : ((lok[l.nr] || {}).najemca || (lok[l.nr] || {}).co || '');
    const lk = lok[l.nr] || {}; w.ces = lk.ces || ''; w.platnik = lk.platnik || w.najemca; w.grupa = lk.grupa || 'l' + l.id;
    w.kwZ = r2((z.m3 || 0) * stawka);
    w.bufor = prz[l.id] || []; const bs = f => w.bufor.reduce((a, b) => a + f(b), 0);
    w.pM3 = r3(bs(b => b.m3)); w.pZ = r2(bs(b => r2(b.m3 * b.stawka))); w.pW = r2(bs(b => b.wspolna));
    w.zapisane = zp;
    ks.push(w);
  }
  const ile = ks.filter(w => w.udzial).length, sumK = r3(ks.reduce((a, w) => a + (w.m3 || 0), 0)), sumW = r3(wsp.reduce((a, w) => a + (w.m3 || 0), 0));
  const kwK = r2(ks.reduce((a, w) => a + w.kwZ, 0));
  const limit = limitFv(), naKiosk = t => t === 'stala' ? r2(R.kwota_wspolna) : ile ? Math.max(0, r2((t === 'faktura' ? R.netto - kwK : sumW * stawka) / ile)) : 0;
  const wspolna = naKiosk(R.sposob);
  for (const w of ks) { w.kwW = w.udzial ? wspolna : 0; w.razem = r2(w.kwZ + w.kwW);
    w.pozycje = pozycjeFaktury([{data: o.data, m3: w.m3 || 0, stawka, wspolna: w.kwW}, ...w.bufor]);
    w.suma = r2(w.pozycje.reduce((a, x) => a + x.wartosc, 0)); }
  // grupy płatników: próg faktury liczony od sumy wszystkich kiosków płatnika (bieżący okres + bufor)
  const grupy = {};
  for (const w of ks) (grupy[w.grupa] = grupy[w.grupa] || []).push(w);
  for (const w of ks) { const g = grupy[w.grupa]; w.razemZ = g.filter(x => x !== w).map(x => x.l.nr ?? x.l.nazwa);
    w.sumaGrupy = r2(g.reduce((a, x) => a + (x.l.aktywny ? x.suma : 0), 0)); }
  for (const w of ks) { const suma = w.suma;
    w.przenies = !w.l.aktywny || !suma ? 0 : R.przen && R.przen[w.l.id] !== undefined ? R.przen[w.l.id] : w.zapisane && !R.przelicz ? w.zapisane.przenies : w.sumaGrupy > limit ? 0 : 1;
    w.doZaplaty = w.przenies || !w.l.aktywny ? 0 : suma; }
  // faktury: jedna na płatnika, z pozycjami wszystkich jego kiosków, które w tym okresie nie czekają w buforze
  //   pozycje kilku kiosków sumują się: woda wspólna – liczba sztuk przy tej samej kwocie, zużycie – m³ przy tej samej stawce
  const faktury = Object.values(grupy).map(g => g.filter(w => w.doZaplaty > 0)).filter(g => g.length).map(g => {
    const poz = [];
    for (const w of g) for (const x of w.pozycje) {
      let y = poz.find(z => z.nazwa === x.nazwa && z.cena === x.cena);
      if (!y) poz.push(y = {nazwa: x.nazwa, jm: x.jm, cena: x.cena, ilosc: 0, biezaca: false, daty: []});
      y.ilosc = x.jm === 'szt.' ? y.ilosc + x.ilosc : r3(y.ilosc + x.ilosc); y.biezaca = y.biezaca || x.biezaca;
      for (const d of x.daty) if (!y.daty.includes(d)) y.daty.push(d);
    }
    const pozycje = poz.map(y => ({...y, opis: y.nazwa + (y.daty.length ? ` (${y.biezaca ? 'także ' : ''}odczyt z ${y.daty.sort().map(fmtDate).join(', ')})` : ''), wartosc: r2(y.ilosc * y.cena)}));
    return {grupa: g[0].grupa, platnik: g[0].platnik, ces: g[0].ces, kioski: g, pozycje, netto: r2(pozycje.reduce((a, y) => a + y.wartosc, 0))};
  });
  const obciazenie = r2(ks.reduce((a, w) => a + (w.l.aktywny ? w.razem : 0), 0));
  return {limit, o, prev, ks, wsp, faktury, stawka, ile, sumK, sumW, kwK, wspolna, naL: naKiosk('liczniki'), naF: naKiosk('faktura'), obciazenie, roznica: r2(R.netto - obciazenie),
    bledy: [...ks, ...wsp].filter(w => w.uwaga && !w.info), skoki: [...ks, ...wsp].filter(w => w.skok)};
}

/* ---------- pliki na Dysku ---------- */
const dirGl = () => window.SHELL && SHELL._dir;
async function katalog(...sciezka) { let d = dirGl(); if (!d) throw new Error('program działa tylko do odczytu'); for (const n of [DIR, ...sciezka]) d = await d.getDirectoryHandle(n, {create: true}); return d; }
async function zapiszPlik(d, n, dane) { const w = await (await d.getFileHandle(n, {create: true})).createWritable(); await w.write(dane); await w.close(); }
async function listaDlaTelefonu() {       // telefon nie pobiera bazy wspólników – dostaje tylko numery liczników, opis kiosku i ostatnie stany
  if (!dirGl()) return;
  try {
    const lok = lokale(), jutro = '9999-12-31', ost = odczyty()[0];
    const j = {wersja: 1, kiedy: new Date().toISOString(), ostatni: ost ? ost.data : null,
      liczniki: zLicznikiem().map(l => { const p = poprzedni(l.id, jutro); return {id: l.id, typ: l.typ, nazwa: l.nazwa, opis: (lok[l.nr] || {}).co || '', stan: p ? p.stan : null, data: p ? p.data : null, srednia: srednia(l.id, jutro)}; })};
    await zapiszPlik(await katalog(), PLIK_L, new Blob([JSON.stringify(j)], {type: 'application/json'}));
  } catch (e) { console.warn('Woda: lista dla telefonu', e); }
}
async function zTelefonu() {
  const out = []; if (!dirGl()) return out;
  try { for await (const [n, h] of (await katalog(DIR_TEL)).entries()) if (h.kind === 'file' && /^Woda .*\.json$/i.test(n)) { try { out.push({...JSON.parse(await (await h.getFile()).text()), plik: n}); } catch {} } } catch {}
  return out.sort((a, b) => String(a.data).localeCompare(b.data));
}
async function odloz(plik, zatwierdzony) {
  const d = await katalog(DIR_TEL);
  if (zatwierdzony) await zapiszPlik(await katalog(DIR_TEL, 'zatwierdzone'), plik.replace(/\.json$/i, '') + ` (zatw. ${dzis()}).json`, await (await d.getFileHandle(plik)).getFile());
  await d.removeEntry(plik);
}
async function pasekTelefonu() {
  const box = $('#wTel'); if (!box) return; const l = await zTelefonu(); if (!$('#wTel')) return;
  box.innerHTML = l.map((r, i) => `<div class="card" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;border-color:#d6a72b"><b>📱 Odczyt liczników z telefonu z ${fmtDate(r.data)}</b>
    <span class="muted">${Object.keys(r.stany || {}).length} liczników, czeka na zatwierdzenie</span><span style="flex:1"></span><button class="b" data-wz="${i}">Sprawdź i zatwierdź</button><button class="b del" data-wo="${i}">Odrzuć</button></div>`).join('');
  box.querySelectorAll('[data-wz]').forEach(b => b.onclick = () => formOdczyt(null, l[+b.dataset.wz]));
  box.querySelectorAll('[data-wo]').forEach(b => b.onclick = async () => { const r = l[+b.dataset.wo];
    if (!confirm(`Odrzucić odczyt z ${fmtDate(r.data)}? Plik trafi do kosza Dysku Google.`)) return;
    try { await odloz(r.plik, false); } catch (e) { alert(e.message); } pasekTelefonu(); });
}

/* ---------- faktura z Wodociągów (PDF) ---------- */
function rozbierzFakture(t) {
  t = t.replace(/[  ]/g, ' ').replace(/\s+/g, ' ');
  const g = (re, n = 1) => { const m = re.exec(t); return m ? m[n].trim() : null; }, iso = s => s ? s.split('.').reverse().join('-') : null;
  const kw = '(\\d{1,3}(?: \\d{3})*,\\d\\d)';
  if (/Numer KSeF:/.test(t)) {       // wydruk z KSeF – inny układ niż faktura z e-BOK
    const poz = n => new RegExp(n + '\\s+\\d+,\\d\\d\\s+(\\d+(?:,\\d+)?)\\s+m[3³]');
    return {faktura: g(/Numer Faktury:?\s+([A-Z]?\d{0,3}\s?\d+\/\d+)/i) || g(/Rozliczenie do faktury nr\s+([A-Z]?\d{0,3}\s?\d+\/\d+)/),
      data_faktury: iso(g(/Data wystawienia[^:]*:\s*(\d\d\.\d\d\.\d{4})/)),
      okres_od: iso(g(/Zużycie za okres\s+(\d\d\.\d\d\.\d{4})/)), okres_do: iso(g(/Zużycie za okres\s+\d\d\.\d\d\.\d{4}\s*-\s*(\d\d\.\d\d\.\d{4})/)),
      m3: liczba(g(poz('Dostawa wody'))), scieki: liczba(g(poz('Odbiór ścieków'))),
      netto: liczba(g(new RegExp('Kwota brutto\\s+1\\s+8%(?: lub 7%)? ' + kw + ' ' + kw + ' ' + kw))), brutto: liczba(g(new RegExp('Kwota należności ogółem:\\s+' + kw)))};
  }
  return {faktura: g(/Faktura nr\s+([A-Z]?\d{0,3}\s?\d+\/\d+)/), data_faktury: iso(g(/Data wystawienia faktury\s+(\d\d\.\d\d\.\d{4})/)),
    okres_od: iso(g(/Zużycie za okres\s+(\d\d\.\d\d\.\d{4})/)), okres_do: iso(g(/Zużycie za okres\s+\d\d\.\d\d\.\d{4}\s*-\s*(\d\d\.\d\d\.\d{4})/)),
    m3: liczba(g(/Dostawa wody\s+(?:[\d.]+\s+)?m³\s+(\d+(?:,\d+)?)/)), scieki: liczba(g(/Odbiór ścieków\s+(?:[\d.]+\s+)?m³\s+(\d+(?:,\d+)?)/)),
    netto: liczba(g(new RegExp('Razem ' + kw + ' ' + kw + ' ' + kw))), brutto: liczba(g(/Razem faktura:\s+(\d{1,3}(?: \d{3})*,\d\d)/))};
}
async function czytajFakture(bytes) {
  const pdf = await pdfjsLib.getDocument({data: bytes, isEvalSupported: false}).promise; let t = '';
  for (let n = 1; n <= pdf.numPages; n++) {
    const lin = [];
    for (const i of (await (await pdf.getPage(n)).getTextContent()).items) { if (!i.str.trim()) continue; const y = i.transform[5]; const L = lin.find(l => Math.abs(l.y - y) < 2.5); (L || (lin.push({y, i: []}), lin[lin.length - 1])).i.push(i); }
    t += lin.sort((a, b) => b.y - a.y).map(l => l.i.sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str).join(' ')).join('\n') + '\n';
  }
  return rozbierzFakture(t);
}
const wybierzPlik = (accept, fn) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => i.files[0] && fn(i.files[0]); i.click(); };

/* ---------- ekran: rozliczenia ---------- */
function viewRozliczenia() {
  const r = q('SELECT r.*, o.data FROM woda_rozliczenia r JOIN woda_odczyty o ON o.id=r.odczyt_id ORDER BY o.data DESC');
  $('#view').innerHTML = `<div class="bar"><h2>Rozliczenie wody</h2><button class="b" id="wNowe">+ Nowe rozliczenie</button></div><div id="wTel"></div>
    ${r.length ? `<div class="wrap"><table class="grid"><thead><tr><th>Odczyt z dnia</th><th>Faktura</th><th>m³</th><th>Netto</th><th>1 m³</th><th>Woda wspólna na kiosk</th><th>Różnica do faktury</th></tr></thead><tbody>
    ${r.map(x => { const p = policz(x); return `<tr class="click" data-id="${x.id}"><td>${fmtDate(x.data)}</td><td>${esc(x.faktura)}</td><td class="num">${fmtNum(x.m3)}</td><td class="num">${zl(x.netto)}</td><td class="num">${zl(p.stawka)}</td><td class="num">${zl(p.wspolna)}</td><td class="num">${zl(p.roznica)}</td></tr>`; }).join('')}</tbody></table></div>`
    : `<div class="card">Nie ma jeszcze żadnego rozliczenia.<br>${odczyty().length ? 'Kliknij „Nowe rozliczenie” i wgraj fakturę z Wodociągów.' : 'Zacznij od zakładki <b>Odczyty liczników</b>: „Wczytaj z arkusza Excel” przeniesie dotychczasową historię.'}</div>`}`;
  $('#wNowe').onclick = () => { const o = odczyty(); if (!o.length) { alert('Najpierw potrzebny jest odczyt liczników (zakładka „Odczyty liczników”).'); return; }
    const zajete = new Set(r.map(x => x.odczyt_id)), wolny = o.find(x => !zajete.has(x.id));
    if (!wolny) { alert('Wszystkie odczyty są już rozliczone. Dodaj nowy odczyt liczników.'); return; }
    formRozliczenie({odczyt_id: wolny.id, m3: 0, netto: 0, sposob: 'liczniki', przen: {}}); };
  root.querySelectorAll('tr.click').forEach(t => t.onclick = () => formRozliczenie({...r.find(x => x.id === +t.dataset.id), przen: {}}));
  pasekTelefonu(); listaDlaTelefonu();
}
let pdfDoZapisu = null;
function formRozliczenie(R) {
  pdfDoZapisu = null;
  const zajete = new Set(q('SELECT odczyt_id FROM woda_rozliczenia WHERE id<>?', [R.id || 0]).map(x => x.odczyt_id)), od = odczyty().filter(o => !zajete.has(o.id));
  $('#view').innerHTML = `<div class="noprint"><div class="bar"><button class="b sec" id="wBack">← Wróć</button><h2>${R.id ? 'Rozliczenie wody' : 'Nowe rozliczenie wody'}</h2></div>
    <fieldset><legend>Faktura z Wodociągów</legend><div class="bar"><button class="b" id="wPdf">📄 Wczytaj fakturę PDF…</button><span class="muted" id="wPdfI">${R.plik ? 'PDF: ' + esc(R.plik) : 'albo wpisz dane ręcznie'}</span></div>
    <div class="form"><label>Numer faktury<input id="wFv"></label><label>Data faktury<input type="date" id="wDf"></label><label>Okres od<input type="date" id="wOd"></label><label>Okres do<input type="date" id="wDo"></label>
      <label>Zużycie z faktury (m³)<input id="wM3" inputmode="decimal"></label><label>Kwota netto razem (zł)<input id="wNe" inputmode="decimal"></label>
      <label>Odczyt liczników<select id="wOdcz">${od.map(o => `<option value="${o.id}" ${o.id === R.odczyt_id ? 'selected' : ''}>${fmtDate(o.data)}</option>`).join('')}</select></label>
      <label>Woda wspólna (dzielona na jedynki)<select id="wSp"><option value="liczniki">z liczników Socjal + Obwoźny</option><option value="faktura">faktura minus kioski (z różnicą)</option><option value="stala">kwota wpisana ręcznie</option></select></label>
      <label id="wKwL">Woda wspólna na kiosk netto (zł)<input id="wKw" inputmode="decimal"></label></div></fieldset>
    <div id="wWynik"></div></div><div class="print-only report" id="wDruk"></div>`;
  const pola = {wFv: 'faktura', wDf: 'data_faktury', wOd: 'okres_od', wDo: 'okres_do'};
  const wypelnij = () => { for (const [i, k] of Object.entries(pola)) $('#' + i).value = R[k] || ''; $('#wM3').value = R.m3 ? txt(R.m3) : ''; $('#wNe').value = R.netto ? fmtNum(R.netto) : ''; $('#wSp').value = R.sposob; $('#wKw').value = R.kwota_wspolna ? fmtNum(R.kwota_wspolna) : ''; };
  wypelnij();
  for (const [i, k] of Object.entries(pola)) $('#' + i).onchange = e => { R[k] = e.target.value.trim() || null; rysuj(); };
  $('#wM3').onchange = e => { R.m3 = liczba(e.target.value) || 0; R.przelicz = true; rysuj(); }; $('#wNe').onchange = e => { R.netto = liczba(e.target.value) || 0; R.przelicz = true; rysuj(); };
  $('#wKw').onchange = e => { R.kwota_wspolna = liczba(e.target.value); R.przelicz = true; rysuj(); };
  $('#wSp').onchange = e => { R.sposob = e.target.value; R.przelicz = true; rysuj(); }; $('#wOdcz').onchange = e => { R.odczyt_id = +e.target.value; R.przen = {}; rysuj(); };
  $('#wBack').onclick = () => show('woda');
  $('#wPdf').onclick = () => wybierzPlik('.pdf,application/pdf', async f => { try {
    const bytes = new Uint8Array(await f.arrayBuffer()), kopia = bytes.slice(), d = await czytajFakture(bytes);
    if (!d.faktura || !d.m3 || !d.netto) { alert('Nie udało się odczytać z tego PDF-a numeru, m³ i kwoty netto. Wpisz dane ręcznie.'); return; }
    if (d.scieki !== null && d.scieki !== d.m3) alert(`Na fakturze jest inna ilość wody (${txt(d.m3)} m³) niż ścieków (${txt(d.scieki)} m³). Stawka liczona jest od wody.`);
    for (const k of ['faktura', 'data_faktury', 'okres_od', 'okres_do', 'm3', 'netto']) R[k] = d[k]; R.przelicz = true;
    pdfDoZapisu = {nazwa: `Woda ${d.data_faktury || dzis()} ${d.faktura.replace(/[\\/:*?"<>|]/g, '-')}.pdf`, bytes: kopia};
    wypelnij(); $('#wPdfI').textContent = 'Wczytano: ' + f.name; rysuj(); } catch (e) { alert('Nie udało się wczytać faktury: ' + e.message); } });
  const rysuj = () => {
    $('#wKwL').classList.toggle('hidden', R.sposob !== 'stala');
    const P = policz(R), dni = R.okres_do ? Math.round(Math.abs(new Date(P.o.data) - new Date(R.okres_do)) / 864e5) : 0, vat = x => r2(x * (1 + VAT / 100));
    const uw = [];
    if (!(R.m3 > 0 && R.netto > 0)) uw.push('Wczytaj fakturę albo wpisz m³ i kwotę netto.');
    if (R.sposob === 'stala' && !(R.kwota_wspolna >= 0 && R.kwota_wspolna !== null)) uw.push('Wpisz kwotę wody wspólnej na kiosk.');
    if (dni > 5) uw.push(`Odczyt liczników jest z ${fmtDate(P.o.data)}, a Wodociągi odczytały licznik główny ${fmtDate(R.okres_do)} (${dni} dni różnicy).`);
    if (P.bledy.length) uw.push('Bez policzonego zużycia: ' + P.bledy.map(w => `${esc(w.l.nazwa)} (${w.uwaga})`).join(', ') + '.');
    if (P.skoki.length) uw.push('Nietypowo duże zużycie: ' + P.skoki.map(w => `${esc(w.l.nazwa)} (${f3(w.m3)} m³)`).join(', ') + '.');
    if (R.m3 > 0 && P.sumK + P.sumW > R.m3) uw.push(`Liczniki pokazały razem ${f3(P.sumK + P.sumW)} m³, więcej niż faktura (${fmtNum(R.m3)} m³).`);
    const bezFv = P.ks.filter(w => !w.l.aktywny && w.razem); if (bezFv.length) uw.push('Nierozliczany, kwoty nikt nie pokrywa: ' + bezFv.map(w => `${esc(w.l.nazwa)} (${zl(w.razem)})`).join(', ') + '.');
    const sF = k => r2(P.ks.reduce((a, w) => a + (w[k] || 0), 0)), doZ = sF('doZaplaty');
    $('#wWynik').innerHTML = `${uw.length ? `<div class="card" style="border-color:#d6a72b">${uw.map(u => '⚠ ' + u).join('<br>')}</div>` : ''}
      <div class="card"><table style="border-spacing:18px 3px;margin:-3px -18px"><tbody>
        <tr><td>Stawka za 1 m³</td><td class="num"><b>${zl(P.stawka)}</b></td><td class="muted">netto ÷ m³, z abonamentem</td></tr>
        <tr><td>Kioski</td><td class="num">${f3(P.sumK)} m³</td><td class="num">${zl(P.kwK)}</td></tr>
        ${P.wsp.map(w => `<tr><td>${esc(w.l.nazwa)}</td><td class="num">${w.m3 === null ? '–' : f3(w.m3) + ' m³'}</td><td class="num">${zl((w.m3 || 0) * P.stawka)}</td></tr>`).join('')}
        <tr><td>Woda wspólna na kiosk</td><td class="num"><b>${zl(P.wspolna)}</b></td><td class="muted">dzielone na ${P.ile} (z liczników ${zl(P.naL)}, z różnicą do faktury ${zl(P.naF)})</td></tr>
        <tr><td>Obciążenie razem</td><td class="num">${zl(P.obciazenie)}</td><td class="muted">faktura ${zl(R.netto)}</td></tr>
        <tr><td><b>Różnica do faktury</b></td><td class="num" style="color:var(--${Math.abs(P.roznica) < 0.5 ? 'ok' : 'warn'})"><b>${zl(P.roznica)}</b></td><td class="muted">${Math.abs(P.roznica) < 0.5 ? 'zgadza się (zaokrąglenia)' : P.roznica > 0 ? 'tego nikt nie pokrywa' : 'zebrane za dużo'}</td></tr></tbody></table></div>
      <div class="bar"><button class="b" id="wZap" ${R.m3 > 0 && R.netto > 0 ? '' : 'disabled'}>Zapisz rozliczenie</button><button class="b sec" id="wPrint">🖨 Drukuj listę do faktur</button><button class="b sec" id="wXls">Excel</button>
        <button class="b sec" id="wPrzel" title="Ustaw ptaszki „W buforze” od nowa według progu i grup właścicieli (Twoje ręczne zmiany ptaszków znikną)">Przelicz bufor</button>
        <span class="muted">Bufor: do ${zl(P.limit)} netto razem z poprzednim okresem nie ma faktury, kwota czeka na następny okres. Kioski jednego właściciela liczą się razem i dostają jedną fakturę. Ptaszek możesz zmienić.</span>${R.id ? '<button class="b del" id="wDel" style="margin-left:auto">Usuń</button>' : ''}</div>
      <div class="wrap przyp"><table class="grid"><thead><tr><th>Kiosk</th><th>Najemca</th><th>Poprzedni</th><th>Obecny</th><th>Zużycie m³</th><th>Za zużycie</th><th>Wspólna</th><th>Z bufora</th><th>W buforze</th><th>Do faktury netto</th><th>Brutto (${VAT}%)</th></tr></thead><tbody>
      ${P.ks.map(w => `<tr><td class="num"><b>${w.l.nr ?? esc(w.l.nazwa)}</b></td><td>${esc(w.najemca)}${w.ces ? `<br><span class="muted">cesja: ${esc(w.ces)} (płaci za wodę)</span>` : ''}${w.razemZ.length ? (() => { const f = P.faktury.find(f => f.grupa === w.grupa && f.kioski.length > 1);
          if (!f) return `<br><span class="muted">razem z kioskiem ${w.razemZ.join(', ')}, suma ${fmtNum(w.sumaGrupy)}</span>`;
          const nr = f.kioski.map(k => k.l.nr ?? k.l.nazwa);
          if (f.kioski[0] !== w) return `<br><span class="muted">razem z kioskiem ${w.razemZ.join(', ')} – faktura przy kiosku ${nr[0]}</span>`;
          return `<div class="fv-grupa"><b>Jedna faktura: kioski ${nr.join(', ')}</b>${f.pozycje.map(x => `<div><span>${x.jm === 'szt.' ? 'wspólna' : 'zużycie'} ${x.jm === 'szt.' ? x.ilosc + ' szt.' : f3(x.ilosc) + ' m³'} × ${fmtNum(x.cena)}</span><span>${fmtNum(x.wartosc)}</span></div>`).join('')}
            <div class="razem"><span>razem netto / brutto</span><span>${fmtNum(f.netto)} / ${fmtNum(vat(f.netto))}</span></div></div>`; })() : ''}</td><td class="num">${w.pop ? f3(w.pop.stan) : ''}</td><td class="num">${w.s ? f3(w.s.stan) : ''}</td>
        <td class="num" ${w.skok ? 'style="color:var(--warn)"' : ''}>${w.m3 === null ? `<span style="color:var(--warn)">${w.uwaga}</span>` : !w.l.ma_licznik ? '<span class="muted">bez licznika</span>' : f3(w.m3) + (w.info ? ' 🔁' : '')}</td><td class="num">${fmtNum(w.kwZ)}</td><td class="num">${w.udzial ? fmtNum(w.kwW) : '–'}</td>
        <td class="num">${w.pZ || w.pW ? `${fmtNum(r2(w.pZ + w.pW))}<br><span class="muted">${f3(w.pM3)} m³: ${fmtNum(w.pZ)}, wspólna ${fmtNum(w.pW)}</span>` : ''}</td>
        <td style="text-align:center"><input type="checkbox" data-prz="${w.l.id}" ${w.przenies ? 'checked' : ''} ${w.l.aktywny && (w.razem || w.pZ || w.pW) ? '' : 'disabled'}></td><td class="num"><b>${!w.l.aktywny ? '<span class="muted">nie fakturować' : w.przenies ? `<span class="muted">bufor ${fmtNum(w.suma)}</span>` : w.doZaplaty ? fmtNum(w.doZaplaty) : ''}</b>${w.doZaplaty ? `<br><span class="muted" style="white-space:nowrap">${w.pozycje.map(x => `${x.jm === 'szt.' ? 'wspólna' : 'zużycie'} ${x.jm === 'szt.' ? x.ilosc + ' szt.' : f3(x.ilosc) + ' m³'} × ${fmtNum(x.cena)}`).join('<br>')}</span>` : ''}</td><td class="num">${w.doZaplaty ? fmtNum(vat(w.doZaplaty)) : ''}</td></tr>`).join('')}
      <tr><td></td><td><b>Razem</b></td><td></td><td></td><td class="num"><b>${f3(P.sumK)}</b></td><td class="num"><b>${fmtNum(P.kwK)}</b></td><td class="num"><b>${fmtNum(sF('kwW'))}</b></td><td class="num"><b>${fmtNum(r2(sF('pZ') + sF('pW')))}</b></td><td></td><td class="num"><b>${fmtNum(doZ)}</b></td><td></td></tr></tbody></table></div>`;
    $('#wDruk').innerHTML = `<h3>Rozliczenie wody i ścieków – lista do faktur</h3><p class="intro">Faktura ${esc(R.faktura || '')}, odczyt z ${fmtDate(P.o.data)}. Stawka ${zl(P.stawka)}/m³ netto, woda wspólna ${zl(P.wspolna)} netto na kiosk. Jedna faktura na nabywcę (kioski jednego właściciela razem). Faktur: ${P.faktury.length}.</p>
      <table><thead><tr><th>Kiosk</th><th>Nabywca</th><th>Pozycja na fakturze</th><th>Ilość</th><th>Cena netto</th><th>Wartość netto</th><th>Razem netto</th><th>Brutto</th></tr></thead><tbody>${P.faktury.map(f => f.pozycje.map((x, i) => { const rs = `rowspan="${f.pozycje.length}"`;
        return `<tr>${i ? '' : `<td ${rs}><b>${f.kioski.map(w => w.l.nr ?? esc(w.l.nazwa)).join(', ')}</b></td><td ${rs}>${esc(f.platnik)}${f.ces ? ' <i>(cesja)</i>' : ''}</td>`}<td>${esc(x.opis)}</td><td class="num">${x.jm === 'szt.' ? x.ilosc : f3(x.ilosc)} ${x.jm}</td><td class="num">${fmtNum(x.cena)}</td><td class="num">${fmtNum(x.wartosc)}</td>${i ? '' : `<td class="num" ${rs}><b>${fmtNum(f.netto)}</b></td><td class="num" ${rs}>${fmtNum(vat(f.netto))}</td>`}</tr>`; }).join('')).join('')}</tbody></table>
      <p class="intro">Przy kilku kioskach jednego nabywcy pozycje są zsumowane: woda wspólna – liczba kiosków przy tej samej kwocie, zużycie – m³ przy tej samej stawce.</p>
      <p>W buforze, bez faktury w tym okresie: ${P.ks.filter(w => w.przenies).map(w => w.l.nr ?? esc(w.l.nazwa)).join(', ') || 'brak'}.</p>`;
    $('#wPrzel').onclick = () => { R.przen = {}; R.przelicz = true; const y = $('.wrap').scrollTop; rysuj(); $('.wrap').scrollTop = y; };
    root.querySelectorAll('[data-prz]').forEach(c => c.onchange = () => { R.przen[c.dataset.prz] = c.checked ? 1 : 0; const y = $('.wrap').scrollTop; rysuj(); $('.wrap').scrollTop = y; });
    $('#wPrint').onclick = () => window.print();
    $('#wXls').onclick = () => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Kiosk', 'Najemca', 'Poprzedni stan', 'Obecny stan', 'Zużycie m³', 'Stawka', 'Za zużycie', 'Wspólna', 'Z bufora', 'W buforze', 'Netto do faktury', 'Brutto'],
      ...P.ks.map(w => [w.l.nr ?? w.l.nazwa, w.najemca, w.pop ? w.pop.stan : null, w.s ? w.s.stan : null, w.m3, r2(P.stawka), w.kwZ, w.kwW, r2(w.pZ + w.pW), w.przenies ? 'tak' : '', w.doZaplaty, vat(w.doZaplaty)])]), 'Rozliczenie'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Faktura nr', 'Nabywca', 'Kiosk', 'Pozycja', 'Ilość', 'J.m.', 'Cena netto', 'Wartość netto'], ...P.faktury.flatMap((f, i) => f.pozycje.map(x => [i + 1, f.platnik, f.kioski.map(k => k.l.nr ?? k.l.nazwa).join(', '), x.opis, x.ilosc, x.jm, x.cena, x.wartosc]))]), 'Pozycje faktur'); XLSX.writeFile(wb, `Rozliczenie wody ${P.o.data}.xlsx`); };
    $('#wZap').onclick = () => zapiszRozliczenie(R, P);
    if (R.id) $('#wDel').onclick = () => { if (nowsze(P.o.data) && !confirm('Istnieje już nowsze rozliczenie, które mogło przejąć kwoty przeniesione z tego. Usunąć mimo to?')) return;
      if (!confirm(`Usunąć rozliczenie z ${fmtDate(P.o.data)}? Odczyt liczników zostaje.`)) return;
      bazaK(() => { run('DELETE FROM woda_pozycje WHERE rozliczenie_id=?', [R.id]); run('DELETE FROM woda_rozliczenia WHERE id=?', [R.id]); }); save(); show('woda'); };
  };
  rysuj(); window.scrollTo(0, 0);
}
const nowsze = data => q('SELECT 1 FROM woda_rozliczenia r JOIN woda_odczyty o ON o.id=r.odczyt_id WHERE o.data>?', [data]).length > 0;
async function zapiszRozliczenie(R, P) {
  if (R.faktura && q('SELECT 1 FROM woda_rozliczenia WHERE faktura=? AND id<>?', [R.faktura, R.id || 0]).length) { alert(`Faktura ${R.faktura} jest już w innym rozliczeniu.`); return; }
  if (P.bledy.length && !confirm('Bez policzonego zużycia: ' + P.bledy.map(w => w.l.nazwa).join(', ') + '.\nTe liczniki wejdą z zerem. Zapisać?')) return;
  if (nowsze(P.o.data) && !confirm('Istnieje nowsze rozliczenie. Zmiana tutaj może zmienić w nim kwoty „z bufora”. Zapisać?')) return;
  if (pdfDoZapisu) { try { await zapiszPlik(await katalog(DIR_FV), pdfDoZapisu.nazwa, new Blob([pdfDoZapisu.bytes], {type: 'application/pdf'})); R.plik = pdfDoZapisu.nazwa; pdfDoZapisu = null; } catch (e) { alert('Nie zapisano kopii PDF na Dysku: ' + e.message); } }
  try { bazaK(() => wpiszRozliczenie(R, P)); } catch (e) { alert('Nie zapisano: ' + e.message); return; }
  save(); show('woda');
}
function wpiszRozliczenie(R, P) {
    const w = [R.odczyt_id, R.faktura || null, R.data_faktury || null, R.okres_od || null, R.okres_do || null, R.m3, R.netto, R.sposob, R.sposob === 'stala' ? r2(R.kwota_wspolna) : null, R.plik || null, new Date().toISOString()];
    if (R.id) run('UPDATE woda_rozliczenia SET odczyt_id=?,faktura=?,data_faktury=?,okres_od=?,okres_do=?,m3=?,netto=?,sposob=?,kwota_wspolna=?,plik=?,zapisano=? WHERE id=?', [...w, R.id]);
    else { run('INSERT INTO woda_rozliczenia(odczyt_id,faktura,data_faktury,okres_od,okres_do,m3,netto,sposob,kwota_wspolna,plik,zapisano) VALUES (?,?,?,?,?,?,?,?,?,?,?)', w); R.id = q('SELECT last_insert_rowid() AS id')[0].id; }
    run('DELETE FROM woda_pozycje WHERE rozliczenie_id=?', [R.id]);
    for (const k of P.ks) run('INSERT INTO woda_pozycje VALUES (?,?,?,?,?,?,?,?,?,?,?)', [R.id, k.l.id, k.najemca, k.udzial, k.m3, k.kwZ, k.kwW, k.pM3, k.pZ, k.pW, k.przenies]);
}

/* ---------- ekran: odczyty ---------- */
function viewOdczyty() {
  const od = odczyty(), pok = od.slice(0, 8).reverse(), L = zLicznikiem(), st = pok.map(o => stanyOdczytu(o.id));
  $('#view').innerHTML = `<div class="noprint"><div class="bar"><h2>Odczyty liczników</h2><button class="b" id="wNowy">+ Nowy odczyt</button><button class="b sec" id="wKarta">🖨 Druk do odczytu</button><button class="b sec" id="wImp">Wczytaj z arkusza Excel…</button></div><div id="wTel"></div>
    ${od.length ? `<p class="muted">Kliknij datę, żeby otworzyć i poprawić odczyt. Pokazano ostatnie ${pok.length} z ${od.length}.</p><div class="wrap przyp" id="wTab"><table class="grid"><thead><tr><th>Licznik</th>${pok.map(o => `<th data-o="${o.id}">${fmtDate(o.data)}</th>`).join('')}<th>Ostatnie zużycie</th></tr></thead><tbody>
      ${L.map(l => { const o = pok[pok.length - 1], z = zuzycie(st[st.length - 1][l.id], poprzedni(l.id, o.data)); return `<tr><td><b>${esc(l.nazwa)}</b></td>${st.map(s => `<td class="num">${s[l.id] ? f3(s[l.id].stan) + (s[l.id].wymiana ? ' 🔁' : '') : ''}</td>`).join('')}<td class="num">${z.m3 === null ? `<span style="color:var(--warn)">${z.uwaga}</span>` : f3(z.m3)}</td></tr>`; }).join('')}</tbody></table></div>`
      : '<div class="card">Brak odczytów. Najprościej zacząć od „Wczytaj z arkusza Excel…” i wskazać plik Rozliczenie wody.xlsx.</div>'}</div><div class="print-only report" id="wDruk"></div>`;
  const tab = $('#wTab'); if (tab) tab.scrollLeft = tab.scrollWidth;       // od razu widać najnowsze odczyty; starsze chowają się pod kolumnę z nazwą
  root.querySelectorAll('th[data-o]').forEach(t => t.onclick = () => formOdczyt(+t.dataset.o));
  $('#wNowy').onclick = () => formOdczyt(null);
  $('#wImp').onclick = () => wybierzPlik('.xlsx,.xls', importuj);
  $('#wKarta').onclick = () => { const pol = Math.ceil(L.length / 2), kol = a => `<table><thead><tr><th>Licznik</th><th>Poprzedni</th><th style="width:45%">Odczyt</th></tr></thead><tbody>${a.map(l => { const p = poprzedni(l.id, '9999-12-31'); return `<tr><td>${esc(l.nazwa)}</td><td class="num">${p ? f3(p.stan) : ''}</td><td></td></tr>`; }).join('')}</tbody></table>`;
    $('#wDruk').innerHTML = `<h3>Odczyt liczników wody</h3><p class="intro">Data odczytu: ........................ Odczytał: ................................................</p><div style="display:grid;grid-template-columns:1fr 1fr;gap:8mm;align-items:start">${kol(L.slice(0, pol))}${kol(L.slice(pol))}</div>`; window.print(); };
  pasekTelefonu(); listaDlaTelefonu();
}
function formOdczyt(id, tel) {
  const O = id ? odczyt(id) : {data: tel ? tel.data : dzis()}, st = id ? stanyOdczytu(id) : {}, L = zLicznikiem();
  if (tel) for (const [lid, s] of Object.entries(tel.stany || {})) st[lid] = {stan: s.stan, wymiana: s.wymiana ? 1 : 0, stary_koniec: s.stary ?? null, nowy_start: s.nowy ?? null};
  $('#view').innerHTML = `<div class="bar"><button class="b sec" id="wBack">← Wróć</button><h2>${tel ? 'Odczyt z telefonu' : id ? 'Odczyt liczników' : 'Nowy odczyt liczników'}</h2><label>Data odczytu <input type="date" id="wData" value="${esc(O.data)}"></label>
      <button class="b" id="wZap">${tel ? 'Zatwierdź odczyt' : 'Zapisz odczyt'}</button><span id="wInfo"></span>${id ? '<button class="b del" id="wDel" style="margin-left:auto">Usuń</button>' : ''}</div>
    ${tel ? `<p class="muted">Wysłano ${tel.kiedy ? new Date(tel.kiedy).toLocaleString('pl-PL') : ''}. Stany możesz poprawić przed zatwierdzeniem.</p>` : ''}
    <div class="wrap przyp"><table class="grid"><thead><tr><th>Licznik</th><th>Poprzedni stan</th><th>Obecny stan</th><th>Zużycie m³</th><th>Wymiana licznika</th></tr></thead><tbody>${L.map(l => { const s = st[l.id] || {}; return `<tr data-l="${l.id}"><td><b>${esc(l.nazwa)}</b></td><td class="num" data-p></td>
      <td><input class="st" inputmode="decimal" style="width:110px;text-align:right" value="${s.stan === undefined ? '' : f3(s.stan).replace(/\s/g, '')}"></td><td class="num" data-z></td>
      <td><label><input type="checkbox" class="wy" ${s.wymiana ? 'checked' : ''}> tak</label> <span class="wyp ${s.wymiana ? '' : 'hidden'}">stary na koniec <input class="sk" inputmode="decimal" style="width:90px" value="${txt(s.stary_koniec)}"> nowy na początku <input class="ns" inputmode="decimal" style="width:80px" value="${txt(s.nowy_start)}"></span></td></tr>`; }).join('')}</tbody></table></div>`;
  const wiersze = [...root.querySelectorAll('tr[data-l]')];
  const czytaj = () => { const data = $('#wData').value; return wiersze.map(tr => { const l = L.find(x => x.id === +tr.dataset.l), pole = c => tr.querySelector(c).value.trim(), surowe = pole('.st'), stan = liczba(surowe), wy = tr.querySelector('.wy').checked;
    const s = surowe === '' ? null : {stan, wymiana: wy ? 1 : 0, stary_koniec: wy ? liczba(pole('.sk')) : null, nowy_start: wy ? liczba(pole('.ns')) : null};
    const pop = data ? poprzedni(l.id, data) : null, zle = surowe !== '' && (stan === null || stan < 0), z = zle ? {m3: null, uwaga: 'to nie jest liczba'} : zuzycie(s, pop);
    return {tr, l, s, pop, zle, ...z, skok: skok(z.m3, srednia(l.id, data || dzis()))}; }); };
  const licz = () => { const w = czytaj(); for (const x of w) { x.tr.querySelector('[data-p]').textContent = x.pop ? f3(x.pop.stan) : ''; const z = x.tr.querySelector('[data-z]');
      z.textContent = x.m3 === null ? x.uwaga : f3(x.m3) + (x.skok ? ' ⚠ dużo' : ''); z.style.color = x.m3 === null && x.s || x.zle || x.skok ? 'var(--warn)' : ''; x.tr.querySelector('.wyp').classList.toggle('hidden', !x.tr.querySelector('.wy').checked); }
    $('#wInfo').textContent = `Wpisane: ${w.filter(x => x.s).length} z ${w.length}`; return w; };
  wiersze.forEach((tr, i) => { tr.querySelectorAll('input').forEach(p => p.oninput = p.onchange = licz); tr.querySelector('.st').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); const n = wiersze[i + 1]; if (n) { n.querySelector('.st').focus(); n.querySelector('.st').select(); } } }; });
  $('#wData').onchange = licz; $('#wBack').onclick = () => show('woda_odczyty'); licz();
  $('#wZap').onclick = async () => {
    const w = licz(), data = $('#wData').value; if (!data) return alert('Podaj datę odczytu.');
    if (q('SELECT 1 FROM woda_odczyty WHERE data=? AND id<>?', [data, id || 0]).length) return alert(`Odczyt z ${fmtDate(data)} już jest w programie.`);
    const zle = w.filter(x => x.zle); if (zle.length) return alert('Popraw wpisane stany: ' + zle.map(x => x.l.nazwa).join(', '));
    if (!w.some(x => x.s)) return alert('Nie wpisano żadnego stanu.');
    const uw = []; const a = (t, f) => { const l = w.filter(f); if (l.length) uw.push(`${t}: ${l.map(x => x.l.nazwa).join(', ')}`); };
    a('Bez odczytu', x => !x.s); a('Stan niższy niż poprzedni (wymiana licznika?)', x => x.s && x.m3 === null && x.pop); a('Nietypowo duże zużycie', x => x.skok);
    if (uw.length && !confirm(uw.join('\n\n') + '\n\nZapisać mimo to?')) return;
    if (id && q('SELECT 1 FROM woda_rozliczenia WHERE odczyt_id=?', [id]).length && !confirm('Ten odczyt jest już rozliczony. Po zmianie otwórz to rozliczenie i zapisz je ponownie. Zapisać odczyt?')) return;
    try { bazaK(() => { let oid = id;
      if (id) run('UPDATE woda_odczyty SET data=? WHERE id=?', [data, id]);
      else { run('INSERT INTO woda_odczyty(data,zrodlo,kiedy) VALUES (?,?,?)', [data, tel ? 'telefon' : 'program', new Date().toISOString()]); oid = q('SELECT last_insert_rowid() AS id')[0].id; }
      for (const x of w) { const udz = (st[x.l.id] || {}).udzial ?? null; run('DELETE FROM woda_stany WHERE odczyt_id=? AND licznik_id=?', [oid, x.l.id]);
        if (x.s) run('INSERT INTO woda_stany VALUES (?,?,?,?,?,?,?)', [oid, x.l.id, x.s.stan, x.s.wymiana, x.s.stary_koniec, x.s.nowy_start, udz]); } }); }
    catch (e) { return alert('Nie zapisano: ' + e.message); }
    await save(); if (tel) { try { await odloz(tel.plik, true); } catch (e) { alert('Odczyt zapisany, ale pliku z telefonu nie udało się przenieść: ' + e.message); } }
    show('woda_odczyty');
  };
  if (id) $('#wDel').onclick = () => { if (q('SELECT 1 FROM woda_rozliczenia WHERE odczyt_id=?', [id]).length) return alert('Ten odczyt jest rozliczony. Najpierw usuń rozliczenie.');
    if (!confirm(`Usunąć odczyt z ${fmtDate(O.data)}?`)) return; bazaK(() => { run('DELETE FROM woda_stany WHERE odczyt_id=?', [id]); run('DELETE FROM woda_odczyty WHERE id=?', [id]); }); save(); show('woda_odczyty'); };
  window.scrollTo(0, 0);
}

/* ---------- import z arkusza „Rozliczenie wody.xlsx” (zakładka „liczniki”) ---------- */
function czytajArkusz(wb) {
  const ark = wb.SheetNames.find(n => /^liczniki$/i.test(n)); if (!ark) throw new Error('W pliku nie ma zakładki „liczniki”.');
  const T = XLSX.utils.sheet_to_json(wb.Sheets[ark], {header: 1, raw: true, defval: null}), H = T[0].map(h => String(h ?? ''));
  const daty = []; H.forEach((h, i) => { const m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(h); if (m && /stan/i.test(h)) daty.push({i, data: `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`}); });
  if (!daty.length) throw new Error('Nie znaleziono kolumn „stan na: data”.');
  const iU = H.findIndex(h => /wyrównania/i.test(h)), iL = H.findIndex(h => /ma licznik/i.test(h)), iR = H.findIndex(h => /rozliczany/i.test(h)), flaga = (r, i, nr) => i >= 0 && nr !== null ? (num(r[i]) ? 1 : 0) : null, num = v => typeof v === 'number' ? v : liczba(v);
  const w = []; for (const r of T.slice(1)) { const n = r[0], nr = typeof n === 'number' ? n : /^\d+$/.test(String(n ?? '').trim()) ? +n : null;
    const wsp = /^socjal/i.test(n || '') ? 'Socjal' : /^obwo/i.test(n || '') ? 'Obwoźny' : null; if (nr === null && !wsp) continue;
    w.push({nr, nazwa: wsp || 'Kiosk ' + nr, typ: wsp ? 'wspolny' : 'kiosk', stany: daty.map(d => num(r[d.i])), udzial: flaga(r, iU, nr), maLicznik: flaga(r, iL, nr), rozliczany: flaga(r, iR, nr)}); }
  // nieobowiązkowa zakładka „rozliczenie”: nazwa pola | wartość – gotowe rozliczenie do jednego z odczytów
  let roz = null; const a2 = wb.SheetNames.find(n => /^rozliczenie$/i.test(n));
  if (a2) { roz = Object.fromEntries(XLSX.utils.sheet_to_json(wb.Sheets[a2], {header: 1, raw: true, defval: null}).map(r => [String(r[0] ?? '').trim(), r[1]])); if (!(roz.odczyt && roz.faktura && roz.m3 > 0 && roz.netto > 0)) roz = null; }
  return {daty: daty.map(d => d.data), w, roz};
}
async function importuj(f) {
  try {
    const A = czytajArkusz(XLSX.read(new Uint8Array(await f.arrayBuffer()), {type: 'array'})), sa = new Set(odczyty().map(o => o.data)), nowe = A.daty.filter(d => !sa.has(d));
    if (!nowe.length) return alert('Wszystkie odczyty z tego arkusza są już w programie.');
    const rz = A.roz && nowe.includes(A.roz.odczyt) ? A.roz : null;
    if (!confirm(`Arkusz: ${A.w.length} liczników, odczyty od ${fmtDate(A.daty[0])} do ${fmtDate(A.daty[A.daty.length - 1])}.\nNowych odczytów do dodania: ${nowe.length}. Istniejące zostają bez zmian.${rz ? `\nRozliczenie faktury ${rz.faktura}${rz.kwota_wspolna ? `, woda wspólna ${zl(rz.kwota_wspolna)} na kiosk` : ''}.` : ''} Wczytać?`)) return;
    bazaK(() => { const ids = {}; for (const d of nowe) { run('INSERT INTO woda_odczyty(data,zrodlo,kiedy) VALUES (?,?,?)', [d, 'arkusz Excel', new Date().toISOString()]); ids[d] = q('SELECT last_insert_rowid() AS id')[0].id; }
      const ostatni = [...A.daty].sort().pop();
      for (const x of A.w) { let l = q('SELECT * FROM woda_liczniki WHERE nazwa=?', [x.nazwa])[0]; if (!l) { dodajLicznik(x.typ, x.nr, x.nazwa); l = q('SELECT * FROM woda_liczniki WHERE nazwa=?', [x.nazwa])[0]; }
        if (x.udzial !== null) run('UPDATE woda_liczniki SET udzial=? WHERE id=?', [x.udzial, l.id]);
        if (x.maLicznik !== null) run('UPDATE woda_liczniki SET ma_licznik=? WHERE id=?', [x.maLicznik, l.id]);
        if (x.rozliczany === 0) run('UPDATE woda_liczniki SET aktywny=0, udzial=0 WHERE id=?', [l.id]);
        if (x.maLicznik === 0) continue;      // zera wpisywane w arkuszu przy kiosku bez licznika to nie odczyty
        A.daty.forEach((d, i) => { if (ids[d] && x.stany[i] !== null) run('INSERT INTO woda_stany(odczyt_id,licznik_id,stan,udzial) VALUES (?,?,?,?)', [ids[d], l.id, x.stany[i], d === ostatni ? x.udzial : null]); }); }
      if (rz) { const R = {odczyt_id: ids[rz.odczyt], faktura: rz.faktura, data_faktury: rz.data_faktury, okres_od: rz.okres_od, okres_do: rz.okres_do, m3: rz.m3, netto: rz.netto, sposob: rz.kwota_wspolna ? 'stala' : 'liczniki', kwota_wspolna: rz.kwota_wspolna}; wpiszRozliczenie(R, policz(R)); } });
    await save(); show('woda_odczyty');
  } catch (e) { alert('Nie udało się wczytać arkusza: ' + e.message); }
}

/* ---------- ekran: liczniki ---------- */
function viewLiczniki() {
  const lok = lokale(), L = liczniki(true);
  const razemTxt = l => { const k = lok[l.nr]; if (l.typ !== 'kiosk' || !k) return '';
    const inne = L.filter(x => x !== l && x.typ === 'kiosk' && lok[x.nr] && lok[x.nr].grupa === k.grupa).map(x => x.nr);
    return (k.ces ? `<br><span class="muted">cesja: ${esc(k.ces)} – płaci za wodę</span>` : '') + (inne.length ? `<br><span class="muted">razem z kioskiem ${inne.join(', ')} (jedna faktura)</span>` : ''); };
  $('#view').innerHTML = `<div class="bar"><h2>Liczniki</h2><button class="b sec" id="wDodK">+ Licznik kiosku</button><button class="b sec" id="wDodW">+ Licznik wspólny</button><span class="muted">Jedynek: <b id="wJed">${L.filter(l => l.typ === 'kiosk' && l.aktywny && l.udzial).length}</b>. Zmiana działa dla nowych rozliczeń, zapisane się nie zmieniają.</span></div>
    <p class="muted">Bez licznika: kiosk płaci tylko za wodę wspólną i nie ma go w odczycie na telefonie. Nierozliczany: bez odczytu, bez wody wspólnej i bez faktury.</p>
    <p class="muted">Kioski tego samego właściciela (albo cesjonariusza, gdy kiosk ma cesję) – według „Wspólnicy i lokale → Kioski i pomieszczenia” – dostają jedną fakturę, a próg liczy się od ich sumy. Zmiana właściciela w Kioskach od razu zmienia grupy.</p>
    <p>Faktura dopiero powyżej <input id="wLim" inputmode="decimal" style="width:80px;text-align:right" value="${fmtNum(limitFv())}"> zł netto (bieżący okres + bufor). Mniejsze kwoty czekają w buforze.</p>
    <div class="wrap"><table class="grid"><thead><tr><th>Licznik</th><th>Najemca</th><th>Ma licznik</th><th>Płaci za wodę wspólną (1/0)</th><th>Rozliczany</th></tr></thead><tbody>${L.map(l => `<tr><td><b>${esc(l.nazwa)}</b></td><td>${l.typ === 'wspolny' ? '<span class="muted">woda wspólna</span>' : esc((lok[l.nr] || {}).najemca || (lok[l.nr] || {}).co || '')}${razemTxt(l)}</td>
    <td>${l.typ === 'kiosk' ? `<input type="checkbox" data-m="${l.id}" ${l.ma_licznik ? 'checked' : ''}>` : ''}</td><td>${l.typ === 'kiosk' ? `<input type="checkbox" data-u="${l.id}" ${l.udzial ? 'checked' : ''}>` : ''}</td><td><input type="checkbox" data-a="${l.id}" ${l.aktywny ? 'checked' : ''}></td></tr>`).join('')}</tbody></table></div>`;
  const zm = (a, k) => root.querySelectorAll(`[data-${a}]`).forEach(c => c.onchange = () => { run(`UPDATE woda_liczniki SET ${k}=? WHERE id=?`, [c.checked ? 1 : 0, +c.dataset[a]]); save();
    // bez przerysowania ekranu – lista zostaje w tym samym miejscu
    $('#wJed').textContent = q("SELECT count(*) AS n FROM woda_liczniki WHERE typ='kiosk' AND aktywny=1 AND udzial=1")[0].n;
    clearTimeout(zm.t); zm.t = setTimeout(listaDlaTelefonu, 800); });
  zm('m', 'ma_licznik'); zm('u', 'udzial'); zm('a', 'aktywny');
  $('#wLim').onchange = e => { const v = liczba(e.target.value); if (v === null || v < 0) { alert('Podaj kwotę, np. 20,00.'); return viewLiczniki(); } run("INSERT OR REPLACE INTO ustawienia(klucz,wartosc) VALUES ('woda_limit',?)", [String(v)]); save(); viewLiczniki(); };
  const dodaj = (typ, nr, nazwa) => { if (q('SELECT 1 FROM woda_liczniki WHERE nazwa=?', [nazwa]).length) return alert(`Licznik „${nazwa}” już jest.`); dodajLicznik(typ, nr, nazwa); save(); viewLiczniki(); };
  $('#wDodK').onclick = () => { const n = prompt('Numer kiosku:'); if (n && /^\d+$/.test(n.trim())) dodaj('kiosk', +n, 'Kiosk ' + +n); };
  $('#wDodW').onclick = () => { const n = (prompt('Nazwa licznika wspólnego (np. WC):') || '').trim(); if (n) dodaj('wspolny', null, n); };
  listaDlaTelefonu();
}
return {migrate, listaDlaTelefonu, views: {woda: viewRozliczenia, woda_odczyty: viewOdczyty, woda_liczniki: viewLiczniki}, _test: {policz, rozbierzFakture, czytajFakture, importuj}};
};
