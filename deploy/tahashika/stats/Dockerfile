# 利用状況ダッシュボード（アクセスログの集計と画面の配信）
FROM node:24-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY *.js ./
COPY public ./public
EXPOSE 8082
CMD ["node", "server.js"]
