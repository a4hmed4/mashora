.PHONY: up down migrate makemigrations seed test lint schema
up:
	docker compose up --build
down:
	docker compose down
migrate:
	python manage.py migrate
makemigrations:
	python manage.py makemigrations
seed:
	python manage.py seed_demo
test:
	pytest
lint:
	ruff check .
	mypy .
schema:
	python manage.py spectacular --file mashoraapi.yaml
