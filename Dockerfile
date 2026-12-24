# Satu image untuk tiga peran: web (next start), worker, dan migrasi. Perintahnya ditentukan
# di deploy/docker-compose.produksi.yml. Tidak ada rahasia yang ikut ke dalam image.
FROM node:24-alpine

WORKDIR /app
# npx tidak perlu menghubungi registry hanya untuk menawarkan versi npm baru tiap kontainer menyala.
ENV NEXT_TELEMETRY_DISABLED=1 NPM_CONFIG_UPDATE_NOTIFIER=false

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Nama PO ikut tertanam di berkas peramban saat build.
ARG NEXT_PUBLIC_NAMA_PO="Horas Trans"
ENV NEXT_PUBLIC_NAMA_PO=$NEXT_PUBLIC_NAMA_PO
RUN npm run build && chown -R node:node /app/.next

ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
