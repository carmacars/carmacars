# The background remover of the site's cutouts (r48 O, 3080), built here from a pinned rembg on PyPI instead of a third-party
# image: python slim, rembg 2.0.87 with the CPU runtime, and a small server (server.py) with the one call the site makes,
# POST /api/remove (multipart: file, model) -> PNG with transparency. The model's weights are downloaded while the image is built
# (so the first request is not waiting for a download) and stay in the image; /root/.u2net is a volume only as a cache for other models.
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 U2NET_HOME=/root/.u2net
RUN pip install "rembg[cpu]==2.0.87" "fastapi>=0.128,<1" "uvicorn==0.40.0" "python-multipart>=0.0.31,<0.1"
# the model the site asks for (web/src/server/site-cutouts.ts: isnet-general-use, about 180 MB)
RUN python -c "from rembg import new_session; new_session('isnet-general-use')"
# REQ-1393: the plate finder's two models (plates.py), each checked against its fingerprint: open-image-models' plate finder (MIT)
# and RF-DETR nano (Apache 2.0), from the same project's releases on GitHub. They stay in the image, never in the repository.
RUN python -c "import hashlib, os, urllib.request as u; os.makedirs('/opt/plates'); \
base = 'https://github.com/ankandrew/open-image-models/releases/download/assets/'; \
want = {'plate.onnx': ('yolo-v9-s-608-license-plates-end2end.onnx', '2b878b38d9aa07b6ddc3ea75c4ffcb39869bc5c218e0a14002f60ab2f7b0be9a'), 'car.onnx': ('rf-detr-nano-384-coco.onnx', 'fdcdd1c566ed4ab4d3700ca1ce6f03edadfec2a0655432e40e4c2734623feaec')}; \
got = {n: u.urlopen(base + f, timeout=300).read() for n, (f, h) in want.items()}; \
assert all(hashlib.sha256(got[n]).hexdigest() == h for n, (f, h) in want.items()), 'a model is not the one that was checked'; \
[open('/opt/plates/' + n, 'wb').write(b) for n, b in got.items()]"
WORKDIR /app
COPY server.py plates.py /app/
EXPOSE 7000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:7000/healthz', timeout=4)"
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "7000", "--workers", "1"]
