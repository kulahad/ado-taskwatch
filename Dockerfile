FROM node:22-alpine
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
RUN npm run build
ENV NODE_ENV=production DATA_DIR=/data
CMD ["node", "server/index.ts"]
