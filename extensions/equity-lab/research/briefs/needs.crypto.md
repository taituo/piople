# Research needs: crypto (8 symbols, 2024-10-11…2026-10-10, user_csv)

10 open, 0 filed. Highest impact first. Paste each brief into a Deep Research tool, then file the answer:
`node src/cli.mjs research-ingest --out <out> --id <id> --file answer.md`

1. [ ] **data-licence**: Price data sources and their licences. All prices come from an unofficial Yahoo endpoint. Its terms may forbid automated or wider use, and its quality is unaudited.
2. [ ] **evaluation-method**: How long a live record must be to mean anything. The LLM trader and the rules are compared on a handful of live days; there is no stated sample size or significance method.
3. [ ] **corporate-actions**: Dividends, splits and delisted companies. The engine uses split-adjusted prices without dividends and only companies that exist today (survivorship), which inflates every backtest.
4. [ ] **llm-contamination**: Language-model leakage in market backtests. A model trained on the real tape can recall outcomes. The trader sees anonymised, rebased series; is that enough?
5. [ ] **costs-and-frictions**: Realistic trading costs and frictions. Fees are a flat 10 bps plus 5 bps slippage and a 1% volume cap for every market; real costs differ by venue, size and asset.
6. [ ] **calendar-and-hours**: Trading calendar, holidays and sessions. Bars are aligned only by date; the lab does not know holidays, half days, auctions or the exact time a close is final.
7. [ ] **fundamentals-news**: Fundamentals, news and disclosures as inputs. No agent sees earnings, news or exchange releases; every decision rests on prices alone.
8. [ ] **benchmarks**: Proper benchmarks and reference portfolios. The benchmark is an equal-weight basket of the same ten names; it is not an investable index.
9. [ ] **regulation-tax**: Regulation and tax boundaries. Today everything is paper and no advice is given; the boundary to publishing results or later using real money is undefined.
10. [ ] **nft-market-model**: A realistic NFT paper-trading model. NFTs have floor prices, not OHLCV; liquidity, wash trading and fees break the current broker.

---

# Deep Research brief: Price data sources and their licences
Context: an open-source paper-trading lab (rule-based strategies plus a language-model trader, real daily prices, no live orders) for major crypto assets (24/7, USD pairs).
Why this matters: All prices come from an unofficial Yahoo endpoint. Its terms may forbid automated or wider use, and its quality is unaudited.

Question:
Which data sources can legally and practically supply daily OHLCV for major crypto assets (24/7, USD pairs) to a small open-source paper-trading project that runs automatically and may publish results? Compare official sources (centralised exchanges / exchange data, regulators), free APIs and low-cost vendors on licence terms, history depth, adjustments (splits, dividends), delisted securities, latency, rate limits and price. State clearly whether the unofficial Yahoo chart endpoint is acceptable and what the realistic alternatives are.

Format of the answer (it will be filed and read by a program and a person):
1. "Summary": at most 10 lines with the decision-relevant conclusion.
2. "Sources": a table: name | URL | licence/terms (can it be used for a personal automated research project? redistribution?) | update frequency | cost | last checked date.
3. "Numbers": every figure with its source and date; mark estimates as estimates.
4. "Uncertainties and conflicts between sources".
5. "Recommendation": the concrete choice for a small open-source paper-trading lab, and what to do first.
6. A final fenced JSON block with the machine-readable core of the answer.
Cite primary sources (exchange, regulator, data vendor terms) over blogs. Do not give investment advice.

---

# Deep Research brief: How long a live record must be to mean anything
Context: an open-source paper-trading lab (rule-based strategies plus a language-model trader, real daily prices, no live orders) for major crypto assets (24/7, USD pairs).
Why this matters: The LLM trader and the rules are compared on a handful of live days; there is no stated sample size or significance method.

Question:
What is the proper statistical method to decide whether a trading strategy (including an LLM-driven one) has real skill versus an equal-weight benchmark, given daily returns? Cover required track-record length for a given Sharpe difference, deflated Sharpe ratio, multiple-testing correction when ten or more strategies are compared, bootstrap tests, walk-forward and combinatorial purged cross-validation. Give formulas, worked numbers for a 1.0 vs 1.5 Sharpe difference, and a minimal checklist implementable in about 200 lines of JavaScript.

Format of the answer (it will be filed and read by a program and a person):
1. "Summary": at most 10 lines with the decision-relevant conclusion.
2. "Sources": a table: name | URL | licence/terms (can it be used for a personal automated research project? redistribution?) | update frequency | cost | last checked date.
3. "Numbers": every figure with its source and date; mark estimates as estimates.
4. "Uncertainties and conflicts between sources".
5. "Recommendation": the concrete choice for a small open-source paper-trading lab, and what to do first.
6. A final fenced JSON block with the machine-readable core of the answer.
Cite primary sources (exchange, regulator, data vendor terms) over blogs. Do not give investment advice.

---

