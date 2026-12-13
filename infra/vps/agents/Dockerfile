# REQ-1148: the role agents' runner (office-agent/) as a container on the company's server, next to the website. Built on the server
# by scripts/deploy/agents.sh install from the office-agent files (no Node needed on the host).
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY *.mjs roles.json ./
COPY briefs ./briefs
USER node
ENV HOME=/tmp CARMA_STATE_DIR=/state
CMD ["node", "agent.mjs"]
