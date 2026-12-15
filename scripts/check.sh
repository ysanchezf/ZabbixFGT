#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
for file in Widget.php actions/*.php includes/*.php views/*.php tests/*.php; do
    php -l "$file"
done
for file in assets/js/*.js; do
    node --check "$file"
done
php tests/backend.php
python3 scripts/standalone.py --check
python3 -B scripts/migration.py --check
node --test tests/*.test.cjs
python3 scripts/package.py
python3 tests/repair.py
python3 tests/observations.py
