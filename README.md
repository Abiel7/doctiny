# DocTiny

Turn a PDF, scan, or photo into Markdown, JSON, or plain text. DocTiny runs [Datalab Indra Tiny](https://www.datalab.to/indra-tiny) on your CPU, in a browser worker or a Python process. No GPU, API key or upload service required.

**[Use this template](https://github.com/Abiel7/doctiny/generate)** · [Browser setup](#run-the-web-app) · [Engineering drawings](#engineering-drawings) · [Compare readers](#compare-readers) · [Python and CLI](#python-and-cli) · [License](LICENSE)

![DocTiny with the Alpine Lake Survey entering a desktop scanner and Markdown coming out](assets/landing.png)

## Engineering drawings

[DocTiny Drawings](engineering/README.md) opens a PDF beside its extracted text and searchable engineering tags. Click a tag to locate it on the drawing, compare two revisions or export CSV, text and JSON. This [MIT-licensed reader](engineering/LICENSE) runs a local CPU server without a sign-in. It uses the existing Apache-licensed DocTiny models.

From the repository root, start the reader with [uv](https://docs.astral.sh/uv/).

```sh
uv run --project engineering --locked doctiny-drawings serve
```

Open [127.0.0.1:8674](http://127.0.0.1:8674/) and drop in the [fictional P&ID](engineering/example/before.pdf). Files persist on the computer running the server.

## Run the web app

Use Node.js 22.13 or newer and pnpm 10.

```sh
git clone https://github.com/Abiel7/doctiny.git
cd doctiny
pnpm install --frozen-lockfile
pnpm dev
```

Open the local address printed by Vite. Press the orange scanner button to read the three-page **Alpine Lake Survey**. Switch to the scanned invoice to try table recognition or the sideways letter to try auto-rotation. Each example runs through the same reader as your own files.

- Drop a PDF, PNG, JPEG, or WebP onto the page, or press `Ctrl/⌘ + O`.
- Select a region on the page to find its extracted text. Select the output to locate it on the original.
- Copy one page or export the entire document. Markdown with figures comes in a ZIP alongside its image files.
- Open `/#/app` for the workspace. Run `pnpm build` and `pnpm preview` to check the production build.

PDF.js reads selectable text, and ONNX Runtime Web runs recognition and layout in a worker. The six Indra Tiny models total **975,039 bytes**. The production build compresses the models and their CPU runtime to **4.65 MB combined**. The app serves these files locally. JavaScript, fonts, PDF.js and the optional comparison engine are separate assets.

![The Oslo parking page beside the table extracted in DocTiny](assets/workspace.png)

## Try a harder document

Select **Oslo & Bærum** in the workspace to open a [six-page municipal packet](web/public/samples/oslo-baerum.pdf). The first four pages retain their original PDF text. The last two are image-only scans. Look for parking zones, decimal commas, changes in kindergarten fees, and the difference between `ø` and `o`.

The [research papers](web/public/samples/research-papers.pdf) add two-column reading order, equations and small type. The [financial schedules and field report](web/public/samples/expense-and-water.pdf) test spanning cells, a tilted scan and footnotes. See the [page-by-page sources](docs/sources.md).

## Compare readers

The [CPU benchmark](docs/cpu-ocr.md) compares DocTiny, OCRia-nano, PP-OCRv6 Small and SumoOCR Tiny on identical scans. It measures text accuracy, table cells, time per page, memory and model size.

Open **Compare** or go to `/#/compare`. Choose **All pages** to see where Datalab Indra Tiny and LlamaIndex OCRia-nano-1.5 disagree. Select a page to inspect each check or read the two Markdown outputs alongside the original.

![DocTiny showing results for six pages from Oslo and Bærum](assets/comparison.png)

Both readers passed **48 of 48 checks** on the municipal packet. On the scanned ParseBench page, Indra Tiny missed an equation number, while OCRia-nano missed a row label paired with its value. [Inspect all 80 checks, the first run and what changed](docs/evaluation.md).

**Run both** starts a new comparison on your device. The first run downloads about 55 MB of optional weights from Hugging Face under the [OCRia-nano model license](web/public/notices/OCRia-nano.txt). **Test a file** compares your own PDF of up to six pages or a single image. Your file stays in the browser.

## Python and CLI

The Python reader uses the same weights, bundled in the package. From the repository root, with [uv](https://docs.astral.sh/uv/) and Python 3.12 or newer, run

```sh
uv sync --locked
uv run doctiny web/public/samples/alpine-lakes.pdf -o out/report.md
uv run doctiny web/public/samples/studio-invoice.png -f text
uv run doctiny web/public/samples/studio-invoice.png web/public/samples/rotated-letter.jpg -f json --output-dir out
```

Reuse a reader across files in Python.

```python
from doctiny import DocTiny

reader = DocTiny()
doc = reader.read("web/public/samples/alpine-lakes.pdf")
print(doc.markdown)
print(doc.pages[0].source)
```

## Develop

See the [template guide](docs/developing.md) for the source layout, local checks, sample generation and Blender artwork. The browser tests run against a production build and block external document requests.

## Limits

The browser accepts one file at a time, up to 50 MiB, 40 PDF pages, and 48 megapixels per image. Use an unlocked PDF. For longer documents or batches, use the CLI. Printed Latin text works best. Check names, numbers, handwriting, equations, and complex tables against the original.
