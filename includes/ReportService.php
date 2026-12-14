<?php declare(strict_types = 1);

namespace Modules\ObserniaFortiGateOverview\Includes;

use API;
use RuntimeException;

/** On-demand statistics from actual observations. Never derive outages or percentiles from hourly means. */
final class ReportService {
	private const PAGE = 5000;
	private const LIMIT = 50000;


	/** Fetch one bounded slice. Repeat the last second if it could straddle pages. */
	public static function page(array $items, int $from, int $until): array {
		$types = $points = [];
		foreach ($items as $item) {
			$type = (int) $item['value_type'];
			$kind = self::kind($item['key_']);
			if (!$kind || !in_array($type, $kind === 'primary' ? [1, 4] : [0, 3], true)) {
				return ['unavailable' => true];
			}
			$types[$type][] = (string) $item['itemid'];
			$points[$item['itemid']] = [];
		}
		$next = $until;
		$size = intdiv(24000, count($types));
		foreach ($types as $type => $ids) {
			$rows = API::History()->get([
				'output' => ['itemid', 'clock', 'value'], 'itemids' => $ids, 'history' => $type,
				'time_from' => $from, 'time_till' => $next - 1, 'sortfield' => 'clock',
				'sortorder' => 'ASC', 'limit' => $size + 1
			]);
			if (!is_array($rows)) {
				return ['unavailable' => true];
			}
			if (count($rows) > $size) {
				$next = min($next, (int) end($rows)['clock']);
				if ($next <= $from) {
					return ['unavailable' => true];
				}
			}
			foreach ($rows as $row) {
				$t = (int) $row['clock'];
				if ($t < $next && $t >= $from) {
					$points[$row['itemid']][$t] = $type === 0 || $type === 3
						? (float) $row['value'] : (string) $row['value'];
				}
			}
		}
		$result = [];
		foreach ($points as $id => $series) {
			$packed = [];
			foreach ($series as $t => $value) {
				if ($t < $next) {
					$packed[] = $t - $from;
					$packed[] = $value;
				}
			}
			$result[(string) $id] = $packed;
		}
		return ['series' => $result, 'next' => $next];
	}

	public static function kind(string $key): ?string {
		return match (true) {
			$key === 'icmpping' => 'ping',
			str_starts_with($key, 'net.if.status[') => 'snmp',
			str_starts_with($key, 'fgate.netif.status[') || str_starts_with($key, 'zfg.ike.status[') => 'link',
			str_starts_with($key, 'vpn.tunnel.status[') => 'vpn',
			str_starts_with($key, 'ha.primary.serialnumber[') || $key === 'zfg.sdwan.active' => 'primary',
			str_starts_with($key, 'ha.sync.status[') => 'sync',
			(bool) preg_match('/^(?:net\.if|fgate\.netif|vpn\.tunnel)\.(in|out)\[/', $key) => 'traffic',
			(bool) preg_match('/^(?:fgate\.)?sdwan_health\.(state|status)\[/', $key) => 'probe',
			(bool) preg_match('/^(?:fgate\.)?sdwan_health\.(latency|jitter|loss)\[/', $key) => 'sla',
			default => null
		};
	}

	public static function read(array $item, int $from, int $until, int $gap, float $limit): array {
		$kind = self::kind($item['key_']);
		$type = (int) $item['value_type'];
		if (!$kind || !in_array($type, $kind === 'primary' ? [1, 4] : [0, 3], true)) {
			throw new RuntimeException('Unsupported report item');
		}
		// The official HA serial item discards unchanged values for up to six hours.
		if ($kind === 'primary') {
			$gap = max($gap, 6 * 3600 + 300);
		}
		$samples = [];
		$end = $until - 1;
		$pages = 0;
		$partial = false;
		// The widget operates at one-second resolution. Deduplicate identical timestamps.
		while ($end >= $from) {
			$rows = API::History()->get([
				'output' => ['clock', 'value'],
				'itemids' => [(string) $item['itemid']],
				'history' => $type,
				'time_from' => $from,
				'time_till' => $end,
				'sortfield' => 'clock',
				'sortorder' => 'DESC',
				'limit' => self::PAGE
			]);
			if (!is_array($rows)) {
				throw new RuntimeException('History unavailable');
			}
			foreach ($rows as $row) {
				$samples[(int) $row['clock']] = $row['value'];
			}
			if (count($rows) < self::PAGE) {
				break;
			}
			$end = (int) end($rows)['clock'] - 1;
			if (++$pages * self::PAGE >= self::LIMIT) {
				$partial = $end >= $from;
				break;
			}
		}
		return self::summarize($samples, $from, $until, $gap, $kind, $limit) + ['partial' => $partial];
	}

	public static function summarize(array $samples, int $from, int $until, int $gap, string $kind, float $limit): array {
		ksort($samples, SORT_NUMERIC);
		$seen = $ok = $changes = $outages = 0;
		$volume = 0.0;
		$values = $events = [];
		$last = $previous = $last_up = $last_down = null;
		foreach ($samples as $clock => $raw) {
			$v = (float) $raw;
			$state = match ($kind) {
				'primary' => (string) $raw !== '' ? (string) $raw : null,
				'traffic' => $v,
				'sla' => $v <= $limit,
				'vpn' => in_array($v, [1.0, 2.0], true) ? $v === 2.0 : null,
				'snmp' => in_array($v, [1.0, 2.0, 6.0, 7.0], true) ? $v === 1.0 : null,
				'probe' => in_array($v, [0.0, 1.0, 2.0], true) ? $v === 0.0 : null,
				default => in_array($v, [0.0, 1.0], true) ? $v === 1.0 : null
			};
			if ($kind === 'traffic' || $kind === 'sla') {
				$values[] = $v;
			}
			if ($last !== null && $previous !== null) {
				$dt = min($clock - $last, $gap);
				$seen += $dt;
				if ($previous === true) {
					$ok += $dt;
				}
				if ($kind === 'traffic') {
					$volume += $previous * $dt / 8;
				}
				if ($kind !== 'traffic' && $clock - $last <= $gap && $state !== null && $state !== $previous) {
					$changes++;
					if ($state === false) {
						$outages++;
						$last_down = $clock;
					}
					if ($state === true) {
						$last_up = $clock;
					}
					$events[] = [$clock, $state];
					if (count($events) > 50) {
						array_shift($events);
					}
				}
			}
			$last = $clock;
			$previous = $state;
		}
		if ($previous !== null) {
			$tail = min($gap, $until - $last);
			$seen += $tail;
			$ok += $previous === true ? $tail : 0;
			if ($kind === 'traffic') {
				$volume += $previous * $tail / 8;
			}
		}
		sort($values, SORT_NUMERIC);
		$binary = !in_array($kind, ['primary', 'traffic'], true);
		return [
			'count' => count($samples), 'coverage' => 100 * $seen / max(1, $until - $from),
			'percent' => $binary && $seen ? 100 * $ok / $seen : null,
			'failed' => $binary && $seen ? $seen - $ok : null, 'changes' => $changes,
			'outages' => $outages, 'last_up' => $last_up, 'last_down' => $last_down,
			'events' => $events, 'bytes' => $kind === 'traffic' && $seen ? $volume : null,
			'p95' => $values ? $values[(int) ceil(count($values) * .95) - 1] : null
		];
	}
}
