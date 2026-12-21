# REQ-835: the server's own OCR (tesseract), for licence fronts, VIN, plate photos: plain code first, the model only when the
# text does not pass its checks. Built on the runner (scripts/deploy/web-vps.sh side_images) and sent as a file; bump OCR_VERSION in
# infra/vps/ai/models.env when this file or server.mjs changes.
FROM node:22-alpine
RUN apk add --no-cache tesseract-ocr tesseract-ocr-data-eng curl && adduser -D -u 10002 ocr
COPY server.mjs /app/server.mjs
USER ocr
EXPOSE 8080
CMD ["node", "/app/server.mjs"]
