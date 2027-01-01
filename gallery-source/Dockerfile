FROM python:3.11-slim

WORKDIR /app
RUN useradd --system --uid 10001 --no-create-home --shell /usr/sbin/nologin gallery \
    && mkdir -p /app/state /data/galleries \
    && chown -R gallery:gallery /app /data/galleries

COPY entrypoint.py catalog_db.py server.py crawler.py gallery-ui.js /app/
RUN chmod 644 /app/catalog_db.py /app/gallery-ui.js \
    && chmod 755 /app/entrypoint.py /app/server.py /app/crawler.py

ENV PYTHONUNBUFFERED=1 \
    GALLERY_BIND_HOST=0.0.0.0 \
    GALLERY_BIND_PORT=13318 \
    GALLERY_HOST_ROOT=/data/galleries \
    GALLERY_STASH_ROOT=/data/galleries \
    GALLERY_STATE_DIR=/app/state \
    GALLERY_SCENE_SYNC_ENABLED=false

EXPOSE 13318
CMD ["python3", "/app/entrypoint.py", "/app/server.py"]
