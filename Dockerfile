# syntax=docker/dockerfile:1

# ---------- Etapa 1: build da aplicação React/Vite ----------
FROM node:22-alpine AS build

WORKDIR /app

# Instala dependências primeiro para aproveitar cache de camadas
COPY package*.json ./
RUN npm ci

# Copia o restante do código e gera o build de produção
COPY . .
RUN npm run build

# ---------- Etapa 2: servidor Nginx para produção ----------
FROM nginx:1.27-alpine AS production

# Remove o conteúdo padrão do Nginx
RUN rm -rf /usr/share/nginx/html/*

# Copia o build estático gerado na etapa anterior
COPY --from=build /app/dist /usr/share/nginx/html

# Configuração customizada do Nginx (SPA fallback, gzip, cache de assets)
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --quiet --tries=1 --spider http://localhost:80/ || exit 1

CMD ["nginx", "-g", "daemon off;"]
