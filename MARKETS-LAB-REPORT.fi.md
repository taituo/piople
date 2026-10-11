# Markets Lab — raportti 2026-10-11

Kolme paperimarkkinaa (us, fi, crypto) pyörii k3s:ssä namespacessa `piople-equity`: `scripts/k8s-equity.sh`, manifestit `deploy/k8s/equity-*.yaml`,
koodi `extensions/equity-lab` (domain-paketti v0.2 → 0.3), puhe: `scripts/pio-equity <universe> say|read|trader|log`.

## Mikä toimii (todennettu)
- Paketti ajettiin ensin ilmanmuutoksia: omat testit, Core-synkka (`doctor` PASS), uudelleensynkka ilman duplikaatteja.
- Oikea data: Yahoo, 10 USA-osaketta (501 pv), 10 Helsinki-osaketta (500 pv), 8 kryptoa (730 pv). CronJob hakee uudet päivät.
- Blind-LLM-trader (`muse-spark-1.3-contributor`, effort low; Desk: `deepseek-v4-flash`): näkee anonyymit rebasatut sarjat, ei tikkereitä eikä päivämääriä. Kaikissa kolmessa universumissa
  tehty oikea päätös, joka näkyy traderin omassa casessa perusteluineen (`scripts/pio-equity us trader`).
- Jev-portti (`typesafe/jev-1.13-20260917`): rauhallinen päivä → ei herätetä mallia (kirjataan hold), epätavallinen → herätetään.
  Ensimmäinen päätös tehdään aina; portti rikki = kysytään mallilta. Testattu elävää Jeviä vastaan kolmella päivällä.
- Desk vastaa mallilla ja varoittaa luvuista, joita ei löydy laskennasta (löysi oikean virheen; väärä hälytys 25 % vs 0,25 korjattu).
- Benchmark korjattu (equal_weight ei enää kaupitse päivittäin: 2523 → ~230 kauppaa). Testejä 24, kaikki läpi.

## Vajaata / huomioita
1. Traderin ensimmäinen kauppa tapahtuu vasta seuraavana päivänä (päätös sulkemisesta, täyttö seuraavan avauksessa). Tulosta ei ole vielä:
   pisteytys alkaa elävistä päivistä, joten merkitystä saa vasta viikkojen/kuukausien jälkeen. Kaikki muut strategiat ovat takautuvia.
2. Malli on hidas ja epädeterministinen: yksi päätös 1–4 min (päättelytokenit), ja sama prompt (sama promptHash, lämpötila 0) antoi eri painot kahdella ajolla.
   Päätökset kirjataan, joten tulos on toistettavissa vain ledgeristä, ei uudelleenkutsulla.
3. Käynnistys odottaa ensimmäistä päätöstä (jopa minuutteja) ennen kuin Desk vastaa.
4. Jevin `confidence` on sen valinnan varmuus, ei "merkittävyys"; kynnys on nyt valinta desk/none. Kalibroitava mitatulla datalla (kuten reititys).
5. Yahoo on epävirallinen lähde; osinkoja, poistuneita yhtiöitä ja Helsingin pörssipäiviä (omat lomat) ei mallinneta. Krypto 24/7 (periodsPerYear 365).
6. Gateway-avain ja Jev-avain on kopioitu piople-desk-namespacesta secretiin `equity-keys`.
7. `._*`-tiedostot ja zip ovat edelleen repon juuressa; mitään ei ole commitoitu.

## Seuraavaksi
- NFT-brokeri (floor-hinta, 2,5 % + royalty, likviditeetti, wash trading) — oma broker-malli ja datalähde (Reservoir/OpenSea, avain). Deep Research (Gemini) ensin.
- Walk-forward ja synteettiset stressihistoriat (vain testaukseen, ei pisteytettyyn ledgeriin).
- Strategiat oikeiksi Host-agenteiksi, jotka perustelevat päätöksensä assessorille.
- Jevin portin kalibrointi; mallivalinta nopeammaksi (ei-päättelymalli traderille).
