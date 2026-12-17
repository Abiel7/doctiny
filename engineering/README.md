# DocTiny Drawings

Drop in a P&ID or another engineering PDF. Read the page text beside the drawing, search for an equipment or instrument tag and select a match to highlight its source. Each occurrence has its own location, even when a tag repeats on the same sheet.

![A fictional cooling water drawing with P-101 selected on the page, in the results and in the extracted text](example/reader.png)

## Start the reader

With [uv](https://docs.astral.sh/uv/) installed, run this from the repository root. The first launch installs Python 3.12 and the locked dependencies as needed.

```sh
uv run --project engineering --locked doctiny-drawings serve
```

Open [127.0.0.1:8674](http://127.0.0.1:8674/). The reader starts on the drop area. No account, API key, Node setup or GPU is required. Keep the parent repository alongside this directory. It supplies the [DocTiny Python library and Indra Tiny models](../src/doctiny).

Try [before.pdf](example/before.pdf). Pick **P-101** to focus the pump. Switch **This page** to **All pages** and search for **XV-114**. One location is on the first sheet and two are on the second.

## Working with a PDF

- Choose an unencrypted PDF of up to 512 MiB and 2,000 pages. The preview opens independently of text extraction. Enter a page number to prioritize a sheet while the CPU worker reads the rest of the document.
- The reader uses selectable text and character positions first. It runs Indra Tiny on pages that need OCR. Results are cached locally. OCR confidence describes the recognized line.
- **All pages** searches completed pages. The header shows progress. If extraction fails, retry the affected pages. Whole-document export becomes available once all pages succeed.
- **Export** saves a CSV of tag locations, a text file in page order or JSON with the page evidence. Page numbers start at 1. Box coordinates are fractions of the displayed page measured from its top left.
- To compare two issues, choose **Compare revisions** and try [before.pdf](example/before.pdf), [after.pdf](example/after.pdf) and the optional [sheet map](example/manifest.json). Check the page pairing before recording any decisions. Local reviews export as drafts. A separate, optional `serve --accounts` mode supports named reviewers and independent approvals in isolated workspaces.

## Where your files go

The server listens on `127.0.0.1`. PDF contents, extracted text, cached results and review records stay on the machine running it. They persist after closing the tab in `~/.local/share/doctiny-drawings` by default. Use `--data /path/to/directory` before `serve` to choose another location outside the checkout. Stop the server with Ctrl+C.

Use the default mode on a trusted personal computer. Other local processes and users with access to the port can read or change its data. Keep the port off shared networks. Do not use a public tunnel.

## Limits

Tag detection looks for identifier patterns and can join fragments using their geometry. Unusual naming conventions, small labels, rotated text, overlapping lines and poor scans can produce missed or incorrect results. The reader does not infer pipe connectivity. Always verify results against the original. The example drawings are fictional.

## Development

From this directory run `uv run --locked pytest -q` and `uv run --locked ruff check src tests`. With the repository's Playwright dependencies and Chromium installed, `uv run --locked node tests/browser.cjs` exercises drag and drop, OCR, duplicate locations, a generated 400-page file, exports and revision comparison. It starts two temporary loopback services using fictional data.

## License

The original code in this directory is [MIT licensed](LICENSE). The parent DocTiny package, models and font files retain their respective licenses. See [third-party notices](THIRD_PARTY.md).
