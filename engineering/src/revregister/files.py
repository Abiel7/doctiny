"""PDF I/O and previews. PDFium calls in each process share a mutex."""

import hashlib
import io
import os
from contextlib import contextmanager
from threading import RLock

import pypdfium2 as pdf

from .util import MAX_BYTES, MAX_PAGES, Problem, file_digest, new_id

PDF_LOCK = RLock()


def inspect_file(src, folder):
    path = folder / (new_id() + ".part")
    h = hashlib.sha256()
    size = 0
    try:
        with path.open("xb") as stream:
            while buf := src.read(1024 * 1024):
                if not size and b"%PDF-" not in buf[:1024]:
                    raise Problem("Choose a valid PDF file")
                size += len(buf)
                if size > MAX_BYTES:
                    raise Problem("Each PDF must be 512 MiB or smaller", 413)
                h.update(buf)
                stream.write(buf)
            stream.flush()
            os.fsync(stream.fileno())
        if not size:
            raise Problem("An uploaded file is empty")
        try:
            with PDF_LOCK, pdf.PdfDocument(path) as doc:
                n = len(doc)
        except (pdf.PdfiumError, ValueError, OSError) as exc:
            raise Problem("Unable to open a PDF. Use an unencrypted file.") from exc
        if not 1 <= n <= MAX_PAGES:
            raise Problem(f"Each PDF must have 1 to {MAX_PAGES} pages")
        return path, {"sha256": h.hexdigest(), "bytes": size, "pages": n}
    except BaseException:
        path.unlink(missing_ok=True)
        raise


def verify_file(path, expected):
    if not path.exists() or file_digest(path) != expected:
        raise Problem("Original PDF failed its digest check", 409)


@contextmanager
def prepared(store, user, *sources):
    staged = []
    try:
        for src in sources:
            staged.append(inspect_file(src, store.directory(user.workspace)))
        yield staged
    finally:
        for path, _ in staged:
            path.unlink(missing_ok=True)


def install_files(store, user, staged):
    for path, record in staged:
        dest = store.blob(user.workspace, record["sha256"])
        try:
            os.link(path, dest)
        except FileExistsError:
            verify_file(dest, record["sha256"])


def preview(path, number, side_px, clip=None):
    with PDF_LOCK, pdf.PdfDocument(path) as doc:
        if not 1 <= number <= len(doc):
            raise Problem("Page not found", 404)
        page = doc[number - 1]
        try:
            x1, y1, x2, y2 = clip or (0.0, 0.0, 1.0, 1.0)
            if not (0 <= x1 < x2 <= 1 and 0 <= y1 < y2 <= 1):
                raise Problem("Invalid preview bounds")
            w, h = page.get_size()
            scale = min(10, side_px / max(w * (x2 - x1), h * (y2 - y1)))
            crop = (w * x1, h * (1 - y2), w * (1 - x2), h * y1)
            bm = page.render(scale=scale, crop=crop, draw_annots=True)
            try:
                file = io.BytesIO()
                bm.to_pil().convert("RGB").save(file, format="PNG", compress_level=2)
                return file.getvalue()
            finally:
                bm.close()
        finally:
            page.close()
