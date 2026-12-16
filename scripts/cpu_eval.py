"""Offline scan evaluation. See docs/cpu-ocr.md for setup and metric definitions."""

import argparse
import errno
import hashlib
import html
import json
import os
import re
import resource
import socket
import subprocess
import sys
import unicodedata
from collections import Counter
from pathlib import Path
from statistics import median
from time import perf_counter

ROOT = Path(__file__).resolve().parents[1]
SAMPLES = ROOT / "web/public/samples"
CACHE = ROOT / ".cache-art/cpu-eval"
INPUTS = CACHE / "inputs"
ENGINES = ("doctiny", "ocria", "paddle", "sumo")
# Image-only sample pages, then two different pages never included in the samples.
CASES = {
    "charges": ("oslo-baerum", 5, "oslo", 22),
    "meters": ("oslo-baerum", 6, "baerum", 52),
    "paper": ("research-papers", 2, "2604.08538v3", 6),
    "reservoir": ("expense-and-water", 2, None, 0),
    "parking": (None, 0, "oslo", 23),
    "households": (None, 0, "baerum", 53),
}


def prepare():
    import pypdfium2 as pdfium
    from challenges import CACHE as papers
    from challenges import extract, rasterize, scan
    from liteparse import models

    papers.mkdir(exist_ok=True, parents=True)
    INPUTS.mkdir(exist_ok=True, parents=True)
    for key, (sample, page, source, number) in CASES.items():
        original = extract(source, number) if source else scan()
        with pdfium.PdfDocument(original) as doc:
            text = doc[0].get_textpage().get_text_bounded()
            (INPUTS / f"{key}.txt").write_text(text, encoding="utf-8")
        image = SAMPLES / f"{sample}.pdf" if sample else rasterize(original, dpi=160, quality=70)
        with pdfium.PdfDocument(image) as doc:
            target = doc[page - 1 if sample else 0]
            if target.get_textpage().count_chars():
                raise ValueError(f"Unexpected PDF text layer in {key}")
            target.render(scale=200 / 72).to_pil().save(INPUTS / f"{key}.png", dpi=(200, 200))
    if not any(
        m.complete and m.name == "ocria-nano" and m.version == "1.5.1" for m in models.list()
    ):
        models.pull("ocria-nano@1.5.1")


def tokens(text):
    # The references have different line breaks and sometimes different reading order.
    text = unicodedata.normalize("NFC", text).replace("\x02", "").casefold()
    return Counter(re.findall(r"[-\u2212+]?\d+(?:[.,:]\d+)*%?|[^\W\d_]+|[^\w\s]", text))


def table_rows(markdown):
    for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", markdown, re.I | re.S):
        yield [
            html.unescape(c.strip())
            for c in re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]>", row, re.I | re.S)
        ]
    for line in markdown.splitlines():
        if line.strip().startswith("|") and line.strip().endswith("|"):
            yield [
                c.strip().replace(r"\_", "_").replace(r"\*", "*")
                for c in re.split(r"(?<!\\)\|", line.strip()[1:-1])
            ]


def expected_rows(key, text):
    # Each row must contain the exact, consecutive cells at the right edge.
    if key in ("meters", "households"):
        price = r"(\d{1,3}(?: \d{3})?,\d{2}|\d{1,2} \d{3})"
        pairs = re.findall(
            rf"(?<!\S){price} {price} (\d+(?:,\d+)?) (\d+(?:,\d+)?%) (Fra \d{{2}}\.\d{{2}}\.\d{{4}})",
            text,
        )
        return pairs
    if key == "reservoir":
        return [
            ("Chloride", "mg/L", "2.74", "11.63", "6.82", "6.95"),
            ("Conductivity", "µS/cm", "180", "423", "298", "307"),
            ("Dissolved oxygen", "mg/L", "4.72", "10.21", "8.46", "8.43"),
            ("Temperature", "°C", "11.7", "26.9", "18.8", "18.2"),
            ("Nitrate as N", "mg/L", "ND", "1.92", "0.57", "0.61"),
            ("Turbidity", "NTU", "0.06", "1.37*", "0.22", "0.19"),
            ("East spillway", "17 Jul", "06:45", "R-0717-A", "1.37", "0.32"),
            ("Pump house", "18 Jul", "10:15", "R-0718-B", "0.46", "0.28"),
            ("Lower gate", "19 Jul", "15:30", "R-0719-C", "0.21", "0.18"),
        ]
    if key == "paper":
        return re.findall(r"^(text_\w+) (.+?) (\d+)$", text, re.M)
    if key == "parking":
        return re.findall(
            r"^(.+?) (\d{1,2} \d{3}) (\d{1,2} \d{3}) (\d{1,2} \d{3}) (\d{1,2} \d{3})$", text, re.M
        )
    return []


def score(key, text, markdown):
    reference = (INPUTS / f"{key}.txt").read_text(encoding="utf-8")
    truth, actual = tokens(reference), tokens(text)
    f1 = 2 * (truth & actual).total() / (truth.total() + actual.total())
    expected = expected_rows(key, reference)
    if (
        len(expected)
        != {"charges": 0, "meters": 14, "paper": 8, "reservoir": 9, "parking": 8, "households": 25}[
            key
        ]
    ):
        raise ValueError(f"Unexpected reference row count for {key}")
    hits = None
    if markdown is not None and expected:
        width = len(expected[0])
        found = Counter(tuple(row[-width:]) for row in table_rows(markdown))
        hits = (found & Counter(expected)).total()
    return {"token_f1": round(f1, 5), "rows": hits, "expected": len(expected)}


