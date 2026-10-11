# Piople Equity Research — Deep Research -tiivistelmä

Päivitetty: 2026-10-11. Tämä on **toteutuksen taustamuistio**, ei kattava markkinakatsaus tai sijoitusneuvo.

## Mitä järjestelmän on tarkoitus oppia?

Hypoteesi: monen erikoistuneen strategian organisaatio voi auttaa tunnistamaan, missä markkinatilanteissa tietyt lähestymistavat toimivat. Tämä on todistettava ennakkoon lukitulla kokeella; ajan kulumista tai kymmenen agentin konsensusta ei saa sekoittaa parempaan ennustuskykyyn.

Ensimmäinen tavoite on tutkimusinfrastruktuuri: objektiivinen paperisalkkujen mittaus, pysyvät identiteetit ja aikaleimattu päätöshistoria. Vasta sen jälkeen kannattaa kokeilla LLM-pohjaista hypoteesien kehittämistä.

## Datan saatavuus ja alkuperä

- Ensiversiossa käyttäjä antaa päiväkohtaiset OHLCV-tiedot. Paikallinen CSV ei ole itsessään auditoitu, ja historiallisen tiedon point-in-time-ominaisuudet on käyttäjän vastuulla.
- Yhdysvaltain SEC:n EDGAR tarjoaa ilmaisen yritysraportti- ja XBRL-datan rajapinnan; siinä on käyttökäytäntöjä ja saatavuusaikaan liittyviä rajoituksia. Lähde: https://www.sec.gov/search-filings/edgar-application-programming-interfaces
- Pohjoismaisessa pörssidatassa on selvitettävä ajantasaiset lisensointi- ja jälleenjakeluoikeudet ennen automaattisen syötteen rakentamista.
- Tätä versiota ei pidä käyttää todellisen livekaupankäynnin päätösautomaattina; yritystapahtumat, osingot, splitit, delistaukset ja selviytymisharha ovat toteuttamatta.

## Mittari, kontrollit, tilastollinen kelpoisuus

- Kontrollit: käteinen ja tasapainotettu osakekori; kaikille sama data ja sama aloituspääoma.
- Mitattavat: tuotto, Sharpe (0-riskitön korko), volatiliteetti, maksimitappio, vaihto, arvioidut kulut sekä hajautus strategioiden välillä.
- Kaupat toteutetaan aina signaalipäivää **seuraavan** päivän avauksessa.
- Synteettinen data on vain tekninen demo. Oikeissa kokeissa tarvitaan riittävän pitkät, etukäteen määritetyt out-of-sample- ja walk-forward-jaksot, realistiset kaupankäynti- ja vaikutuskustannukset sekä osinkojen ja poistuneiden osakkeiden huomiointi.
- Tulosten valikointi monien kokeiden jälkeen aiheuttaa data snooping -riskin. Paperikaupankäynti tulevalla datalla auttaa, mutta ei yksin todista ylituottoa.

## Organisaatio ja oikeudet

- Jokaisella strategialla on Pioplessa yksityinen case; muut strategiat eivät kuulu siihen.
- Riippumaton arvioija lukee **ulkoista, tarkistettua auditointilokia**, ei strategioiden itsensä raportoimia tuottoja.
- Keskusteluagentti saa vastata ihmisen kysymyksiin, mutta ei muuttaa arvioita tai lähettää oikeita toimeksiantoja.
- Piople Core enforceaa case-jäsenyydet ja valtuudet. Extension käyttää samaa `runOp`-rajapintaa kuin Core CLI/MCP.

## Virheriskit

1. **Lookahead**: tulevat hinnat tai raportit päätyvät mallin koulutukseen/ohjeistukseen. Torjunta: seuraavan päivän avaus ja historiatestit; täydellinen point-in-time-datamalli ei vielä ole mukana.
2. **Väärä toteutushinta**: päiväpalkin avaus ei aina ole realistinen toteutushinta varsinkin pienivaihtoisissa osakkeissa. Torjunta: palkkio ja yksinkertaistettu liukuma, myöhemmin order book / volume profile.
3. **Tulosten jälkikäteen parantelu**: agentti kirjoittaa menneet ennusteensa uudestaan. Torjunta: paikallinen hash-ketju ja Pioplen append-only-tapahtumat. Hash-ketju ei ole kryptografisesti ulkopuolisesti ankkuroitu.
4. **Prosessin kaatuminen**: uusi käynnistys kahdentaa tapahtumat. Torjunta: samat päivä+agentti-idempotenssiavaimet jokaisella synkronoinnilla.
5. **LLM:n sepittäminen**: erota strukturoitu paperibroker agentin tekstimuotoisista perusteluista; LLM ei saa itse raportoida voittaneensa.
6. **Liiallinen markkinointiväite**: keinotekoinen tuotto ei ole todellinen sijoitustulos.

## Sääntely

EU MiFID II:ssa sijoitusneuvonnan tunnusmerkkeihin kuuluu henkilökohtainen suositus rahoitusvälinettä koskevaan transaktioon. Yleisölle suunnattuihin sijoitussuosituksiin voi liittyä MAR:n läpinäkyvyysvaatimuksia. Julkinen tai kaupallinen käyttöönotto vaatii erillisen oikeudellisen arvioinnin.

Lähteet:
- https://www.esma.europa.eu/publications-and-data/interactive-single-rulebook/mifid-ii/article-4-definitions
- https://www.esma.europa.eu/press-news/esma-news/requirements-when-posting-investments-recommendations-social-media

## Piople-teknologia

Katsottu: https://github.com/taituo/piople ; sovellus odottaa Pioplen lokakuussa 2026 havaittua `src/core/index.ts`, `src/ops.ts`, `src/hosts/host.ts` -rakennetta. Coren rajapinta ei ole versionoitu vakaa julkinen SDK, joten päivitykset voivat vaatia adapterin muuttamista.

## Avoimet kysymykset ennen tuotantokäyttöä

Markkinadatan lisenssi; oikean osakesalkun yritystapahtumat; millainen sijoitushorisontti; kontrollistrategiat; kuinka strategioiden ehdottamat muutokset hyväksytään; agenttien LLM-kustannus; audit-lokin ulkoinen ankkurointi; yksittäisen Core-DB:n skaala; kaupallisen palvelun oikeudelliset rajat.
