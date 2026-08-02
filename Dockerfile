FROM node:20-alpine

WORKDIR /app/backend

# Install dependencies first for better layer caching
COPY backend/package.json backend/package-lock.json* ./
RUN npm install --omit=dev

# Copy the rest of the backend and the frontend it serves
COPY backend/ ./
COPY frontend/ ../frontend/

EXPOSE 3000

CMD ["node", "server.js"]
