# REQ-1148: the role agents' runner (office-agent/) as a container on the company's server, next to the website. Built on the server
# by scripts/deploy/agents.sh install from the office-agent files (no Node needed on the host).
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
# REQ-1217: a headless Chromium for the browser tools (Playwright MCP): 407 ETR and the ticket sites. Its profile and the
# sign-in secrets file live in /state (the volume), so a sign-in survives a new image.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx --no-install playwright install --with-deps chromium && rm -rf /var/lib/apt/lists/*
COPY *.mjs roles.json business.json ./
COPY briefs ./briefs
USER node
ENV HOME=/tmp CARMA_STATE_DIR=/state
CMD ["node", "agent.mjs"]
