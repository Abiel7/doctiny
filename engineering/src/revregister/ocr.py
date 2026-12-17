"""The only inference path. No automatic model downloads or external endpoints."""

from functools import lru_cache

from .geometry import unturn


@lru_cache(maxsize=1)
def engine():
    import cv2
    import indra_ocr
    import onnxruntime as ort
    from doctiny.reader import WEIGHTS, verify_weights

    verify_weights()
    ort.disable_telemetry_events()

    cv2.ocl.setUseOpenCL(False)
    cv2.setNumThreads(1)
    model = indra_ocr.load(
        path=WEIGHTS,
        variant="tiny",
        mode="ocr",
        providers=["CPUExecutionProvider"],
        words=True,
        threads=4,
        furniture=True,
        math=False,
        rot_gate=False,
    )
    return model.ocr


def recognize(pixels):
    h, w = pixels.shape[:2]
    page = engine()(pixels)
    lines = []
    for line in page.lines:
        conf = round(float(line.conf), 6)
        if not line.text.strip():
            continue
        words = [{"text": z.text, "box": unturn(z.box, page.rotation, w, h)} for z in line.words or []]
        lines.append(
            {
                "text": line.text,
                "words": words,
                "box": unturn(line.box, page.rotation, w, h),
                "confidence": conf,
            }
        )
    return {"lines": lines, "turn": int(page.rotation), "skew": float(page.skew)}
