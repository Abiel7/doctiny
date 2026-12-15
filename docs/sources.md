# Evaluation documents

Each test uses a fixed PDF. The [generator](../scripts/challenges.py) verifies the SHA-256 of every upstream PDF before extracting any page. Run `uv run scripts/challenges.py` to rebuild the inputs and thumbnails. It caches the original PDFs in `.cache-art/papers/`. Normal builds and local parsing use the files in the repository.

## Oslo and Bærum

[Download all six pages](../web/public/samples/oslo-baerum.pdf). This packet combines extracts from four municipal records. It starts with four pages that retain the original PDF text and ends with two image-only pages. A reader has to preserve Norwegian words, find the right column for a comma decimal, and keep a minus sign with its percentage.

| Page | Municipality | Source and PDF page | Test |
| --- | --- | --- | --- |
| 1 | Oslo | [Parkeringsnormer for bolig, næring og offentlig tjenesteyting, p. 3](https://www.oslo.kommune.no/get-file/110900/24b1da42f4364dfc1d9dd0cf74153b594deef0be25a29f85c34fd690b267daaa#page=3) | Three zones and a wide notes column. City council decision dated 14 December 2022. |
| 2 | Bærum | [Kommuneplanens arealdel 2022–42, dokumentid 6403470, p. 16](https://www.baerum.kommune.no/globalassets/om-barum-kommune/organisasjon/styrende-dokumenter/kommuneplan/arealdel/bestemmelser-og-retningslinjer---kommuneplanens-arealdel-2022-42---med-punkter-unntatt-rettsvirkning.pdf#page=16) | A shaded table with multi-line cells, spanning labels and a section reference. This version from June 2023 identifies provisions excluded from legal effect. |
| 3 | Oslo | [Bystyrets vedtak, sak 306, budsjett 2026, p. 19](https://www.oslo.kommune.no/get-file/1235033/f0ee8f93044a0bdfa53ff5381dc0fc42eb6dc49e8ecb9fc419a89e6c706199ef/#page=19) | Welfare charges, numbered paragraphs and institution names with ø and å. |
| 4 | Bærum | [Priser og gebyrsatser for kommunale tjenester 2026, p. 8](https://www.baerum.kommune.no/globalassets/styringsdokumenter/bop-2026-2029/vedlegg-priser-og-gebyrsatser-for-kommunale-tjenester-2026.pdf#page=8) | Kindergarten fees, negative changes and three tables. PDF page 8 is printed page 6. This is a budget **proposal**. |
| 5 | Oslo | [Bystyrets vedtak, sak 306, budsjett 2026, p. 22](https://www.oslo.kommune.no/get-file/1235033/f0ee8f93044a0bdfa53ff5381dc0fc42eb6dc49e8ecb9fc419a89e6c706199ef/#page=22) | Water, waste and other charges. Converted to a 145 dpi JPEG, quality 68. |
| 6 | Bærum | [Priser og gebyrsatser for kommunale tjenester 2026, p. 52](https://www.baerum.kommune.no/globalassets/styringsdokumenter/bop-2026-2029/vedlegg-priser-og-gebyrsatser-for-kommunale-tjenester-2026.pdf#page=52) | Water meters, sewerage and unit prices. Proposed fees, printed page 50. Converted to a 168 dpi JPEG, quality 73. |

The cited pages come from public decisions, planning provisions and a municipal fee proposal. See [Norway's Copyright Act, § 14](https://lovdata.no/lov/2018-06-15-40/§14) and the [ministry's commentary on official decisions and proposals](https://www.regjeringen.no/no/dokumenter/prop.-104-l-20162017/id2547943/?ch=3). The packet is a reading test. Consult the issuing municipality for current rules and prices.

## Research papers

[Download the two-page packet](../web/public/samples/research-papers.pdf). Both papers are licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

1. [OCRia-nano-1, page 5](https://arxiv.org/pdf/2611.38018v1#page=5) by Logan Markewich and Simon Suo. Table 3 spans two columns. The page retains embedded text. This paper describes the earlier model. The numbers inside its table are data to extract.
2. [ParseBench, page 6](https://arxiv.org/pdf/2604.08538v3#page=6) by Boyang Zhang, Sebastián G. Acosta, Preston Carlson, Sacha Bron, Pierre-Loïc Doulcet, Daniel B. Ospina and Simon Suo. The page includes numbered steps, Table 4 and mathematical notation. It was printed to a 165 dpi JPEG at quality 81 and embedded in the packet without a text layer.

The pages have been extracted, combined and rendered for the previews. The [notices](../NOTICE) also cover transcriptions.

## Financial schedules and a tilted scan

[Download the two-page packet](../web/public/samples/expense-and-water.pdf). These original, fictional records exercise the document types in [LlamaIndex's December release](https://www.llamaindex.ai/blog/introducing-ocria-nano-1-5) and [Datalab's examples](https://www.datalab.to/indra-tiny).

1. A financial statement contains three seven-column schedules with spanning headers, negative credits in parentheses, zeroes and a reconciliation total.
2. A field bulletin has two tables, a footnote, a sample identifier and fine print on textured paper. The generator rotates the layout by 2.15 degrees before rasterizing it at 128 dpi and JPEG quality 48.
