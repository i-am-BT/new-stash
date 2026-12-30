FROM python:3.12-slim

LABEL org.opencontainers.image.source="https://github.com/i-am-BT/new-stash" \
      org.opencontainers.image.description="stash-115 service and workers for new-stash" \
      org.opencontainers.image.licenses="LicenseRef-MITNC-1.1"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    STASH_115_BIND_HOST=0.0.0.0 \
    STASH_115_BIND_PORT=13313 \
    STASH_115_STATE_DIR=/app/state

RUN apt-get update && \
    apt-get install -y --no-install-recommends ffmpeg ca-certificates && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

COPY . /app

RUN mkdir -p /app/state /downloads/m3u8 /cd2-mount && \
    chmod 0700 /app/state

EXPOSE 13313

CMD ["python3", "/app/stash_115_service.py"]
