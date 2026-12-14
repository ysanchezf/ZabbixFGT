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
node --test tests/widget.test.cjs
python3 scripts/package.py
python3 tests/repair.py
python3 tests/observations.py
