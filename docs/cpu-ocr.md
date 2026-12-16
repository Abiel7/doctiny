# CPU-only OCR in DocTiny

DocTiny keeps Datalab Indra Tiny as the default. Its six bundled models total **975,039 bytes** and handle text, reading order and tables. The [browser](../web/src/ocr/runtime.ts) uses WebAssembly and the [Python reader](../src/doctiny/reader.py) requests ONNX Runtime's CPU provider. Neither needs a GPU, an API key or an upload. The extra models below are for evaluation only.

**The table fix recovered 39 rows across two Bærum scans.** The original reader recognized the characters in `7,34% Fra 01.01.2026` but exported a single cell. Both readers now put `7,34%` and `Fra 01.01.2026` in adjacent cells. Python went from **24/64 to 63/64** exact row matches with identical raw text scores. Chromium matched **64/64**. Python read one temperature unit as `C` instead of `°C`.

[Raw trials, file sizes and SHA-256 hashes](cpu-results.json) · [Scan runner](../scripts/cpu_eval.py) · [Independent test](../scripts/cpu_holdout.py) · [Sample sources](sources.md)

## Browser download size

The production build distributes a single gzip copy of each worker binary. On a static host without HTTP compression, the six models and CPU runtime together take **4.65 MB**, down **70.6%**. Hosts already compressing these files may see little change in transfer size. The decoded model weights, Python package and inference precision are unchanged.

| Binary assets | Original bytes | Packaged bytes |
| --- | ---: | ---: |
| Indra Tiny, six ONNX files | 975,039 | 826,030 |
| ONNX Runtime Web | 14,848,852 | 3,827,372 |
| **Default reader total** | **15,823,891** | **4,653,402** |
| LiteParse WebAssembly, live comparisons only | 23,254,663 | 8,321,349 |

These counts cover binary files in `dist/assets` with Node 24.22.3 and the locked dependencies. JavaScript, PDF.js, fonts, sample documents and OCRia weights are separate. The reader loads models as needed. After `pnpm build`, run `pnpm test:e2e -g "one lossless copy"` to decompress each file and compare it byte for byte with the source. The test limits the default binaries to 4.8 MB and LiteParse to 8.6 MB.

## Six modern scans

Three fresh Python processes per engine on an AMD Ryzen 9 5900HS laptop CPU, pinned to four physical cores. All six pages were images with no PDF text layer. Each engine received the same PNG bytes. The table reports the mean of six page scores, the median of 18 timed reads with the full range, and the median of three startup and process peak measurements.

| Reader | Token F1 | Exact rows | Warm seconds/page (range) | Startup, s | Peak MiB | Model bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| DocTiny before | 98.21% | 24/64 | 1.32 (0.94–2.12) | 1.98 | 361 | 975,039 |
| DocTiny | 98.21% | 63/64 | 1.12 (0.77–1.81) | 1.28 | 386 | 975,039 |
| OCRia-nano 1.5 | 97.41% | 21/64 | 4.60 (2.50–7.15) | 3.85 | 896 | 81,537,110 |
| SumoOCR Tiny | 97.12% | — | 1.20 (0.81–1.64) | 1.20 | 402 | 1,900,750 |
| PP-OCRv6 Small | 96.16% | — | 10.91 (6.89–20.18) | 5.60 | 736 | 31,749,509 |

### Per-page results

Each entry gives **token F1 (%) / median milliseconds / median peak MiB so far**. Peak memory is the process high-water mark and can carry over from an earlier page. The shared host had variable load. These timings describe this run and cannot establish a speed improvement from the change.

| Page | Before | DocTiny | OCRia | SumoOCR | PP-OCRv6 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Oslo charges | 100.00 / 954 / 190 | 100.00 / 908 / 192 | 98.33 / 2,908 / 486 | 100.00 / 962 / 282 | 99.50 / 8,736 / 626 |
| Bærum meters | 99.70 / 1,458 / 230 | 99.70 / 1,117 / 234 | 97.89 / 4,764 / 486 | 97.59 / 1,276 / 382 | 96.98 / 12,036 / 695 |
| ParseBench paper | 91.86 / 1,996 / 361 | 91.86 / 1,494 / 386 | 93.28 / 4,691 / 486 | 93.94 / 1,625 / 390 | 95.24 / 16,220 / 695 |
| Water report | 99.82 / 990 / 361 | 99.82 / 1,091 / 386 | 99.82 / 3,072 / 503 | 99.11 / 1,231 / 402 | 99.47 / 7,748 / 736 |
| Oslo parking | 98.25 / 1,182 / 361 | 98.25 / 946 / 386 | 99.22 / 6,849 / 896 | 100.00 / 1,075 / 402 | 93.33 / 7,788 / 736 |
| Bærum households | 99.65 / 1,835 / 361 | 99.65 / 1,691 / 386 | 95.91 / 4,640 / 896 | 92.08 / 1,272 / 402 | 92.43 / 11,386 / 736 |

