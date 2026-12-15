<?php declare(strict_types=1);

namespace Modules\ZabbixFgtSecurity\Includes;

use API;

/** CHANGE_PER_SECOND measures events/s. Integrate only represented time. */
final class Rates {
	public const KEYS = [
		'ips.detected.total[fgIpsIntrusionsDetected.0]' => 'detected',
		'ips.blocked[fgIpsIntrusionsBlocked.0]' => 'blocked',
		'ips.detected.crit[fgIpsCritSevDetections.0]' => 'critical',
		'ips.detected.high[fgIpsHighSevDetections.0]' => 'high',
		'ips.detected.med[fgIpsMedSevDetections.0]' => 'medium',
		'ips.detected.low[fgIpsLowSevDetections.0]' => 'low',
		'ips.detected.info[fgIpsInfoSevDetections.0]' => 'info',
		'system.uptime[fgSysUpTime.0]' => 'uptime',
		'system.hw.serialnumber' => 'identity',
		'ips.database.version[fgSysVersionIps.0]' => 'version'
	];

	private int $start;
	private int $edge;
	private int $calls = 0;
	private array $breaks = [];
	public bool $partial = false;

	public function __construct(private int $now, private int $days) {
		$this->start = $now - 86400 * $days;
		$this->edge = intdiv($now, 3600) * 3600;
	}

	public static function cadence(string $delay): ?int {
		if (!preg_match('/^(\d+)(s|m|h)?$/D', $delay, $m)) return null;
		$s = (int)$m[1] * (['s'=>1, 'm'=>60, 'h'=>3600][$m[2] ?? 's']);
		return $s >= 1 && $s <= 3600 ? $s : null;
	}

	private function interrupt($id, int $t): void {
		$hour = intdiv($t, 3600) * 3600;
		// The failover may occur between offset pollers, including across an hour boundary.
		foreach ([-3600, 0, 3600] as $shift) $this->breaks[$id][$hour+$shift] = true;
	}

	private function history(array $items, int $type, int $from, int $to): array {
		if (!$items || $to < $from) return [];
		if (++$this->calls > 110) {
			$this->partial = true;
			return [];
		}
		$rows = API::History()->get(['output'=>['itemid','clock','value'], 'history'=>$type,
			'itemids'=>array_keys($items), 'time_from'=>$from, 'time_till'=>$to, 'limit'=>9001]);
		if (!is_array($rows) || count($rows)>9000) {
			$this->partial = true;
			return [];
		}
		$series = [];
		foreach ($rows as $row) $series[$row['itemid']][(int)$row['clock']] = $row['value'];
		foreach ($series as &$points) ksort($points);
		return $series;
	}

	private function add(array &$host, string $key, int $t, float $amount, int $seconds, array &$pairs, bool $includeWeek=true, bool $trend=false): void {
		if ($seconds <= 0 || $amount < 0 || !is_finite($amount)) return;
		if ($includeWeek && $key === 'detected' && $t >= $this->edge-14*86400 && $t < $this->edge) {
			$week = $t < $this->edge-7*86400 ? 'prior' : 'week';
			$host[$week] = ($host[$week] ?? 0) + $amount;
			$host[$week.'Seconds'] = ($host[$week.'Seconds'] ?? 0) + $seconds;
		}
		if ($t < $this->start || $t >= $this->now) return;
		$host['totals'][$key] = ($host['totals'][$key] ?? 0) + $amount;
		$host['coverage'][$key] = ($host['coverage'][$key] ?? 0) + $seconds;
		if ($key === 'detected' || $key === 'blocked') {
			$width = $this->days === 1 ? 3600 : 86400;
			$bin = intdiv($t-$this->start, $width);
			// Distribute a complete UTC hour across rolling chart boundaries.
			$fraction = $trend ? min(1, ($this->start+($bin+1)*$width-$t)/3600) : 1;
			$host['bins'][$bin][$key] = ($host['bins'][$bin][$key] ?? 0) + $amount*$fraction;
			if ($fraction<1) {
				$host['bins'][$bin+1][$key] = ($host['bins'][$bin+1][$key] ?? 0) + $amount*(1-$fraction);
			}
			$hour = intdiv($t,3600);
			$pairs[$hour][$key] = [($pairs[$hour][$key][0] ?? 0)+$seconds, ($pairs[$hour][$key][1] ?? 0)+$amount];
		}
	}

