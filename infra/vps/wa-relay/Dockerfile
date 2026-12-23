# REQ-1042: the WhatsApp group poster. Built on the server by scripts/deploy/wa-relay.sh install (no Node needed on the host).
FROM node:22-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY relay.mjs compose.mjs ./
USER node
CMD ["node", "relay.mjs"]
