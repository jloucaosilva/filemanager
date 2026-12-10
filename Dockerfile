FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY index.js ./
COPY public ./public

ENV UPLOAD_PORT=5031
ENV UPLOAD_LISTEN_ON=0.0.0.0
# UPLOAD_DIR é montado de fora (partilha SMB da máquina Windows) — ver
# docker-compose.yml, não definir aqui.
EXPOSE 5031

ENTRYPOINT ["node", "index.js"]
