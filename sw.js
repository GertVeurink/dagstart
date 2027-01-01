/* Servicewerker voor Op Rij — zorgt dat de app werkt zonder bereik.
 *
 * Anders dan bij Nog Te Zien halen we hier eerst het netwerk en pas daarna de
 * cache. Reden: deze app wordt nog geregeld aangepast, en met cache-eerst blijf
 * je op de telefoon een oude versie zien zonder te snappen waarom. Netwerk-eerst
 * kost een seconde bij het openen en is verder onzichtbaar.
 *
 * De briefing (briefing.json) en de ingesproken mp3 worden hier wél bewaard,
 * en dat is met opzet: zo kun je in de trein zonder bereik de briefing van die
 * ochtend nog lezen en beluisteren. De app haalt hem altijd eerst vers op.
 *
 * Je eigen gegevens zitten hier niet in. Die staan in de opslag van de browser zelf
 * (localStorage) en verlaten de telefoon nooit — ook de cache hieronder bevat
 * alleen de app zelf: de pagina, het icoon en de manifest.
 */
/* De briefing, het archief en de opname komen sinds 4 oktober 2026 van GitHub
 * in plaats van van Netlify (zie DATA_BASIS in index.html). Die staan dus op een
 * ánder adres dan de app, en daar moest deze werker op aangepast worden: hij
 * liet alles van elders ongemoeid doorlopen naar het netwerk, waardoor de
 * briefing zonder bereik niet meer te lezen zou zijn. Juist in de trein.
 */
const DATA_HOST = 'raw.githubusercontent.com';
/* Hoe lang het netwerk de tijd krijgt voordat de cache het overneemt. Twee
   seconden: lang genoeg dat een gewone verbinding hem altijd wint, kort genoeg
   dat je er bij een trage niet naar zit te kijken. */
