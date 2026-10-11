Do a deep research report for the following. Paste-ready; nothing else is needed.

## Context
I run a small open-source paper-trading lab (no real money, no live orders, no investment advice to anyone). It runs automatically every weekday on a home server in Finland. It simulates 10 rule-based strategies and one language-model-driven strategy on daily prices of 10 Nasdaq Helsinki large caps: Nokia (NOKIA.HE), Sampo (SAMPO.HE), Kone (KNEBV.HE), Neste (NESTE.HE), UPM (UPM.HE), Fortum (FORTUM.HE), Elisa (ELISA.HE), Stora Enso (STERV.HE), Wärtsilä (WRT1V.HE) and Nordea (NDA-FI.HE). The history covers about 2 years of daily open, high, low, close and volume. Orders are simulated at the next day's open with a flat 10 bps fee, 5 bps slippage and a cap of 1% of daily volume. I may later publish the results (code and numbers) openly, but I will not sell data or give advice.

Today all prices come from the unofficial Yahoo Finance chart endpoint (query1.finance.yahoo.com/v8/finance/chart). Prices are split-adjusted but not dividend-adjusted, and only companies that exist today are included.

## What I need to decide
1. Price data. Which data sources can legally and practically supply daily OHLCV for Nasdaq Helsinki stocks to a project like this (automated, personal, possibly publishing derived results)? Compare official sources (Nasdaq Nordic / Nasdaq Helsinki data products and licences), regulators, low-cost vendors and free APIs on: licence terms (automated use, storage, redistribution of derived results), history depth, adjustments (splits, dividends), delisted companies, latency, rate limits, price in EUR. State clearly whether the unofficial Yahoo endpoint is acceptable for this use and what its terms actually say. Give the realistic alternatives and rank them.
2. Dividends and survivorship. How large is the distortion from ignoring dividends (Finnish large caps pay high dividends) and from using only today's companies, over roughly 2015-2026? Give published estimates, and the cheapest correct way to include total return and delisted or merged companies (data fields, vendors, point-in-time index constituent lists such as OMXH25 changes).
3. Costs. What are realistic all-in trading costs for a small retail account in Helsinki stocks: named brokers that a Finnish resident can use (for example Nordnet, Danske Bank, OP, Aktia, Interactive Brokers) with their current price lists, typical spreads for these ten stocks, market impact for positions of 1,000 to 50,000 EUR, and any transaction taxes. Give ranges in basis points per side and a recommended default for a simulator.

## How to research
Prefer primary sources: Nasdaq Nordic and Nasdaq Helsinki pages and data licence documents, FIN-FSA and ESMA, vendor terms of service, broker price lists, and peer-reviewed papers or central bank and exchange research. Quote licence wording exactly where it decides the answer, with the link and the date you read it. Treat blogs and forum posts as weak evidence and say so. If sources conflict or a term cannot be verified, say that instead of guessing. Do not give investment advice and do not recommend any security.

## Format of the answer
Write the Summary in Finnish and everything else in English. Use exactly these sections:
1. Summary: at most 10 lines, with the decision-relevant conclusions for questions 1-3.
2. Sources: a table with columns: name | URL | licence/terms (can it be used for an automated personal research project? redistribution of derived results?) | update frequency | cost | last checked date.
3. Numbers: every figure with its source and date; mark estimates as estimates.
4. Uncertainties and conflicts between sources.
5. Recommendation: the concrete choice for this lab and what to do first, in order.
6. A final fenced JSON block with the machine-readable core: {"dataSources":[{"name","url","licenceAllowsAutomatedUse","allowsRedistributingDerived","cost","adjustments","delisted"}],"recommended","dividendDistortionPctPerYear":{"low","high","source"},"costsBpsPerSide":{"low","typical","high"},"openQuestions":[]}
