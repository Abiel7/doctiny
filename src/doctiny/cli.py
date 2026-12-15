"""DocTiny command line. One model session per invocation."""

from __future__ import annotations

import argparse
import sys
from importlib.metadata import version
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import TYPE_CHECKING

from .reader import DocTiny, OutputFormat

if TYPE_CHECKING:
    from collections.abc import Sequence

EXTENSIONS: dict[OutputFormat, str] = {"markdown": ".md", "text": ".txt", "json": ".json"}


def parser() -> argparse.ArgumentParser:
    command = argparse.ArgumentParser(
        prog="doctiny", description="Read PDFs and images locally with Indra Tiny."
    )
    command.add_argument("files", metavar="FILE", type=Path, nargs="+")
    command.add_argument(
        "-f",
        "--format",
        choices=EXTENSIONS,
        help="Default is Markdown or the output file extension.",
    )
    destination = command.add_mutually_exclusive_group()
    destination.add_argument("-o", "--output", type=Path, help="Write one file instead of stdout.")
    destination.add_argument("--output-dir", type=Path, help="Write one result per input file.")
    command.add_argument("--threads", type=int, default=4, help="CPU threads for Indra Tiny.")
    command.add_argument(
        "--max-pages", type=int, default=0, help="Read the first N pages. Zero reads all."
    )
    command.add_argument("--force-ocr", action="store_true", help="Ignore the PDF text layer.")
    command.add_argument(
        "--no-rotate", action="store_true", help="Skip automatic page orientation."
    )
    command.add_argument(
        "--keep-headers", action="store_true", help="Keep headers and footers in Markdown."
    )
    command.add_argument("--version", action="version", version=f"DocTiny {version('doctiny')}")
    return command


def output_format(explicit: OutputFormat | None, output: Path | None) -> OutputFormat:
    if explicit:
        return explicit
    if output:
        for fmt, extension in EXTENSIONS.items():
            if extension == output.suffix.lower():
                return fmt
    return "markdown"


def write_file(destination: Path, value: str) -> None:
    """Replace an existing result only after serialization and writing succeed."""
    destination.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(
        mode="w", dir=destination.parent, encoding="utf-8", delete=False
    ) as stream:
        temporary = Path(stream.name)
        try:
            stream.write(value)
            stream.close()
            temporary.replace(destination)
        finally:
            temporary.unlink(missing_ok=True)


def main(argv: Sequence[str] | None = None) -> int:
    command = parser()
    args = command.parse_args(argv)
    if len(args.files) > 1 and not args.output_dir:
        command.error("Use --output-dir when reading several files.")
    if args.threads <= 0 or args.max_pages < 0:
        command.error("--threads must be positive and --max-pages cannot be negative.")

    fmt = output_format(args.format, args.output)
    sources: list[Path] = args.files
    destinations: list[Path | None] = [
        args.output_dir / (source.stem + EXTENSIONS[fmt]) if args.output_dir else args.output
        for source in sources
    ]
    resolved = [path.resolve() for path in destinations if path]
    if len(set(resolved)) != len(resolved):
        command.error("Two inputs would use the same output filename.")
    if set(resolved).intersection(source.resolve() for source in sources):
        command.error("An output would overwrite an input document.")

    try:
        reader = DocTiny(
            force_ocr=args.force_ocr,
            keep_headers=args.keep_headers,
            auto_rotate=not args.no_rotate,
            threads=args.threads,
        )
    except (OSError, ValueError) as error:
        print(f"doctiny: {error}", file=sys.stderr)
        return 1

    status = 0
    for source, destination in zip(sources, destinations, strict=True):
        try:
            document = reader.read(source, max_pages=args.max_pages)
            value = document.render(fmt) + "\n"
            if destination is not None:
                write_file(destination, value)
            else:
                sys.stdout.write(value)
        except BrokenPipeError:
            return 0
        except (OSError, ValueError) as error:
            print(f"doctiny: {source.name}: {error}", file=sys.stderr)
            status = 1
    return status
