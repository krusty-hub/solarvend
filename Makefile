.PHONY: setup dev test
PROCESSES ?=
setup:
	python3 -m venv .venv
	.venv/bin/pip install -r requirements.txt
	npm --prefix frontend ci
	.venv/bin/python -m grid.setup --demo

dev:
	.venv/bin/honcho start $(PROCESSES)

test:
	.venv/bin/python -m unittest discover -s tests -v
