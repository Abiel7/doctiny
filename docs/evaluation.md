# Comparing Indra Tiny and OCRia-nano-1.5

Open **Compare** in DocTiny. Start with **Oslo & Bærum → All pages → Oslo · Welfare charges**. The top of page 3 finishes a table that began on an earlier page. Select **Markdown** to see how each reader pairs ages with prices. For two different misses on the same page, choose **Research papers → ParseBench · Scoring**. Select the page image to enlarge it.

## Saved browser run

These are counts of specific checks passed in Chromium 160.0.8195.19 on Linux. The links open the exact results used by the app, including the PDF's SHA-256 and the Markdown for every page.

| Input | Pages | Indra Tiny v1 | OCRia-nano-1.5 |
| --- | ---: | ---: | ---: |
| [Oslo and Bærum](../web/public/evaluations/norway.json) | 6 | 48 / 48 | 48 / 48 |
| [Research papers](../web/public/evaluations/papers.json) | 2 | 15 / 16 | 15 / 16 |
| [Financial schedules and water report](../web/public/evaluations/forms.json) | 2 | 16 / 16 | 16 / 16 |
| **All pages** | **10** | **79 / 80** | **79 / 80** |

- **Oslo and Bærum.** Both readers preserved two tables on the welfare page. Both found the selected prices, the negative changes in childcare fees and the Norwegian names.
- **Research papers.** On the scanned ParseBench page, Indra Tiny missed the equation label `(6)`. OCRia-nano missed the row pairing `text_simple` with `170`. The two scores hide different errors.
- **Financial schedules.** Both readers retained the two-column spans over direct insurance and reinsurance. Both passed all eight checks on the tilted water report.

## What changed after the first run

The [original browser run](https://github.com/Abiel7/doctiny/tree/2dc38189f28a30fe4d0b4cd5b5c45b4d8effed82/web/public/evaluations) scored 76/80 for DocTiny and 79/80 for LiteParse. We used these examples to improve DocTiny. The input files, model weights and 80 checks stayed the same.

- The reader initially discarded three age brackets as page headers. It now [checks for a continuation table](../web/src/ocr/refine.ts) when each label aligns with a price and the amounts share a right edge.
- The financial schedules initially lost both merged headers. A [grid reconstruction step](../web/src/ocr/ruled-grid.ts) now follows continuous borders in a PDF with a text layer. It checks each merged cell's perimeter and falls back to the model when lines are ambiguous. This also keeps multiline notes in the last column of Oslo's parking table.

A passing check only confirms the selected detail. For instance, preserving the three parking rates for a large residential building says little about line breaks in a long note further down the page. The examples and checks were selected by hand during development. This small set is useful for spotting regressions. It cannot estimate overall OCR accuracy, character error rates, speed or performance on unseen documents.

## What the comparison measures

The [source list](sources.md) identifies the original documents, versions, page numbers and scan settings. Six pages keep their PDF text layer. Four are image-only. Both pipelines receive the same PDF bytes, including the text layer when present. This tests complete document readers. Some of the text can be read without OCR.

1. [DocTiny](../web/src/ocr/read.ts) uses PDF.js, the six [Indra Tiny v1 models](https://huggingface.co/datalab-to/indra-tiny/tree/v1) and ONNX Runtime Web. It runs with auto-rotation on, forced OCR off, and figure export and margin text off.
2. [LiteParse WASM 2.24.0](https://www.npmjs.com/package/@llamaindex/liteparse-wasm/v/2.24.0) uses [LlamaIndex OCRia-nano-1.5, revision v1.5.1](https://huggingface.co/llamaindex/OCRia-nano/tree/v1.5.1) with LayoutNet, all four recognizers and OCR enabled. Image extraction, link extraction and running headers and footers are off. See the [worker configuration](../web/src/compare/nano.worker.ts) and [release notes](https://www.llamaindex.ai/blog/introducing-ocria-nano-1-5).

The [runner](../web/src/compare/run.ts) executes the two workers in sequence and requires identical page counts. Each reader has its own rendering, layout analysis and Markdown serialization. The original OCRia-nano-1 paper inside the research packet is a test document. Its published measurements are independent of this run.

## How the checks work

Each page has [eight explicit checks](../web/src/compare/suites.ts). The [scorer](../web/src/compare/checks.ts) evaluates both outputs against those same checks. It never treats either reader as the answer key.

| Check | Pass condition |
| --- | --- |
| Phrase | Find the specified phrase with word and number boundaries. |
| Order | Find the specified terms in sequence without reusing an occurrence. |
| Tables | Find at least the given number of HTML or Markdown tables with a body row. |
| Row | Find the values in distinct cells of one row, in the given order. Other cells can intervene. |
| Span | Find a header or cell containing the text and the specified HTML `colspan`. |

Matching folds case and Unicode compatibility forms, removes common formatting, and normalizes whitespace, dashes and numeric ranges. Diacritics, negative signs and decimal commas matter. A valid alternative rendering can miss a check. The output is displayed as plain text and the app recomputes scores when it loads the JSON.

## Reproduce or use your own file

After [installing the app](../README.md#run-the-web-app), choose **Run both** to evaluate a packet on your device. **Results JSON** saves the raw output. **Test a file** accepts a PDF of up to six pages or a single PNG, JPEG or WebP. Custom files have no reference answers, so you see their Markdown side by side without a score.

The normal reader and saved comparisons need no remote model download. A live comparison asks before fetching about 55 MB of model files from Hugging Face. LiteParse checks each file against its pinned digest. The comparison worker receives the document only after verification. The browser build includes the separate WebAssembly runtimes. The [OCRia-nano Model License](../web/public/notices/OCRia-nano.txt) applies to the unmodified LlamaIndex weights, which are excluded from the template. Review its use restrictions before running or adapting the evaluation.

To regenerate all three JSON files using the actual browser workers, run the following from the repository root.

```sh
pnpm exec playwright install chromium
pnpm benchmark
pnpm test
```

The benchmark writes to `web/public/evaluations/`. Set `DOCTINY_RESULTS_DIR` to save a run elsewhere. Set `DOCTINY_NANO_DIR` to a local directory containing the 17 unmodified model files from the pinned revision to use a local copy. Verification still runs. For example, to compare a fresh run with the saved results, use

```sh
DOCTINY_RESULTS_DIR=out/evaluations pnpm benchmark
git diff --no-index web/public/evaluations out/evaluations
```

The unit tests check the input hashes, page counts and published totals. Inspect changes to the raw Markdown before updating any reference results.
