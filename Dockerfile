FROM node:22-slim
WORKDIR /app
COPY . .
# Font KaTeX (woff2) la file nhi phan, khong dua vao Git — tai ve trong luc build.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/* \
  && node scripts/fetch-katex-fonts.mjs \
  && mkdir -p /app/data && chown -R node:node /app
ENV DATA_DIR=/app/data TRUST_PROXY=1 PORT=3000
# Khong dung USER node o day: o dia Railway gan vao /app/data thuoc ve root,
# app chay bang user node se khong tao duoc thu muc /app/data/files (EACCES)
# nen container chay bang root nhu ban chay Railpack truoc do.
EXPOSE 3000
# Khong dung VOLUME o day: Railway khong ho tro lenh VOLUME trong Dockerfile,
# o dia ben cua Railway da gan san vao /app/data (bien DATA_DIR).
CMD ["node","--disable-warning=ExperimentalWarning","server/index.mjs"]
