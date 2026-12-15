# Building your own DocTiny

Start with [Use this template](https://github.com/Abiel7/doctiny/generate) or unzip the source download from the app. The React frontend and Python package work independently. Both load the same six ONNX files from [the weights directory](../src/doctiny/weights/).

## Change the template

- Update [project links](../web/src/project.ts), package metadata and the README for your fork. Change the title and description in [index.html](../index.html).
- [The router](../web/src/main.tsx) uses hash URLs so reloads work on a static host under a subdirectory. The landing page, reader and comparison live at `/#/`, `/#/app` and `/#/compare`. For example, `/#/compare?sample=norway&page=3` opens Oslo's welfare charges.
- Add documents to [the sample directory](../web/public/samples/) and list them in [samples.ts](../web/src/documents/samples.ts). The [landing page](../web/src/landing/Examples.tsx) shows a subset. Add checks only when you have a reference answer. See [reproducing the comparison](evaluation.md) for the browser runner.
- Add new source files and assets to [template-files.txt](../template-files.txt). The [Vite plugin](../scripts/distribute.ts) uses this list to produce `dist/doctiny-template.zip`. Files outside the list stay out of the ZIP. Vite copies the public directory into the web build separately, so keep private documents and credentials outside it.

## How a document moves through the app

1. [File controls](../web/src/ui/files.tsx) hold one local file in memory. The URL contains only view settings, a page number or a public sample identifier.
2. [The reader](../web/src/ocr/read.ts) checks file limits. [PDF.js](../web/src/ocr/pdf.ts) renders one PDF page at a time and collects text positions. A raster page goes to the same worker without a text layer.
3. [The worker](../web/src/ocr/engine.worker.ts) finds lines, recognizes gaps, orders blocks and reconstructs tables. ONNX sessions belong to that worker. Closing it releases the models. The result includes page-relative pixel coordinates on the upright image.
4. [TanStack Query](../web/src/documents/use-document.ts) delivers each page while the next one is running. Changing the output format reuses those blocks. Changing auto-rotation or forced OCR starts a new reading.
5. [Markdown, JSON and text](../web/src/documents/output.ts) share the block data. The [preview](../web/src/workspace/Preview.tsx) renders typed blocks with React. It does not interpret recognized HTML or fetch links from the document.

## Run the checks

From the project root, use Node.js 22.13 or later, pnpm 10 and a current version of uv.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm test
pnpm exec playwright install chromium
pnpm build
pnpm test:e2e
```

The browser tests exercise the built site at a path prefix and reject requests outside that origin. To include Firefox and WebKit, install them with `pnpm exec playwright install firefox webkit`, then run `pnpm exec playwright test`. Live evaluations are a separate, opt-in command.

```sh
uv sync --locked
uv run ruff check src tests/python scripts/samples.py scripts/challenges.py
uv run ty check
uv run pytest -q
uv build --out-dir out/packages
```

Run `uv run scripts/samples.py` to regenerate the report, invoice and letter. Run `uv run scripts/challenges.py` to regenerate the evaluation PDFs and thumbnails from the [document sources](sources.md). These commands download the source material and verify its checksums. The generated files are already included.

## Rebuild the scanner artwork

The web build uses the finished assets in [studio](../web/public/studio/). The [Blender scripts](../scripts/art/) are included for adapting the hardware, paper, branding, lighting and camera. The following commands use a separate Python 3.13 environment. Run `pnpm install` first so that the local typeface is available.

```sh
uv venv --python 3.13 .cache-art/venv
art=.cache-art/venv/bin/python
uv pip install --python "$art" bpy==5.3.1 'fonttools[woff]==4.69.1' \
  reportlab==5.1.3 pypdfium2==5.15.2 pillow==13.0.0 imageio-ffmpeg==0.8.2
"$art" scripts/art/prints.py
RENDER=scanner SIZE=1800 SAMPLES=30 "$art" scripts/art/scanner.py
RENDER=input SIZE=1280 SAMPLES=20 "$art" scripts/art/scanner.py
RENDER=output SIZE=1280 SAMPLES=20 "$art" scripts/art/scanner.py
RENDER=chip SIZE=1280 SAMPLES=20 "$art" scripts/art/chip.py
ANIMATE=1 SIZE=1000 SAMPLES=12 START=0 END=66 "$art" scripts/art/scanner.py
```

The stills and 66 PNG frames go into `.cache-art/`. For a fast test, use `SIZE=480 SAMPLES=3`. The animation supports resuming at a frame by setting `START`. Export the four stills as WebP with their matching filenames, preserving the scanner's alpha channel. Use quality 93 for the scanner and 88 for the close-ups. To encode the paper feed with transparency, use

```sh
ffmpeg=$("$art" -c 'import imageio_ffmpeg as f; print(f.get_ffmpeg_exe())')
"$ffmpeg" -framerate 30 -i .cache-art/frames/%03d.png -an \
  -c:v libvpx-vp9 -row-mt 1 -threads 8 -crf 21 -b:v 0 \
  -pix_fmt yuva420p -auto-alt-ref 0 -speed 3 web/public/studio/feed.webm
```

The orange button also works with a keyboard. The hero uses the still when motion is reduced or transparent playback is unavailable.