	/** A missing rate after reset/wrap is a gap, never infer +2^32. */
	public function read(array &$hosts, array $items): void {
		$first = min($this->edge-14*86400, (int)ceil($this->start/3600)*3600);
		$byHost = [];
		foreach ($items as $i) {
			$k = self::KEYS[$i['key_']] ?? null;
			$id = $i['hostid'];
			if (!$k || !isset($hosts[$id])) continue;
			if ($k === 'version') {
				if ($i['lastclock']) {
					$hosts[$id]['version'] = $i['lastvalue'];
					$hosts[$id]['versionTime'] = (int)$i['lastclock'];
				}
				continue;
			}
			if ($k === 'identity' || $k === 'uptime') {
				$byHost[$id][$k][$i['itemid']] = $id;
				continue;
			}
			$s = self::cadence($i['delay']);
			if ($s === null || (int)$i['value_type'] !== 0) {
				$this->partial = true;
				continue;
			}
			$byHost[$id]['rates'][$i['itemid']] = [$id,$k,$s];
			$hosts[$id]['intervals'][$k] = $s;
		}
		foreach (array_chunk($byHost, 8, true) as $batch) {
			if ($this->calls>=110) {
				$this->partial = true;
				break;
			}
			$rates = $identity = $uptime = $pairs = [];
			foreach ($batch as $part) {
				$rates += $part['rates'] ?? [];
				$identity += $part['identity'] ?? [];
				$uptime += $part['uptime'] ?? [];
			}
			if (!$rates) continue;
			// Sparse identity heartbeat on the standard template.
			foreach (array_chunk($identity, 4, true) as $subset) {
				foreach ($this->history($subset, 1, $first-86400, $this->now) as $item=>$series) {
					$prev = null;
					foreach ($series as $t=>$v) {
						if ($prev !== null && $v !== $prev) $this->interrupt($identity[$item], $t);
						$prev = $v;
					}
				}
			}
			$recent = $this->edge-3600;
			foreach ($this->history($uptime, 3, $recent-3600, $this->now) as $item=>$series) {
				$prev = null;
				foreach ($series as $t=>$v) {
					if ($prev !== null && $v < $prev) $this->interrupt($uptime[$item], $t);
					$prev = $v;
				}
			}
			// Full hours only. Reserve the last completed hour for delayed trend writes.
			$last = [];
			for ($from=$first; $from<$recent; $from=$end) {
				$end = min($recent, $from + 120*3600);
				if (++$this->calls>110) {
					$this->partial = true;
					break;
				}
				$rows = API::Trend()->get(['output'=>['itemid','clock','value_avg','value_min','value_max','num'],
					'itemids'=>array_merge(array_keys($rates),array_keys($uptime)),
					'time_from'=>$from,'time_till'=>$end-1]);
				if (!is_array($rows)) {
					$this->partial = true;
					continue;
				}
				$up = [];
				foreach ($rows as $r) {
					if (isset($uptime[$r['itemid']])) $up[$uptime[$r['itemid']]][$r['clock']] = $r;
				}
				foreach ($up as $id=>$points) {
					ksort($points);
					foreach ($points as $t=>$p) {
						if ($p['value_min'] < ($last[$id] ?? 0) || $p['value_max']-$p['value_min']>3700) {
							$this->interrupt($id, (int)$t);
						}
						$last[$id] = $p['value_max'];
					}
				}
				foreach ($rows as $r) {
					if (!isset($rates[$r['itemid']])) continue;
					[$id,$key,$s] = $rates[$r['itemid']];
					$t = (int)$r['clock'];
					if ($t<$from || $t>=$end || $t<$this->start && $key!=='detected' || isset($this->breaks[$id][$t])) continue;
					$seconds = min(3600,(int)$r['num']*$s);
					$pairs[$id] ??= [];
					$this->add($hosts[$id],$key,$t,(float)$r['value_avg']*$seconds,$seconds,$pairs[$id],true,true);
				}
				unset($rows);
			}
			$windows = [[$recent,$this->now]];
			if ($this->start % 3600) $windows[] = [$this->start, (int)ceil($this->start/3600)*3600];
			foreach ($windows as [$a,$b]) {
				$buffer = (int)ceil(max(array_column($rates,2))*1.5);
				foreach ($this->history($rates,0,$a-$buffer,$b-1) as $item=>$series) {
					[$id,$key,$s] = $rates[$item];
					$prev = null;
					foreach ($series as $t=>$v) {
						$dt = $prev === null ? 0 : $t-$prev;
						$prev = $t;
						if ($t<$a || !$dt || $dt>1.5*$s || isset($this->breaks[$id][intdiv($t,3600)*3600])) continue;
						$pairs[$id] ??= [];
						$this->add($hosts[$id],$key,$t,(float)$v*$dt,$dt,$pairs[$id],$a===$recent);
					}
				}
			}
			foreach ($batch as $id=>$_) {
				$h = &$hosts[$id];
				$h['interrupted'] = isset($this->breaks[$id]);
				$h['paired'] = ($h['coverage']['detected'] ?? 0) >= $this->days*86400*0.95
					&& ($h['intervals']['detected'] ?? 0) === ($h['intervals']['blocked'] ?? -1);
				foreach ($pairs[$id] ?? [] as $p) {
					if (!isset($p['detected'],$p['blocked']) || $p['blocked'][0] !== $p['detected'][0]
							|| $p['blocked'][1] > $p['detected'][1]+0.00001) $h['paired'] = false;
				}
				unset($h);
			}
		}
	}
}
