# DocTiny

Turn a PDF, scan, or photo into Markdown, JSON, or plain text. DocTiny runs [Datalab Indra Tiny](https://www.datalab.to/indra-tiny) on your device, in a browser worker or a Python process. No API key or upload service required.

**[Use this template](https://github.com/Abiel7/doctiny/generate)** · [Browser setup](#run-the-web-app) · [Python and CLI](#python-and-cli) · [License](LICENSE)

![DocTiny with the Alpine Lake Survey entering a desktop scanner and Markdown coming out](assets/landing.png)

## Run the web app

Use Node.js 22.13 or newer and pnpm 10.

```sh
git clone https://github.com/Abiel7/doctiny.git
cd doctiny
pnpm install --frozen-lockfile
pnpm dev
```

Open the local address printed by Vite. Press the orange scanner button to read the three-page **Alpine Lake Survey**. Switch to the scanned invoice to try table recognition or the sideways letter to try auto-rotation. Each example runs through the same reader as your own files.

- Drop a PDF, PNG, JPEG, or WebP onto either screen, or press `Ctrl/⌘ + O`.
- Select a region on the page to find its extracted text. Select the output to locate it on the original.
- Copy one page or export the entire document. Markdown with figures comes in a ZIP alongside its image files.
- Open `/#/app` for the workspace. Run `pnpm build` and `pnpm preview` to check the production build.

The React frontend uses TanStack Router and Query. PDF.js reads selectable text, and ONNX Runtime Web runs recognition and layout in a worker. Six bundled model files total **975,039 bytes**. The runtime, fonts and PDF reader are separate assets. All are served from the same origin.

## Try a harder document

Select **Oslo & Bærum** in the workspace to open a [six-page municipal packet](web/public/samples/oslo-baerum.pdf). The first four pages retain their original PDF text. The last two are image-only scans. Look for parking zones, decimal commas, changes in kindergarten fees, and the difference between `ø` and `o`.

The [research papers](web/public/samples/research-papers.pdf) add two-column reading order, equations and small type. The [financial schedules and field report](web/public/samples/expense-and-water.pdf) test spanning cells, a tilted scan and footnotes. See the [page-by-page sources](docs/sources.md).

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

## Limits

The browser accepts one file at a time, up to 50 MiB, 40 PDF pages, and 48 megapixels per image. Use an unlocked PDF. For longer documents or batches, use the CLI. Printed Latin text works best. Check names, numbers, handwriting, equations, and complex tables against the original.
