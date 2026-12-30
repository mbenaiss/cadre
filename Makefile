.PHONY: all lint build test image apk
all: lint build test

lint:
	shellcheck install.sh cli/wallframe

build:
	cd dashboard && bun install --frozen-lockfile && bun run build

test:
	cd dashboard && bun test && bun test --preload ./test/french.js
	cd server && bun test
	cd icloud && bun test
	cd cli && bun test
	sh android/test.sh

image:
	docker build -t wallframe:dev .

apk:
	android/build.sh
