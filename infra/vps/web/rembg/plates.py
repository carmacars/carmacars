"""Finds the license plates in a car photo (REQ-1393), on our own server and with no outside service.

Two models, both downloaded while the image is built (Dockerfile): a plate finder (open-image-models, MIT) and a car finder
(RF-DETR nano, Apache 2.0). The rule was set on 285 of the site's live photos:
  - the whole photo is read first, then four overlapping parts of it, so a small plate at the back is seen too;
  - a box the plate finder is not sure of counts only when it is sure of the same box in a closer crop;
  - a wide box must sit on a car: dashboard screens and wall signs look like plates to the finder, and are wide with no car
    around them. A wide box with no car is answered with sure = false, for a person to look at.
"""
import io
import os
import threading

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

MODELS = os.environ.get("PLATE_MODELS", "/opt/plates")
SIDE = 608
FULL_MIN = 0.10   # a box worth a closer look in the whole photo
PART_MIN = 0.25   # and in a part of it
SURE = 0.25       # sure in the whole photo
CLOSE_SURE = 0.70  # sure in the closer crop
WIDE = 0.12       # of the photo's width: from here a car must be around it
CAR_SURE = 0.85
LOOK = 0.50       # a wide box with no car is for a person from this score
CAR_CLASSES = (3, 6, 8)  # car, bus, truck
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)
_lock = threading.Lock()
_models: dict = {}


def _model(name: str):
    if name not in _models:
        o = ort.SessionOptions()
        o.intra_op_num_threads = 2
        o.enable_cpu_mem_arena = False  # the memory goes back after each photo: the background remover shares this container
        _models[name] = ort.InferenceSession(os.path.join(MODELS, name), o, providers=["CPUExecutionProvider"])
    return _models[name]


def _plates(im: Image.Image, least: float) -> list:
    """[x1, y1, x2, y2, score] in pixels of im."""
    w, h = im.size
    r = SIDE / max(w, h)
    nw, nh = max(1, round(w * r)), max(1, round(h * r))
    dx, dy = (SIDE - nw) // 2, (SIDE - nh) // 2
    sheet = Image.new("RGB", (SIDE, SIDE), (114, 114, 114))
    sheet.paste(im.resize((nw, nh), Image.Resampling.BILINEAR), (dx, dy))
    x = (np.asarray(sheet, np.float32) / 255).transpose(2, 0, 1)[None]
    out = _model("plate.onnx").run(None, {"images": x})[0]
    return [[(b[1] - dx) / r, (b[2] - dy) / r, (b[3] - dx) / r, (b[4] - dy) / r, float(b[6])] for b in out if b[6] >= least]


def _cars(im: Image.Image) -> list:
    """[x1, y1, x2, y2] in fractions of im."""
    x = (np.asarray(im.resize((384, 384), Image.Resampling.BILINEAR), np.float32) / 255 - MEAN) / STD
    boxes, logits = _model("car.onnx").run(["dets", "labels"], {"input": x.transpose(2, 0, 1)[None]})
    score = 1 / (1 + np.exp(-logits[0][:, CAR_CLASSES].max(axis=1)))
    return [[cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2] for (cx, cy, w, h), s in zip(boxes[0], score) if s >= CAR_SURE]


def _iou(a, b) -> float:
    i = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)


def _close(im: Image.Image, b) -> float:
    """The best score of the same box in a crop five times its width."""
    s = (b[2] - b[0]) * 2.5
    cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
    x0, y0 = int(max(0, cx - s)), int(max(0, cy - s))
    x1, y1 = int(min(im.width, cx + s)), int(min(im.height, cy + s))
    if x1 - x0 < 8 or y1 - y0 < 8:
        return 0.0
    near = [b[0] - x0, b[1] - y0, b[2] - x0, b[3] - y0]
    return max((p[4] for p in _plates(im.crop((x0, y0, x1, y1)), SURE) if _iou(p, near) > 0.3), default=0.0)


def find(data: bytes) -> list:
    """The plates of a photo, upright as people see it: fractions of its width and height, with the score and if it is sure."""
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    w, h = im.size
    with _lock:
        found = _plates(im, FULL_MIN)
        for ox in (0.0, 0.4):
            for oy in (0.0, 0.4):
                x0, y0 = int(w * ox), int(h * oy)
                part = im.crop((x0, y0, x0 + int(w * 0.6), y0 + int(h * 0.6)))
                for p in _plates(part, PART_MIN):
                    b = [p[0] + x0, p[1] + y0, p[2] + x0, p[3] + y0, 0.0]  # sure only by the closer crop
                    if all(_iou(b, f) < 0.3 for f in found):
                        found.append(b)
        out, cars = [], None
        for b in found:
            score = b[4] if b[4] >= SURE else _close(im, b)
            if score < SURE or (b[4] < SURE and score < CLOSE_SURE):
                continue
            sure = True
            if (b[2] - b[0]) / w >= WIDE:
                cars = _cars(im) if cars is None else cars
                cx, cy = (b[0] + b[2]) / 2 / w, (b[1] + b[3]) / 2 / h
                sure = any(c[0] <= cx <= c[2] and c[1] <= cy <= c[3] for c in cars)
                if not sure and score < LOOK:
                    continue
            x1, y1, x2, y2 = max(0.0, b[0] / w), max(0.0, b[1] / h), min(1.0, b[2] / w), min(1.0, b[3] / h)
            # plain numbers: the JSON answer cannot hold numpy's own
            out.append({"x": float(x1), "y": float(y1), "w": float(x2 - x1), "h": float(y2 - y1), "score": round(float(score), 3), "sure": bool(sure)})
    return out