const NETWERK_GEDULD = 2000;
const VERSIE = 'oprij-4c1f810d';
const BESTANDEN = [
  './',
  './index.html',
  './manifest.webmanifest',
  './beeldmerk-masker.png',
  './icoon-180.png',
  './icoon-192.png',
  './icoon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSIE);
    /* `reload`: langs de tussenopslag van de browser. GitHub Pages zegt dat een
       bestand tien minuten hergebruikt mag worden, en dan kwam hier de vórige
       pagina onder het nieuwe versienummer terecht (1 januari 2027). */
    await cache.addAll(BESTANDEN.map((b) => new Request(b, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const namen = await caches.keys();
    await Promise.all(
      namen.filter((n) => n.startsWith('oprij-') && n !== VERSIE)
           .map((n) => caches.delete(n))
    );
    /* Opnames van meer dan een week terug hoeven niet in de cache te blijven
       staan; dat scheelt een paar megabyte op de telefoon. */
    const cache = await caches.open(VERSIE);
    const grens = new Date(Date.now() - 7 * 864e5)
      .toISOString().slice(0, 10).replace(/-/g, '');
    for (const req of await cache.keys()) {
      const m = req.url.match(/audio\/(\d{8})\.mp3/);
      if (m && m[1] < grens) await cache.delete(req);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch { return; }
  const eigen = url.origin === self.location.origin;
  if (!eigen && url.hostname !== DATA_HOST) return;

  e.respondWith((async () => {
    const cache = await caches.open(VERSIE);
    /* Van ons eigen adres is het antwoord 'basic', van de gegevenshost
       'cors'. Beide mogen in de cache; een 'opaque' antwoord (een mislukte
       CORS-poging) niet, want dat is een leeg omhulsel.

       Deze belofte gaat nooit stuk -- een mislukte poging wordt `null`.
       Zonder die `catch` zou een verzoek dat we hieronder laten lopen een
       onafgehandelde afwijzing opleveren. */
    /* De pagina zelf vragen we altijd na bij GitHub (`no-cache`), anders geeft de
       browser hem tot tien minuten na een update nog uit zijn eigen
       tussenopslag. Is er niets veranderd, dan is het antwoord een paar bytes.
       Foto's en iconen niet: die veranderen zelden. */
    const isPagina = eigen && (req.mode === 'navigate' || url.pathname.endsWith('.html'));
    const netwerk = (isPagina ? fetch(req, { cache: 'no-cache' }) : fetch(req)).then((res) => {
      if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) {
        cache.put(req, res.clone());
      }
      return res;
    }).catch(() => null);
    /* Het ophalen mag doorlopen nadat we al geantwoord hebben: zo staat de
       verse versie in de cache voordat de app de volgende keer opengaat. */
    e.waitUntil(netwerk);

    const uitCache = await cache.match(req, { ignoreSearch: true });

    /* **De geduldgrens geldt alleen voor de app zelf, niet voor de gegevens.**
       Dat onderscheid ontbrak tot 11 november 2026 en kostte een ochtend: Gert
       meldde dat de briefing niet ververst was terwijl de Mac hem om 05:55
       keurig had opgehaald en gepubliceerd. De servicewerker gaf na twee
       seconden de cache terug -- en dat was die van gisteren.

       `cache.match(..., { ignoreSearch: true })` negeert de `?t=`, dus een
       briefing van een willekeurige eerdere dag telt als treffer. Voor de app
       zelf is dat precies de bedoeling (het is hetzelfde bestand), voor de
       briefing is het de verkeerde dag.

       Het kost ook niets om hier wél te wachten: de app tekent eerst de
       briefing uit localStorage (`briefingUitOpslag()`) en verwisselt hem
       zodra de verse binnen is. Je kijkt dus nooit naar een leeg scherm, en
       daarmee verviel de enige reden voor die grens.

       Voor de app zelf blijft hij staan -- zie het zwarte scherm hieronder. */
    if (eigen && uitCache) {
      /* Netwerk-eerst blijft het uitgangspunt -- deze app verandert vaak en
         je moet niet stilletjes een oude versie zien. Maar "eerst" is niet
         "hoe lang het ook duurt": tot 6 november 2026 wachtte de telefoon bij
         het opstarten op het hele bestand voordat er iets te zien was, en dat
         bestand groeide in een week van 115 naar 261 kB. Gert zag daardoor
         een zwart scherm bij het openen.

         Nu krijgt het netwerk NETWERK_GEDULD de tijd; daarna komt wat er in
         de cache staat op het scherm en wordt die op de achtergrond
         bijgewerkt. Je loopt dus hoogstens één keer openen achter, en alleen
         op een trage verbinding. */
      const res = await Promise.race([
        netwerk,
        new Promise((klaar) => setTimeout(() => klaar(null), NETWERK_GEDULD)),
      ]);
      return res || uitCache;
    }

    const res = await netwerk;
    if (res) return res;
    /* Hier komt de gegevenshost terecht als het netwerk écht niet lukt -- in
       de trein zonder bereik. Dan is de briefing van gisteren precies wat je
       wilt; trager zijn dan het netwerk is iets anders dan het missen. */
    if (uitCache) return uitCache;
    if (req.mode === 'navigate') {
      const index = await cache.match('./index.html');
      if (index) return index;
    }
    return Response.error();
  })());
});


/* ---------------------------------------------------------------------------
   Meldingen
   ---------------------------------------------------------------------------
   Het pushbericht van de Mac is leeg — met opzet. Zo hoeft er niets versleuteld
   te worden en ziet Apple alleen "wek deze app"; wát er aan de hand is haalt de
   servicewerker hier zelf op. De inhoud blijft dus tussen de Mac en dit toestel.

   iOS staat dit alleen toe als de app op het beginscherm staat. En er móet een
   melding verschijnen: laat je dat achterwege, dan trekt de browser de
   toestemming na een paar keer weer in. Daarom ook een melding als het ophalen
   mislukt — dan maar een vage. */
/* Niet via raw.githubusercontent.com, en dat is geen willekeur.
   Raw houdt een bestand vijf minuten vast, en een pushbericht komt binnen een
   paar seconden aan — dus dat valt altijd binnen dat venster en de telefoon
   leest het vórige bestand. Op 20 oktober 2026 was dat meteen raak: de app las
   18:31 (leeg) terwijl er om 18:38 een melding klaarstond.
   De Contents-API van GitHub staat op max-age 60 en is dus wél vers. Hij geeft
   de inhoud in base64 en is zonder sleutel beperkt tot zestig verzoeken per uur
   per adres — ruim genoeg, want hier komt alleen een pushbericht langs. */
const BREAKING_API = 'https://api.github.com/repos/GertVeurink/dagstart-data/contents/breaking.json?ref=main';
const BREAKING_RAW = 'https://raw.githubusercontent.com/GertVeurink/dagstart-data/main/breaking.json';

/* Sinds 5 december 2026 is breaking.json versleuteld (zie "De versleutelde
   briefing" in index.html en bron/kluis.py). De servicewerker kan niet bij
   localStorage; de app zet de code daarom ook in deze cache. */
async function ontsleutelBytes(bytes) {
  const b = new Uint8Array(bytes);
  if (!(b.length > 16 && b[0] === 68 && b[1] === 83 && b[2] === 86 && b[3] === 49)) return b;
  const c = await caches.open('dagstart-kluis');
  const r = await c.match('./kluis-code');
  if (!r) throw new Error('geen code');
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const schoon = (await r.text()).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, waarde = 0;
  const sl = [];
  for (const ch of schoon) {
    waarde = (waarde << 5) | abc.indexOf(ch);
    bits += 5;
    if (bits >= 8) { sl.push((waarde >>> (bits - 8)) & 255); bits -= 8; }
  }
  const k = await crypto.subtle.importKey('raw', new Uint8Array(sl), 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(4, 16) }, k, b.slice(16)));
}

