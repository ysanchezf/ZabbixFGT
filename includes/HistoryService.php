<?php declare(strict_types = 1);

namespace Modules\ObserniaFortiGateOverview\Includes;

use API;
use RuntimeException;

final class HistoryService {
	private const BUCKETS = 320;
	private const PAGE_SIZE = 6000;
	private const MAX_CALLS = 40;

	private int $calls = 0;
	private bool $partial = false;
	private array $buckets = [];
	private array $covered = [];

	public function __construct(private int $from, private int $until) {
	}

	/** Only full UTC hours can use trends. Read both partial edges from history. */
	public function read(array $items): array {
		$types = [];
		foreach ($items as $item) {
			$types[(int) $item['value_type']][] = (string) $item['itemid'];
		}
		$first = (int) ceil($this->from / 3600) * 3600;
		$end = intdiv($this->until, 3600) * 3600;
		if ($first < $end && $items) {
			$this->trends(array_column($items, 'itemid'), $first, $end);
		}

		foreach ($types as $type => $ids) {
			// Merge adjacent hours with the same missing series. Never count a trend twice.
			$to = $this->until;
			$pending = $ids;
			for ($hour = $end - 3600; $hour >= $first; $hour -= 3600) {
				$missing = array_values(array_filter($ids, fn($id) => !isset($this->covered[$id][$hour])));
				if ($pending !== $missing) {
					$this->raw($type, $pending, $hour + 3600, $to);
					$to = $hour + 3599;
					$pending = $missing;
				}
			}
			if ($first < $end && $pending !== $ids) {
				$this->raw($type, $pending, $first, $to);
				$to = $first - 1;
			}
			$this->raw($type, $ids, $this->from, $to);
		}

		$history = [];
		foreach ($this->buckets as $id => $points) {
			ksort($points);
			foreach ($points as [$clock, $sum, $min, $max, $count, $trend]) {
				$history[$id][] = [$clock, $sum / $count, $min, $max, $count, $trend];
			}
		}
		return ['history' => $history, 'partial' => $this->partial, 'until' => $this->until];
	}

	private function trends(array $ids, int $first, int $end): void {
		try {
			$rows = API::Trend()->get([
				'output' => ['itemid', 'clock', 'value_min', 'value_avg', 'value_max', 'num'],
				'itemids' => $ids,
				'time_from' => $first,
				'time_till' => $end - 1
			]);
		}
		catch (\Exception $e) {
			// The role may only have history.get. The raw path covers any missing hours.
			return;
		}
		foreach (is_array($rows) ? $rows : [] as $row) {
			$id = (string) $row['itemid'];
			$hour = (int) $row['clock'];
			$count = (int) $row['num'];
			if ($count < 1 || $hour < $first || $hour >= $end || isset($this->covered[$id][$hour])) {
				continue;
			}
			$this->covered[$id][$hour] = true;
			$this->add($id, $hour + 1800, (float) $row['value_avg'], (float) $row['value_min'],
				(float) $row['value_max'], $count, true);
		}
	}

	private function raw(int $type, array $ids, int $from, int $to): void {
		if (!$ids || $to < $from) {
			return;
		}
		if (++$this->calls > self::MAX_CALLS) {
			$this->partial = true;
			return;
		}

		$rows = API::History()->get([
			'output' => ['itemid', 'clock', 'value'],
			'history' => $type,
			'itemids' => $ids,
			'time_from' => $from,
			'time_till' => $to,
			'limit' => self::PAGE_SIZE + 1
		]);
		if (!is_array($rows)) {
			throw new RuntimeException('History unavailable');
		}
		if (count($rows) > self::PAGE_SIZE) {
			if ($from < $to) {
				// Split the time window instead of assuming equal collection rates.
				unset($rows);
				$mid = intdiv($from + $to, 2);
				$this->raw($type, $ids, $mid + 1, $to);
				$this->raw($type, $ids, $from, $mid);
				return;
			}
			$this->partial = true;
		}
		foreach ($rows as $row) {
			$value = (float) $row['value'];
			$this->add((string) $row['itemid'], (int) $row['clock'], $value, $value, $value, 1);
		}
	}

	private function add(string $id, int $clock, float $avg, float $min, float $max, int $num, bool $trend = false): void {
		$index = min(self::BUCKETS - 1, intdiv(($clock - $this->from) * self::BUCKETS,
			max(1, $this->until - $this->from)));
		[$last, $sum, $low, $high, $n, $hourly] = $this->buckets[$id][$index] ?? [$clock, 0, $min, $max, 0, false];
		$this->buckets[$id][$index] = [max($last, $clock), $sum + $avg * $num,
			min($low, $min), max($high, $max), $n + $num, $hourly || $trend];
	}
}
