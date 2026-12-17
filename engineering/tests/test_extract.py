import io

import pypdfium2 as pdf
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas

from revregister.extract import extract


def image_page(mixed=False, turn=0):
    vector = io.BytesIO()
    c = Canvas(vector, pagesize=(612, 396), invariant=True)
    c.setFont("Helvetica", 20)
    for i, tag in enumerate(["P-100", "V-103", "FT-975", "TT-241"]):
        c.drawString(100, 300 - i * 60, tag)
    c.showPage()
    c.save()
    with pdf.PdfDocument(vector.getvalue()) as d:
        page = d[0]
        bitmap = page.render(scale=2)
        img = bitmap.to_pil().convert("RGB")
        bitmap.close()
        page.close()
    path = io.BytesIO()
    c = Canvas(path, pagesize=(612, 396), invariant=True)
    c.drawImage(ImageReader(img), 0, 0, 612, 396)
    if mixed:
        c.drawString(30, 355, "UNIT-400")
    if turn:
        c.setPageRotation(turn)
    c.showPage()
    c.save()
    path.seek(0)
    return path


def test_scan():
    cache = {}
    with pdf.PdfDocument(image_page()) as d:
        data, stats = extract(d[0], cache_get=cache.get, cache_put=cache.__setitem__)
        print([(i["tag"], i["box"]) for i in data["occurrences"]], data["ocr"]["turn"])
        assert stats["inference_calls"] == 1 and stats["ocr_cache_hits"] == 0
        assert "no_text" in data["flags"]
        assert len(data["occurrences"]) >= 2
        assert all(i["route"] == "ocr" for i in data["occurrences"])
        data2, stats2 = extract(d[0], cache_get=cache.get, cache_put=cache.__setitem__)
        assert stats2["inference_calls"] == 0 and stats2["ocr_cache_hits"] == 1 and data2 == data


def test_mixed():
    with pdf.PdfDocument(image_page(True)) as d:
        data, stats = extract(d[0])
        assert stats["inference_calls"] == 1
        assert "substantial_raster" in data["flags"]
        assert any(i["route"] == "text" and i["tag"] == "UNIT-400" for i in data["occurrences"])
        assert any(i["route"] == "ocr" for i in data["occurrences"])


def test_rotated_native_corners_and_box():
    from revregister.geometry import area

    buf = io.BytesIO()
    c = Canvas(buf, pagesize=(500, 700), invariant=True)
    for rotation in (0, 90, 180, 270):
        c.setPageRotation(rotation)
        c.setFont("Helvetica", 16)
        c.drawString(110, 278, "PT-444")
        c.showPage()
    c.save()
    with pdf.PdfDocument(buf.getvalue()) as doc:
        for page in doc:
            data, _stats = extract(page)
            match = data["occurrences"][0]
            assert match["tag"] == "PT-444" and area(match["box"]) > 0
            bm = page.render(scale=2, grayscale=True)
            try:
                image = bm.to_pil()
                x, y, x1, y1 = match["box"]
                region = image.crop(
                    (x * image.width, y * image.height, x1 * image.width, y1 * image.height)
                )
                assert region.getextrema()[0] < 100
            finally:
                bm.close()
                page.close()


def test_dense_visual_tiles():
    import numpy as np

    from revregister.visual import compare_images

    a = np.zeros((300, 400), dtype=np.uint32)
    b = a.copy()
    b[30:250, 90:330] = 182
    assert compare_images(a, b)["boxes"] == [[90 / 400, 30 / 300, 330 / 400, 250 / 300]]
