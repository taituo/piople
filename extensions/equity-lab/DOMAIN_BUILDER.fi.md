# Deep Research → Domain Pack — Piople-kehitysmenetelmä

**Yksi domain = yksi itsenäisesti asennettava paketti.** Käyttöliittymä on teksti tai puhekerros; Piople Core pysyy domain-riippumattomana.

## Kuusi vaihetta

1. **Deep Research.** Määrittele ongelma, hyötyjä, kilpailijat, viralliset lähteet ja niiden lisenssiehdot, arviointimittari, vaarat ja virheskenaariot. Älä suunnittele agentteja ennen kuin arvioit datan laatua ja mahdollisuutta mitata onnistumista.
2. **Domain Specification.** `domain.json`: domainId, identiteetit, realm, agenttiroolit, lupa-alueet, datasetit, datan saatavuusajat, tapahtumat, hyväksyntärajat, turvallisuusvaatimukset ja laatukriteerit.
3. **Minimal Agent Organization.** Yksi realm, vain tarpeelliset kontekstit ja pysyvät actor-id:t. Erota scout/strategi/evaluator/keskustelu rooleihin. Agentti on identiteetti; malli tai algoritmi on vaihdettava toteutus.
4. **Deterministic Evaluation.** Tee ennen LLM-agentteja riippumaton mittaristo ja testiaineisto. Varmista datan oikea saatavuushetki, jatkettavuus ja toistettavuus.
5. **Piople Adapter.** Muuta data/väitteet/päätökset oikeiksi `post`, `observe`, `work-request` jne. Core-operaatioiksi. Älä kirjoita suoraan Coren SQLite-tauluihin. Hallitse idempotenssi, käyttöoikeudet ja tapahtumien turvallinen uudelleenajo.
6. **Single Package.** Toimita `domain.json`, lähdekoodi, datan adapterit, evaluaattori, käyttöohjeet, tutkimusdokumentti, testit ja yksi asennuskomento. Merkitse keskeneräiset ominaisuudet selvästi.

## Siirtäminen muihin domaineihin

```
node src/cli.mjs new-domain --id climate-research --name 'Climate Research' --out /tmp/climate-research
```

Luo **tutkimus- ja testikehikon** uudelle domainille; se ei taio uutta toimivaa agenttijärjestelmää automaattisesti. Toteuta ensin datamalli ja riippumaton arviointi, sitten Piople-työnkulku ja vasta lopuksi LLM-strategiat.

## Rajapintasääntö

Kaksi tasoa pidetään erillään:

- **Domain engine**: tekee testattavaa työtä myös ilman kielimallia (equityssä paperibroker, aikaleimat, mittarit).
- **Piople integration**: identiteetit, tehtävät, kontekstit, keskustelu ja tapahtumaloki.

Tämä estää yksittäisen domainin logiikan vuotamisen yleiseen Piople-ytimeen. Tässä paketissa on jo asennin ja toimiva esimerkkidomain.

## Mikä olisi generoitavissa jatkossa?

Deep Research -tuotoksen pohjalta voi generoida **alustavan** domain manifestin ja rakennepohjan. Lopulliset data-adapterit ja riippumattomat testit pitää rakentaa ja todentaa erikseen. Tutkimusdokumentti ei yksin takaa, että tuotettu domain on turvallinen tai toimiva.
