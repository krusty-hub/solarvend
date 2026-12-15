FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app

# mosquitto_passwd is needed by grid.setup to hash broker credentials.
RUN apt-get update \
    && apt-get install -y --no-install-recommends mosquitto \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY grid ./grid
COPY migrations ./migrations
COPY alembic.ini .
COPY docker/entrypoint.sh /entrypoint.sh
COPY scripts/render-start.sh ./scripts/render-start.sh
RUN chmod +x /entrypoint.sh \
    && useradd --create-home solarvend \
    && mkdir -p /app/.local \
    && chown -R solarvend:solarvend /app
USER solarvend

EXPOSE 8000
ENTRYPOINT ["/entrypoint.sh"]
CMD ["python", "-m", "uvicorn", "grid.api:app", "--host", "0.0.0.0", "--port", "8000"]
