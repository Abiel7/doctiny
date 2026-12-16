"""Independent text check on the first page of the first three NuBIS-OCR books."""

import argparse
import errno
import hashlib
import json
import os
import resource
import socket
from pathlib import Path
from time import perf_counter
from urllib.request import urlopen
from xml.etree import ElementTree

from cpu_eval import CACHE, ENGINES, ROOT, SAMPLES, reader, tokens

SOURCE = (
    "https://raw.githubusercontent.com/ksefil/NuBIS-OCR/7578be3b63615fc54d7068669d7ecd12ddbcfc96"
)
FILES = ROOT / ".cache-art/nubis"
BOOKS = ("1181_1744_1", "17b9_1886_1", "17zw_1696_1")


def prepare():
    FILES.mkdir(parents=True, exist_ok=True)
    for book in BOOKS:
        for folder, name in (("images", f"{book}.jpg"), ("alto", f"{book}.xml")):
            with urlopen(f"{SOURCE}/{folder}/{name}", timeout=90) as response:
                (FILES / name).write_bytes(response.read())


def reference(path: Path):
    page = ElementTree.parse(path)
    lines = page.iterfind(".//{*}String")
    return tokens(" ".join(line.attrib["CONTENT"] for line in lines))


def run(engine):
    import pyseccomp as seccomp

    policy = seccomp.SyscallFilter(defaction=seccomp.ALLOW)
    for family in (socket.AF_INET, socket.AF_INET6):
        policy.add_rule(seccomp.ERRNO(errno.EPERM), "socket", seccomp.Arg(0, seccomp.EQ, family))
    policy.load()
    start = perf_counter()
    read, weights = reader(engine)
    warmup, _ = read(SAMPLES / "studio-invoice.png")
    if "Birch" not in warmup:
        raise ValueError("Warmup invoice was not read")
    startup = round(1000 * (perf_counter() - start))
    pages = {}
    for book in BOOKS:
        image = FILES / f"{book}.jpg"
        start = perf_counter()
        text, _ = read(image)
        elapsed = round(1000 * (perf_counter() - start), 1)
        actual = tokens(text)
        truth = reference(image.with_suffix(".xml"))
        if not actual or not truth:
            raise ValueError(f"Empty transcription for {book}")
        pages[book] = {
            "token_f1": round(2 * (truth & actual).total() / (truth.total() + actual.total()), 5),
            "ms": elapsed,
            "peak_kib": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss,
        }
    hashes = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(FILES.iterdir())}
    trial = {"weights": weights, "startup_ms": startup, "pages": pages}
    print(
        json.dumps(
            {
                "inputs": hashes,
                "cpu_affinity": sorted(os.sched_getaffinity(0)),
                "runs": {engine: [trial]},
            }
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("engine", choices=(*ENGINES, "prepare"))
    args = parser.parse_args()
    if args.engine == "prepare":
        prepare()
    else:
        os.environ.update(
            HOME=str(CACHE / "home"),
            CUDA_VISIBLE_DEVICES="",
            ORT_INTRA_OP_NUM_THREADS="4",
            OMP_NUM_THREADS="4",
            OPENBLAS_NUM_THREADS="1",
        )
        run(args.engine)