async function haalBreaking() {
  let bytes;
  try {
    const a = await fetch(BREAKING_API, { cache: 'no-store' });
    if (!a.ok) throw new Error(a.status);
    const omhulsel = await a.json();
    bytes = Uint8Array.from(atob(omhulsel.content.replace(/\s/g, '')),
                            (c) => c.charCodeAt(0));
  } catch (err) {
    /* Raakt de limiet van zestig per uur vol, dan maar de oude route. */
    const a = await fetch(BREAKING_RAW, { cache: 'no-store' });
    bytes = new Uint8Array(await a.arrayBuffer());
  }
  return JSON.parse(new TextDecoder('utf-8').decode(await ontsleutelBytes(bytes)));
}

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let titel = 'Dagstart';
    let tekst = 'Er is iets binnengekomen.';
    let link = './';
    try {
      /* De tekst zit in het bericht zelf. Dat moest wel: een pushbericht zonder
         inhoud neemt Apple wél aan, maar levert hij niet af aan de app — dan
         toont iOS zelf een kale melding met alleen de appnaam en komt deze code
         er nooit aan te pas. Dat kostte op 20 oktober 2026 een avond zoeken. */
      const d = e.data ? e.data.json() : null;
      if (d && d.titel) {
        titel = d.titel;
        tekst = d.tekst || '';
        link = d.link || './';
      } else {
        /* Mocht er ooit tóch een leeg bericht aankomen: dan nog één poging. */
        const b = await haalBreaking();
        const items = (b && b.nieuw) || [];
        if (items.length) {
          titel = items[0].titel;
          tekst = items[0].bron + (items[0].tijd ? ' \u00b7 ' + items[0].tijd : '');
          link = items[0].link || './';
        }
      }
    } catch (err) {
      tekst = 'Ophalen mislukt \u00b7 ' + VERSIE;
    }
    await self.registration.showNotification(titel, {
      body: tekst,
      icon: './icoon-192.png',
      badge: './icoon-192.png',
      data: { link: link },
      /* **Elk bericht zijn eigen tag, sinds 12 november 2026.** Hiervóór stond
         hier één vaste tag, zodat een tweede melding de eerste verving in
         plaats van ernaast te komen — Gert wilde er weinig, geen stapel. Op
         22 oktober 2026 bleek dat vervangen bovendien stil te gaan, en daar
         kwam `renotify: true` voor.

         Hij meldde op 12 november dat hij meldingen "regelmatig mist", en dan
         is vervangen precies de verkeerde kant op: kwam er een tweede voordat
         hij de eerste gezien had, dan was de eerste wég. Nu blijven ze naast
         elkaar in het berichtencentrum staan tot hij ze aantikt.

         De tag komt uit de link en niet uit de klok: komt dezelfde melding
         door een herhaalde push twee keer binnen, dan blijft het er één. */
      tag: 'dagstart-' + (link || titel),
    });

    /* Een stipje op het app-icoon, dat blijft staan tot hij de app opent.
       Dit is het enige wat op iOS écht "blijft staan tot je het aanklikt":
       `requireInteraction` wordt daar genegeerd (WebKit-bug 258922), dus een
       banner die blijft hangen kan de app niet afdwingen -- dat is een
       instelling van de telefoon zelf (Bannerstijl: Aanhoudend).

       Zonder argument is het een vlaggetje zonder getal. Dat is genoeg: hoevéél
       er zijn staat in het scherm Meldingen, en een teller hier bijhouden zou
       een eigen geheugen in de servicewerker vragen. De app zet hem bij het
       openen op het echte aantal en wist hem als je ze gezien hebt. */
    try {
      if (self.navigator && 'setAppBadge' in self.navigator) {
        await self.navigator.setAppBadge();
      }
    } catch (e) {
      /* Oudere telefoon, of de toestemming is ingetrokken. De melding zelf is
         dan al getoond en dat is wat telt. */
    }
  })());
});

self.addEventListener('message', (e) => {
  if (e.data === 'versie?' && e.source) e.source.postMessage({ versie: VERSIE });
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    /* Naar het bericht zelf, niet naar de app. Daar is de melding voor: je tikt
       erop omdat je wilt weten wát er staat. Staat er geen adres bij, dan maar
       de app -- en is die al open, dan die naar voren. */
    const adres = (e.notification.data && e.notification.data.link) || './';
    if (adres !== './') return self.clients.openWindow(adres);
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of open) {
      if (c.url.includes(self.registration.scope)) return c.focus();
    }
    return self.clients.openWindow('./');
  })());
});
