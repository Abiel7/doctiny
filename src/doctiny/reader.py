"""A reusable CPU reader for single documents and batches."""

from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal

import indra_ocr

from .tables import separate_rate_columns

WEIGHTS = Path(__file__).with_name("weights")
type OutputFormat = Literal["markdown", "text", "json"]


class DocumentError(ValueError):
    """The input could not be parsed completely."""


def verify_weights() -> None:
    """Verify the bundled files before giving them to ONNX Runtime."""
    for line in (WEIGHTS / "SHA256SUMS").read_text(encoding="ascii").splitlines():
        digest, name = line.split("  ", 1)
        actual = hashlib.sha256((WEIGHTS / name).read_bytes()).hexdigest()
        if digest != actual:
            raise OSError(f"Checksum mismatch for Indra Tiny file {name}.")


@dataclass(frozen=True, slots=True)
class Document:
    """In-order native pages, including word positions and confidence scores."""

    pages: tuple[indra_ocr.Page, ...]

    @property
    def markdown(self) -> str:
        return "\n\n---\n\n".join(
            page.markdown if page.markdown is not None else page.text for page in self.pages
        )

    @property
    def text(self) -> str:
        return "\n\f\n".join(page.text for page in self.pages)

    def render(self, output: OutputFormat = "markdown") -> str:
        """Serialize a complete document without including the input filename."""
        if output == "json":
            pages = [{"number": i, **asdict(page)} for i, page in enumerate(self.pages, 1)]
            return json.dumps({"pages": pages}, indent=2, ensure_ascii=False, allow_nan=False)
        if output == "text":
            return self.text
        if output == "markdown":
            return self.markdown
        raise ValueError(f"Unknown output format {output}")


class DocTiny:
    """Load a single Indra Tiny converter and reuse it for many inputs."""

    def __init__(
        self,
        *,
        force_ocr: bool = False,
        keep_headers: bool = False,
        auto_rotate: bool = True,
        threads: int = 4,
    ) -> None:
        if threads < 1:
            raise ValueError("Use at least one CPU thread.")
        verify_weights()
        self._reader = indra_ocr.load(
            path=WEIGHTS,
            variant="tiny",
            providers=["CPUExecutionProvider"],
            mode="ocr" if force_ocr else "auto",
            furniture=keep_headers,
            threads=threads,
            words=True,
        )
        self._auto_rotate = auto_rotate

    def read(
        self, source: str | Path, *, max_pages: int = 0, password: str | None = None
    ) -> Document:
        """Read a PDF or image. The default reads every page of the document."""
        pages: list[indra_ocr.Page] = []
        try:
            for index, page in self._reader.convert(
                source,
                max_pages=max_pages,
                password=password,
                rotation=None if self._auto_rotate else 0,
            ):
                if page.source == "error":
                    raise DocumentError(f"Page {index + 1} failed. {page.note}")
                if page.markdown:
                    page.markdown = separate_rate_columns(page.markdown)
                pages.append(page)
        except indra_ocr.InputError as error:
            raise DocumentError(str(error)) from error
        if not pages:
            raise DocumentError("This document contains no pages.")
        return Document(tuple(pages))