# Deep Research brief: Dividends, splits and delisted companies
Context: an open-source paper-trading lab (rule-based strategies plus a language-model trader, real daily prices, no live orders) for major crypto assets (24/7, USD pairs).
Why this matters: The engine uses split-adjusted prices without dividends and only companies that exist today (survivorship), which inflates every backtest.

Question:
For major crypto assets (24/7, USD pairs), how large is the distortion from ignoring dividends and from survivorship bias (only today's constituents) over 2015-2026? Give published estimates, and describe the cheapest correct way to include total return and delisted securities (data fields, vendors, point-in-time constituent lists) for this universe.

Format of the answer (it will be filed and read by a program and a person):
1. "Summary": at most 10 lines with the decision-relevant conclusion.
2. "Sources": a table: name | URL | licence/terms (can it be used for a personal automated research project? redistribution?) | update frequency | cost | last checked date.
3. "Numbers": every figure with its source and date; mark estimates as estimates.
4. "Uncertainties and conflicts between sources".
5. "Recommendation": the concrete choice for a small open-source paper-trading lab, and what to do first.
6. A final fenced JSON block with the machine-readable core of the answer.
Cite primary sources (exchange, regulator, data vendor terms) over blogs. Do not give investment advice.

---

# Deep Research brief: Language-model leakage in market backtests
Context: an open-source paper-trading lab (rule-based strategies plus a language-model trader, real daily prices, no live orders) for major crypto assets (24/7, USD pairs).
Why this matters: A model trained on the real tape can recall outcomes. The trader sees anonymised, rebased series; is that enough?

Question:
What does the research literature (2023-2026) say about look-ahead bias and memorisation when language models are used for trading or forecasting, and which mitigations are proven: anonymisation, rebasing, date shifting, post-cutoff-only evaluation, synthetic series? How strong is the evidence that anonymising tickers and dates prevents recall, and what residual risks remain? Give papers with links.

Format of the answer (it will be filed and read by a program and a person):
1. "Summary": at most 10 lines with the decision-relevant conclusion.
2. "Sources": a table: name | URL | licence/terms (can it be used for a personal automated research project? redistribution?) | update frequency | cost | last checked date.
3. "Numbers": every figure with its source and date; mark estimates as estimates.
4. "Uncertainties and conflicts between sources".
5. "Recommendation": the concrete choice for a small open-source paper-trading lab, and what to do first.
6. A final fenced JSON block with the machine-readable core of the answer.
Cite primary sources (exchange, regulator, data vendor terms) over blogs. Do not give investment advice.

---

# Deep Research brief: Realistic trading costs and frictions
Context: an open-source paper-trading lab (rule-based strategies plus a language-model trader, real daily prices, no live orders) for major crypto assets (24/7, USD pairs).
Why this matters: Fees are a flat 10 bps plus 5 bps slippage and a 1% volume cap for every market; real costs differ by venue, size and asset.

Question:
What are realistic all-in trading costs for a small retail account in major crypto assets (24/7, USD pairs): broker commissions (name the real brokers a Finnish resident can use and their price lists), spreads, market impact for position sizes of 1,000-50,000 USD, financial transaction taxes or stamp duties, FX costs, and how they vary with liquidity. Give ranges in basis points per side, with sources, and a recommended default for a simulator.

Format of the answer (it will be filed and read by a program and a person):
1. "Summary": at most 10 lines with the decision-relevant conclusion.
2. "Sources": a table: name | URL | licence/terms (can it be used for a personal automated research project? redistribution?) | update frequency | cost | last checked date.
3. "Numbers": every figure with its source and date; mark estimates as estimates.
4. "Uncertainties and conflicts between sources".
5. "Recommendation": the concrete choice for a small open-source paper-trading lab, and what to do first.
6. A final fenced JSON block with the machine-readable core of the answer.
Cite primary sources (exchange, regulator, data vendor terms) over blogs. Do not give investment advice.

---

# Deep Research brief: Trading calendar, holidays and sessions
Context: an open-source paper-trading lab (rule-based strategies plus a language-model trader, real daily prices, no live orders) for major crypto assets (24/7, USD pairs).
Why this matters: Bars are aligned only by date; the lab does not know holidays, half days, auctions or the exact time a close is final.

Question:
For major crypto assets (24/7, USD pairs): trading hours, opening/closing auctions, holidays and half-days for 2025-2027, when the official closing price is final, and how to build a correct calendar programmatically from an authoritative source.

Format of the answer (it will be filed and read by a program and a person):
1. "Summary": at most 10 lines with the decision-relevant conclusion.
2. "Sources": a table: name | URL | licence/terms (can it be used for a personal automated research project? redistribution?) | update frequency | cost | last checked date.
3. "Numbers": every figure with its source and date; mark estimates as estimates.
4. "Uncertainties and conflicts between sources".
5. "Recommendation": the concrete choice for a small open-source paper-trading lab, and what to do first.
6. A final fenced JSON block with the machine-readable core of the answer.
Cite primary sources (exchange, regulator, data vendor terms) over blogs. Do not give investment advice.

---

# Deep Research brief: Fundamentals, news and disclosures as inputs
Context: an open-source paper-trading lab (rule-based strategies plus a language-model trader, real daily prices, no live orders) for major crypto assets (24/7, USD pairs).
Why this matters: No agent sees earnings, news or exchange releases; every decision rests on prices alone.

Question:
For major crypto assets (24/7, USD pairs), which sources provide point-in-time fundamentals, company announcements/exchange releases and news with usable licences and APIs, and what is the evidence that adding them to model-driven strategies improves out-of-sample results? Include how to avoid look-ahead (restated financials, publication timestamps).

Format of the answer (it will be filed and read by a program and a person):
1. "Summary": at most 10 lines with the decision-relevant conclusion.
2. "Sources": a table: name | URL | licence/terms (can it be used for a personal automated research project? redistribution?) | update frequency | cost | last checked date.
3. "Numbers": every figure with its source and date; mark estimates as estimates.
4. "Uncertainties and conflicts between sources".
5. "Recommendation": the concrete choice for a small open-source paper-trading lab, and what to do first.
6. A final fenced JSON block with the machine-readable core of the answer.
Cite primary sources (exchange, regulator, data vendor terms) over blogs. Do not give investment advice.

---

# Deep Research brief: Proper benchmarks and reference portfolios
Context: an open-source paper-trading lab (rule-based strategies plus a language-model trader, real daily prices, no live orders) for major crypto assets (24/7, USD pairs).
Why this matters: The benchmark is an equal-weight basket of the same ten names; it is not an investable index.

Question:
For major crypto assets (24/7, USD pairs), which investable benchmarks (indices, ETFs, total-return versions) should a paper strategy be compared against, how do they differ in construction and cost, and where can their daily history be obtained under what terms?

Format of the answer (it will be filed and read by a program and a person):
1. "Summary": at most 10 lines with the decision-relevant conclusion.
2. "Sources": a table: name | URL | licence/terms (can it be used for a personal automated research project? redistribution?) | update frequency | cost | last checked date.
3. "Numbers": every figure with its source and date; mark estimates as estimates.
4. "Uncertainties and conflicts between sources".
5. "Recommendation": the concrete choice for a small open-source paper-trading lab, and what to do first.
6. A final fenced JSON block with the machine-readable core of the answer.
Cite primary sources (exchange, regulator, data vendor terms) over blogs. Do not give investment advice.

---

# Deep Research brief: Regulation and tax boundaries
Context: an open-source paper-trading lab (rule-based strategies plus a language-model trader, real daily prices, no live orders) for major crypto assets (24/7, USD pairs).
Why this matters: Today everything is paper and no advice is given; the boundary to publishing results or later using real money is undefined.

Question:
For a Finnish resident (Vero.fi virtual currency guidance): when does publishing model-generated portfolio results or letting people follow them become regulated investment advice or a financial service in Finland/EU (MiFID II, FIN-FSA guidance)? Summarise the tax treatment of gains for the asset type and what records are needed. Mark what is not legal advice and what requires a lawyer.

Format of the answer (it will be filed and read by a program and a person):
1. "Summary": at most 10 lines with the decision-relevant conclusion.
2. "Sources": a table: name | URL | licence/terms (can it be used for a personal automated research project? redistribution?) | update frequency | cost | last checked date.
3. "Numbers": every figure with its source and date; mark estimates as estimates.
4. "Uncertainties and conflicts between sources".
5. "Recommendation": the concrete choice for a small open-source paper-trading lab, and what to do first.
6. A final fenced JSON block with the machine-readable core of the answer.
Cite primary sources (exchange, regulator, data vendor terms) over blogs. Do not give investment advice.

---

# Deep Research brief: A realistic NFT paper-trading model
Context: an open-source paper-trading lab (rule-based strategies plus a language-model trader, real daily prices, no live orders) for major crypto assets (24/7, USD pairs).
Why this matters: NFTs have floor prices, not OHLCV; liquidity, wash trading and fees break the current broker.

Question:
How should a paper-trading simulator model NFT markets realistically? Cover data sources (Reservoir, OpenSea, Blur, others: terms, rate limits, cost), floor vs. trait-adjusted prices, listing/offer mechanics, marketplace fees and creator royalties, wash-trading detection, liquidity measures, the time and price to actually exit a position, and academic or industry evidence on return and risk of NFT collections. Recommend a minimal broker model with parameters.

Format of the answer (it will be filed and read by a program and a person):
1. "Summary": at most 10 lines with the decision-relevant conclusion.
2. "Sources": a table: name | URL | licence/terms (can it be used for a personal automated research project? redistribution?) | update frequency | cost | last checked date.
3. "Numbers": every figure with its source and date; mark estimates as estimates.
4. "Uncertainties and conflicts between sources".
5. "Recommendation": the concrete choice for a small open-source paper-trading lab, and what to do first.
6. A final fenced JSON block with the machine-readable core of the answer.
Cite primary sources (exchange, regulator, data vendor terms) over blogs. Do not give investment advice.

