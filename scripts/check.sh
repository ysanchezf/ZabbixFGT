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
for file in security/zabbixfgt_security/*.php security/zabbixfgt_security/*/*.php; do
    php -l "$file"
done
node --check security/zabbixfgt_security/assets/js/security.js
php tests/security.php
php tests/security_scope.php
python3 -B tests/security_feeds.py
python3 scripts/security_package.py --check
for file in wallboard/zabbixfgt_socnoc/*.php wallboard/zabbixfgt_socnoc/*/*.php; do
    php -l "$file"
done
node --check wallboard/zabbixfgt_socnoc/assets/js/socnoc.js
php tests/socnoc.php
python3 tests/threats.py
python3 -B tests/faz_disk.py
python3 -B tests/capacity.py
python3 scripts/socnoc_package.py --check
python3 tests/wan_teams.py
