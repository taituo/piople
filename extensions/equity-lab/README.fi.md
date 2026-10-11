# Piople Equity Research — yksi asennettava domainpaketti

**Versio 0.2.0 · päivitetty 11.10.2026.** Tämä on paperisijoittamisen tutkimusympäristö ja ensimmäinen toteutus metodille **Deep Research → Domain Pack**.

**Status:** paperikauppamoottori ja paikalliset testit toimivat; Piople-integraatiolla on sopimustestit mock-ytimellä. Pioplen varsinaista Core-instanssia ei saatu ajettua testiympäristössä, jossa oli Node 22.16 ja ei verkkoyhteyttä kloonata repo (Piople edellyttää Node >=22.19). Käyttöönotto oikeassa Pioplessa tarvitsee vielä ensimmäisen smoke-testin käyttäjän ympäristössä. Älä väitä sitä julkaisuvalmiiksi tuotantointegraatioksi.

## Mitä paketissa on?

- `domain.json`: domainin identiteetti, agenttiroolit, rajapinnat, käyttöoikeuksien suunnitelma ja laatukriteerit.
- `src/`: kymmenen sääntöpohjaista strategia-agenttia, paperibroker, arvioija, auditointi, CLI, Piople Core -adapteri ja Host-keskusteluagentti.
- `research/equity-research.fi.md`: tutkimusmuistio datasta, verifioinnista, kilpailuympäristöstä, riskeistä ja sääntelystä.
- `DOMAIN_BUILDER.fi.md`: uudelleenkäytettävä tapa rakentaa muitakin domaineja.
- `test/`: moottorin ja Piople-protokollan sopimustestit.
- `results/demo/`: valmiiksi generoitu täysin synteettinen demo.

## Edellytykset

- Pioplen paikallinen GitHub-checkout: https://github.com/taituo/piople (README: versio 0.0.1, master, tarkistettu 11.10.2026).
- Sama Node.js kuin Piople käyttää, vähintään **22.19.0**.
- Hakemisto, jossa Pioplen SQLite-kanta voidaan luoda/käyttää; esimerkiksi `mkdir -p /path/to/piople/data`.
- Ei riippuvuutta maksullisesta markkinadatasta, LLM-rajapinnasta tai välittäjästä.

## Yhden komennon asennus Piopleen

Pura tämä paketti haluamaasi hakemistoon. Avaa terminaali **paketin juuressa** ja vaihda polut vastaamaan omaa Piople-asennusta:

```sh
node src/cli.mjs install --piople-root /path/to/piople --db /path/to/piople/data/p.sqlite --owner human:me
```

Asennin kopioi domainin hakemistoon `/path/to/piople/extensions/equity-lab`, luo demon, rekisteröi Piopleen yhden realmin, 10 strategia-agenttia, yhden riippumattoman arvioijan ja yhden keskusteluagentin, luo niiden yksityiset caset ja synkronoi historian Pioplen kautta. **Pioplen ydintiedostoja ei muuteta.**

- Toinen asennus ei korvaa vanhaa laajennusta ilman `--force true` -valintaa; tulokset säilyvät myös force-kopioinnissa.
- Jos asennus keskeytyy, toista asennus tai `sync-piople`: Piople-tapahtumille käytetään vakaita avaimia.
- Jos et halua kopioida pakettia Pioplen hakemistoon, käytä suoraan `setup` + `sync-piople` samalla parametrisoinnilla.

## Käynnistä Piople-keskusteluagentti

```sh
node /path/to/piople/extensions/equity-lab/src/cli.mjs start \
  --piople-root /path/to/piople \
  --db /path/to/piople/data/p.sqlite \
  --owner human:me \
  --out /path/to/piople/extensions/equity-lab/results/demo
```

Pidä tämä prosessi käynnissä, kun haluat keskustella Pioplen sisältä. Toisessa terminaalissa voit lähettää tekstin Pioplen omalla CLI:llä:

```sh
cd /path/to/piople
node src/cli/main.ts --db ./data/p.sqlite --as human:me post --context equity-research-desk --text 'kuka on paras?'
node src/cli/main.ts --db ./data/p.sqlite --as human:me events --context equity-research-desk
```

Tarkista Core-integraation asennus- ja käyttöoikeussopimus omassa ympäristössä:

```sh
node src/cli.mjs doctor --piople-root /path/to/piople --db /path/to/piople/data/p.sqlite --owner human:me
```

`doctor` lukee todellisen Pioplen Core-operaatioilla domainin 13 kontekstia, testaa agenttien omien casejen lukuoikeudet ja varmistaa, että yhden strategian pääsy toisen yksityiseen caseen evätään. Se ei ole täydellinen tuotantotestaus.

Agentin vastaukset tulevat samaan Piople-kanavaan. **Puhe ei ole vielä sisäänrakennettu**, mutta Pioplen MCP/HTTP-kanavaa käyttävä puheentunnistus ja puhesynteesi voivat käyttää samaa keskustelua ilman erillistä graafista käyttöliittymää.

## Paperikauppa omalla datalla

CSV-muoto: `date,symbol,open,high,low,close,volume`. Jokaisella kaupankäyntipäivällä samat symbolit ja järkevät OHLCV-hinnat. Historiallista raakaa markkinadataa ei haeta automaattisesti.

```sh
node src/cli.mjs run --csv /path/to/prices.csv --out results/own
node src/cli.mjs sync-piople --out results/own --piople-root /path/to/piople --db /path/to/piople/data/p.sqlite --owner human:me
node src/cli.mjs start --csv /path/to/prices.csv --out results/own --piople-root /path/to/piople --db /path/to/piople/data/p.sqlite --owner human:me --interval-sec 60
```

`start --csv` tarkistaa uudet hinnat minuutin välein ja synkronoi uuden päivän. Käytä eri `--out`-hakemistoa kuin synteettisessä demossa; demon ja oikean datan historiaa ei voi sekoittaa. Jos yhtä `--out`-hakemistoa käyttää monta prosessia samaan aikaan, tiedostolukitus puuttuu tästä versiosta — käytä vain yhtä kirjoittajaa.

## Pelkkä laboratorio ilman Pioplea

```sh
npm test
node src/cli.mjs demo --out results/demo
node src/cli.mjs report --out results/demo
node src/cli.mjs verify --out results/demo --csv results/demo/synthetic-prices.csv
node src/cli.mjs ask --out results/demo --question 'kuka on paras?'
node src/cli.mjs chat --out results/demo
```

## Rajaukset ja turvallisuus

Tämä on **paper-only**. Ei välittäjän tunnuksia eikä oikean kaupan rajapintaa. Strategiat ovat algoritmeja (ei LLM), arvioija on deterministinen eikä agentti voi muuttaa sen laskukaavoja keskustelussa. Ei käsittele osinkoja, splittejä, poistuneita yrityksiä, kattavaa pörssikalenteria eikä täyttä point-in-time-fundamentaalidataa. Palkkiot, likviditeetti ja liukuma ovat yksinkertaistettuja. Ei todisteita ylituotosta eikä sijoitusneuvoja.

Hash-ketju auttaa löytämään muuttuneen historian mutta ei suojaa sitä henkilöltä, joka pystyy laskemaan koko ketjun uudelleen. Piople Core käyttää append-only-eventtejä ja omia roolirajojaan. **Piople-yhteyden käyttö ei itsessään tee tätä palvelusta tuotantotason auditointijärjestelmää.**

## Uusi domain samalla menetelmällä

```sh
node src/cli.mjs new-domain --id climate-research --name 'Climate Research' --out /tmp/climate-research
```

Tämä luo uuden domainin **tutkimus- ja testipohjan**, ei automaattisesti valmista algoritmista ratkaisua. Katso `DOMAIN_BUILDER.fi.md`.
