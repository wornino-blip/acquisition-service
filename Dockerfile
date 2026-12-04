FROM node:24-bookworm-slim

# Certificados del sistema, para --use-system-ca (conexión HTTPS con KUNNA)
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Las fechas del log en hora de España (el cálculo de fechas ya usa Europe/Madrid)
ENV TZ=Europe/Madrid

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .

ENV PORT=3001
EXPOSE 3001

CMD ["node", "--use-system-ca", "server.js"]