DocTiny led or tied on four pages. PP-OCRv6 Small read more of the equation-heavy paper and SumoOCR matched every reference token on the parking page. An exact token match can still hide a column error.

### Exact rows

| Page | Fields checked together | Before | DocTiny | OCRia | DocTiny in Chromium |
| --- | --- | ---: | ---: | ---: | ---: |
| Bærum meters | Old price, new price, difference, rate, effective date | 0/14 | 14/14 | 0/14 | 14/14 |
| ParseBench paper | Category, description, count | 8/8 | 8/8 | 5/8 | 8/8 |
| Water report | Six fields from each measurement or site visit | 8/9 | 8/9 | 8/9 | 9/9 |
| Oslo parking | Zone and four prices | 8/8 | 8/8 | 8/8 | 8/8 |
| Bærum households | Same five fields as meters | 0/25 | 25/25 | 0/25 | 25/25 |

The scorer compares consecutive cells at the right edge of each HTML or Markdown row. A duplicate can count only as often as it appears in the reference. A wrong sign, changed unit, joined cell or misplaced value loses the row. The charges page has no scored rows. Both line-only readers return text without table cells, so their row results are unavailable. The [browser comparison](evaluation.md) also includes selectable text and asks different questions about individual fields. Its scores use a different scale.

The [Python](../src/doctiny/tables.py) and [browser](../web/src/ocr/rate-columns.ts) repair looks for a heading containing a percent sign followed by another label and at least two signed or unsigned rates followed by dated notes. It preserves empty values and spans, leaves the raw lines alone and skips columns with conflicting evidence. It does one split per table. A single example, missing heading, free-form notes without numeric dates, or a different table encoding can still defeat it. No dates or percentages are inferred.

Two further Bærum pages, 26 and 54, yielded 19 and 25 separated pairs in both readers at 155 dpi and JPEG quality 67. An earlier spanning heading on page 26 exposed a column indexing bug during development. These pages are diagnostic examples and excluded from the scores.

## Independent historical scans