def reader(engine):
    if engine == "doctiny":
        from doctiny import DocTiny
        from doctiny.reader import WEIGHTS

        tiny = DocTiny(threads=4)

        def read(path):
            (page,) = tiny.read(path).pages
            if page.source != "ocr":
                raise ValueError("Expected OCR")
            return page.text, page.markdown or ""

        weights = WEIGHTS
    elif engine == "ocria":
        from liteparse import LiteParse, models

        (model,) = (m for m in models.list() if m.name == "ocria-nano" and m.complete)
        if model.version != "1.5.1":
            raise ValueError("Wrong OCRia model version")
        parser = LiteParse(
            ocr_backend="ocria-nano",
            ocr_enabled=True,
            output_format="markdown",
            num_workers=1,
            quiet=True,
        )

        def read(path):
            (page,) = parser.parse(path).pages
            return " ".join(item.text for item in page.text_items), page.markdown or ""

        weights = Path(model.path)
    elif engine == "paddle":
        import rapidocr

        paddle = rapidocr.RapidOCR(
            params={
                "Global.log_level": "error",
                "EngineConfig.onnxruntime.intra_op_num_threads": 4,
                "EngineConfig.onnxruntime.inter_op_num_threads": 1,
            }
        )

        def read(path):
            return "\n".join(paddle(str(path)).txts or ()), None

        weights = Path(rapidocr.__file__).parent / "models"
    else:
        from sumoocr import SumoOCR
        from sumoocr.ocr import MODEL_DIR

        sumo = SumoOCR(threads=4)

        def read(path):
            return "\n".join(line.text for line in sumo(path)), None

        weights = Path(MODEL_DIR)
    files = sorted(p for p in weights.iterdir() if p.suffix in (".onnx", ".bin"))
    return read, {p.name: p.stat().st_size for p in files}


def worker(engine):
    import pyseccomp as seccomp

    policy = seccomp.SyscallFilter(defaction=seccomp.ALLOW)
    for family in (socket.AF_INET, socket.AF_INET6):
        policy.add_rule(seccomp.ERRNO(errno.EPERM), "socket", seccomp.Arg(0, seccomp.EQ, family))
    policy.load()
    try:
        socket.socket().close()
    except PermissionError:
        pass
    else:
        raise RuntimeError("Network isolation failed")
    start = perf_counter()
    read, weights = reader(engine)
    warmup, _ = read(SAMPLES / "studio-invoice.png")
    if "Birch" not in warmup:
        raise ValueError("Warmup invoice was not read")
    report = {"weights": weights, "startup_ms": round(1000 * (perf_counter() - start)), "pages": {}}
    for key in CASES:
        path = INPUTS / f"{key}.png"
        start = perf_counter()
        text, markdown = read(path)
        elapsed = round(1000 * (perf_counter() - start), 1)
        if not text.strip():
            raise ValueError(f"{engine} produced no text for {key}")
        report["pages"][key] = {
            **score(key, text, markdown),
            "ms": elapsed,
            "peak_kib": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
        }
        (CACHE / f"{engine}-{key}.txt").write_text(text, encoding="utf-8")
        if markdown:
            (CACHE / f"{engine}-{key}.md").write_text(markdown, encoding="utf-8")
    print(json.dumps(report))


def evaluate(engines, trials):
    runs = {engine: [] for engine in engines}
    for trial in range(trials):
        for engine in engines[trial % len(engines) :] + engines[: trial % len(engines)]:
            command = [sys.executable, __file__, "--worker", engine]
            run = json.loads(subprocess.check_output(command, text=True))
            runs[engine].append(run)
            print(engine, trial + 1, run["pages"], file=sys.stderr, flush=True)
    for engine, results in runs.items():
        for key in CASES:
            pages = [r["pages"][key] for r in results]
            if len({(p["token_f1"], p["rows"]) for p in pages}) != 1:
                raise ValueError(f"Inconsistent output scores for {engine} on {key}")
            print(engine, key, median(p["ms"] for p in pages), "ms", file=sys.stderr)
    inputs = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(INPUTS.iterdir())}
    print(
        json.dumps(
            {"inputs": inputs, "cpu_affinity": sorted(os.sched_getaffinity(0)), "runs": runs},
            indent=2,
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prepare", action="store_true")
    parser.add_argument("--worker", choices=ENGINES, help=argparse.SUPPRESS)
    parser.add_argument("--trials", type=int, default=3)
    parser.add_argument("--engines", nargs="+", choices=ENGINES, default=list(ENGINES))
    args = parser.parse_args()
    os.environ.update(
        HOME=str(CACHE / "home"),
        CUDA_VISIBLE_DEVICES="",
        ORT_INTRA_OP_NUM_THREADS="4",
        OMP_NUM_THREADS="4",
        OPENBLAS_NUM_THREADS="1",
    )
    if args.prepare:
        prepare()
    elif args.worker:
        worker(args.worker)
    elif args.trials < 1:
        parser.error("Set at least one trial")
    else:
        evaluate(args.engines, args.trials)
