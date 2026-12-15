# syntax=docker/dockerfile:1

FROM node:24-slim AS frontend-builder

WORKDIR /frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build


FROM python:3.13-slim

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /usr/local/bin/

WORKDIR /app

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev

COPY . /app
COPY --from=frontend-builder /frontend/dist /app/frontend/dist

ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN DJANGO_SECRET_KEY=build-dummy \
    DATABASE_URL=postgres://build:build@localhost/build \
    python manage.py collectstatic --noinput --settings=config.settings.prod

RUN groupadd -g 10001 atomed \
    && useradd -u 10001 -g atomed -M -s /usr/sbin/nologin atomed

USER 10001:10001

EXPOSE 8000

CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "3", "--threads", "2", "--timeout", "60", "--graceful-timeout", "30", "--capture-output", "--access-logfile", "-", "--error-logfile", "-"]