After the repair, we fixed a second test on the first available page in each of the first three books sorted by filename in [NuBIS-OCR](https://github.com/ksefil/NuBIS-OCR/tree/7578be3b63615fc54d7068669d7ecd12ddbcfc96). These are original library JPEGs with manually corrected ALTO transcriptions. No reader was tuned against them. The page cells use the same units as above. Each process started fresh for this set.

| Book and sample | DocTiny | OCRia | SumoOCR | PP-OCRv6 |
| --- | ---: | ---: | ---: | ---: |
| 1181, 1744, 1 | 76.14 / 668 / 224 | 91.53 / 2,487 / 488 | 76.84 / 865 / 279 | 81.20 / 6,770 / 636 |
| 17b9, 1886, 1 | 92.76 / 509 / 224 | 92.31 / 1,990 / 488 | 93.66 / 559 / 279 | 93.48 / 4,797 / 636 |
| 17zw, 1696, 1 | 67.78 / 624 / 240 | 87.83 / 2,281 / 533 | 66.87 / 713 / 368 | 77.69 / 5,383 / 636 |
| **Mean token F1** | **78.89%** | **90.56%** | **79.12%** | **84.12%** |

OCRia led on the two oldest pages. On the 1696 page it beat DocTiny by 20.05 percentage points. The counterexample rules out claiming that this default matches the strongest reader on every page. The samples are too small to predict an average for all documents.

## Method and model choice

- The first four scans come from the [sample packets](sources.md). Parking and households are pages 23 and 53 of the same Oslo and Bærum sources, outside the demo. We rasterized those two at 160 dpi and JPEG quality 70. All six were rendered to PNG at 200 dpi. We used text extracted with PDFium from the clean originals as the reference, including the original generated water report. PDF text order, ligatures and equations can differ from the visible page.
- Token F1 is twice the multiset overlap divided by the combined token count. Scoring uses Unicode NFC and case folding, preserves repeated tokens, groups signed numbers with decimal punctuation and attached percentages, and counts punctuation. It ignores order and whitespace. It does not test layout fidelity, full equation structure or meaning. We used each reader's text output for this metric and its structured Markdown for the row check.
- We froze the six scans, references, scorer, weights, warmup and lockfile before changing the reader. The baseline was commit `84067de`. The historical test was frozen separately. All three trials agreed on scores for each engine and page. The rivals ran in rotating order. The baseline and updated DocTiny were timed in separate groups. The [results](cpu-results.json) include individual runs, model file sizes and hashes for verification.
- Linux x86-64, Python 3.12.16, CPU affinity 0, 2, 4, 6. Startup includes imports, model initialization and reading the same invoice once. Page time includes decoding and the configured reader's work. PNG preparation, scoring and writing results are excluded. Linux `ru_maxrss` includes runtime and model allocations. Workers hide CUDA and deny creation of IPv4 and IPv6 sockets with seccomp. The browser check used Chromium 160.0.8195.19 with GPU access disabled and allowed only same-origin GETs.
- [Datalab Indra Tiny v1](https://www.datalab.to/blog/indra-tiny-launch) with `indra-ocr` 1.3.1 is already bundled under [Apache-2.0](../src/doctiny/weights/LICENSE). We kept one model set in both readers. [LlamaIndex LiteParse](https://github.com/run-llama/liteparse) 2.24.0 ran unmodified [OCRia-nano 1.5.1](https://huggingface.co/llamaindex/OCRia-nano/tree/v1.5.1) for research. Its [model license](../web/public/notices/OCRia-nano.txt) allows benchmarking and restricts competing products. Its weights are excluded from the distribution.
- [SumoOCR Tiny](https://huggingface.co/docsumo/sumoOCR-tiny) 1.0.0 and [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) PP-OCRv6 Small via [RapidOCR](https://github.com/RapidAI/RapidOCR/blob/main/python/MODEL_LICENSES.md) 3.10.1 ran in their text recognition configurations. Model bytes count local `.onnx` and `.bin` files, including RapidOCR's classifier and OCRia's extra `.u8.onnx` variants. Runtime code, fonts, vocabulary and metadata are excluded. OCRia's installed size therefore exceeds the optional browser download.

## Reproduce

The benchmark needs Linux with libseccomp, Python 3.12, uv and taskset. Run from the repository root. Preparation downloads public source documents and the external models. The normal reader needs none of these benchmark packages. Review the [OCRia terms](https://huggingface.co/llamaindex/OCRia-nano#license) before downloading.

```sh
uv sync --locked
uv pip install --python .venv/bin/python --target .cache-art/bench/packages \
  liteparse==2.24.0 rapidocr==3.10.1 sumoocr==1.0.0 pyseccomp==0.1.2 \
  onnxruntime==1.32.0 opencv-python-headless==5.1.0.95 numpy==2.5.5 pillow==13.0.0
export PYTHONPATH="$PWD/.cache-art/bench/packages"
.venv/bin/python scripts/cpu_eval.py --prepare
.venv/bin/python scripts/cpu_holdout.py prepare
```

Choose four available physical cores on the test machine. The following commands can run offline after preparation. The main command rotates all four engines together for convenience. Use `--engines doctiny` to time the default alone. For the original reader, export the baseline package with `git archive 84067de src/doctiny | tar -x -C .cache-art/bench` in a Git checkout and prepend `$PWD/.cache-art/bench/src` to `PYTHONPATH` for that command only.

```sh
cores=0,2,4,6
taskset -c "$cores" .venv/bin/python scripts/cpu_eval.py --trials 3 > .cache-art/scans.json
for order in "doctiny paddle ocria sumo" "sumo doctiny paddle ocria" "ocria sumo paddle doctiny"
do
  for engine in $order
  do
    taskset -c "$cores" .venv/bin/python scripts/cpu_holdout.py "$engine"
  done
done > .cache-art/nubis.jsonl
```

For the optional browser cross-check, use the [web setup](../README.md#run-the-web-app) and the same prepared inputs. This checks the local DocTiny worker only.

```sh
pnpm exec playwright install chromium
DOCTINY_CPU_EVAL=1 pnpm benchmark cpu.spec.ts
PYTHONPATH=scripts .venv/bin/python - <<'PY'
import json
import cpu_eval as e

pages = json.loads((e.CACHE / "chromium.json").read_text())
scores = {k: e.score(k, **pages[k]) for k in e.CASES}
print(scores)
assert scores == json.loads((e.ROOT / "docs/cpu-results.json").read_text())["chromium_check"]
PY
```
