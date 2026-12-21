# 前端打包後交給 FastAPI 一起提供，正式環境只需要這個服務加上爬蟲。
FROM node:22-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
RUN useradd --system --uid 10001 app && mkdir -p /data && chown app /data
COPY api/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY api/app ./app
COPY --from=web /web/dist ./frontend/dist
ENV DATABASE_PATH=/data/interview.db FRONTEND_DIST=/app/frontend/dist
USER app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
