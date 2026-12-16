<?php declare(strict_types=1);

namespace Modules\ZabbixFgtSocNoc\Includes;

use API;

final class Series {
	public const IPS = [
		'ips.blocked[fgIpsIntrusionsBlocked.0]'=>'Bloqueos',
		'ips.detected.crit[fgIpsCritSevDetections.0]'=>'Críticas',
		'ips.detected.high[fgIpsHighSevDetections.0]'=>'Altas',
		'ips.detected.med[fgIpsMedSevDetections.0]'=>'Medias',
		'ips.detected.low[fgIpsLowSevDetections.0]'=>'Bajas',
		'ips.detected.info[fgIpsInfoSevDetections.0]'=>'Información'
	];
	private array $items = [], $logs = [], $bins = [], $rates = [], $seconds = [];
	private bool $partial = false, $limited = false;
	private int $calls = 0;
	private int $start;

	public function __construct(private int $now) {
		$this->start = $now-3600;
	}

	public function remember(array $item): void {
		$key = $item['key_'];
		if (isset(Events::KEYS[$key]) && (int)$item['value_type']===4 && Events::KEYS[$key]!=='Trap') {
			$this->logs[$item['itemid']] = [(string)$item['hostid'],Events::KEYS[$key]];
		}
		if (isset(self::IPS[$key]) && (int)$item['value_type']===0) {
			if (!preg_match('/^(\d+)(s|m|h)?$/D',$item['delay'],$m)) return;
			$cadence = (int)$m[1]*(['s'=>1,'m'=>60,'h'=>3600][$m[2] ?? 's']);
			if ($cadence>0 && $cadence<=3600) $this->items[0][$item['itemid']] = [self::IPS[$key],$cadence];
		}
	}

	public function links(array $traffic): void {
		foreach ($traffic as $id=>[$type,$direction]) {
			if ($type===0 || $type===3) $this->items[$type][$id] = [$direction,0];
		}
	}

	private function history(array $items, int $type, int $start, int $end, int $limit, bool $latest=false): array {
		$options = ['history'=>$type,'itemids'=>array_keys($items),'time_from'=>$start,'time_till'=>$end,
			'output'=>['itemid','clock','value'],'limit'=>$limit];
		if ($latest) $options += ['sortfield'=>'clock','sortorder'=>'DESC'];
		$rows = API::History()->get($options);
		if (!is_array($rows)) throw new \RuntimeException('History unavailable');
		return $rows;
	}

	private function numeric(array $items,int $type): void {
		if (++$this->calls>48) {
			$this->partial = true;
			return;
		}
		$buffer = min(5400,(int)ceil(1.5*max(array_column($items,1))));
		$rows = $this->history($items,$type,$this->start-$buffer,$this->now,7001);
		if (count($rows)>7000) {
			unset($rows);
			if (count($items)===1) $this->partial = true;
			else foreach (array_chunk($items,(int)ceil(count($items)/2),true) as $part) $this->numeric($part,$type);
			return;
		}
		$series = [];
		foreach ($rows as $r) {
			if (isset($items[$r['itemid']]) && is_numeric($r['value']) && $r['value']>=0) {
				$series[$r['itemid']][(int)$r['clock']] = (float)$r['value'];
			}
		}
		unset($rows);
		foreach ($series as $id=>$samples) {
			[$key,$cadence] = $items[$id];
			ksort($samples);
			$prev = null;
			$points = [];
			foreach ($samples as $time=>$v) {
				if ($cadence) {
					// CHANGE_PER_SECOND applies to the previous interval. Never extrapolate across a gap.
					if ($time>$this->start && $prev!==null && $time-$prev<=1.5*$cadence) {
						$dt = $time-max($prev,$this->start);
						$this->rates[$key] = ($this->rates[$key] ?? 0)+$dt*$v;
						$this->seconds[$key] = ($this->seconds[$key] ?? 0)+$dt;
					}
					$prev = $time;
				}
				elseif ($time>=$this->start) {
					$bin = min(59,intdiv($time-$this->start,60));
					$points[$bin][] = $v;
				}
			}
			// One average per interface and minute, then sum across the WAN interfaces.
			foreach ($points as $n=>$values) {
				$this->bins[$key][$n][] = array_sum($values)/count($values);
			}
		}
	}

	private function actions(): array {
		if (!$this->logs) return [];
		$parser = new Events();
		$until = $this->now;
		for ($page=0;$page<10 && $until>=$this->start;$page++) {
			$rows = $this->history($this->logs,4,$this->start,$until,201,true);
			$more = count($rows)>200;
			$cut = $more ? (int)array_pop($rows)['clock'] : $this->start-1;
			if ($more && $cut===(int)$rows[0]['clock']) {
				$cut--;
				$this->limited = true;
			}
			foreach ($rows as $r) {
				if ((int)$r['clock']<=$cut || !isset($this->logs[$r['itemid']])) continue;
				[$host,$source] = $this->logs[$r['itemid']];
				$parser->accept($host,$source,$r['value'],(int)$r['clock'],$this->start,$this->now);
			}
			if (!$more || $this->limited) break;
			$until = $cut;
			if ($page===9) $this->limited = true;
		}
		if ($parser->invalid) $this->limited = true;
		$events = $parser->rows();
		if (!$events) return [];
		$counts = array_count_values(array_column($events,'outcome'));
		$values = [];
		foreach (['blocked'=>'Bloqueos','detected'=>'Solo detección','reset'=>'Reset','allowed'=>'Permitidos',
				'unknown'=>'Sin confirmar','conflict'=>'Conflictos'] as $key=>$label) {
			if (isset($counts[$key])) $values[$label] = $counts[$key];
		}
		return $values;
	}

	public function result(int $hosts, int $ports): array {
		foreach ($this->items as $type=>$items) {
			foreach (array_chunk($items,75,true) as $batch) {
				try {
					$this->numeric($batch,$type);
				}
				catch (\Exception $e) {
					$this->partial = true;
				}
			}
		}
		$lines = [];
		foreach (['in','out'] as $dir) {
			$lines[$dir] = array_fill(0,60,null);
			for ($n=0;$n<60;$n++) {
				$v = $this->bins[$dir][$n] ?? [];
				if ($v) $lines[$dir][$n] = array_sum($v);
				if (count($v)<$ports) $this->partial = true;
			}
		}
		try {
			$actions = $this->actions();
		}
		catch (\Exception $e) {
			$this->limited = true;
			$actions = [];
		}
		$blocks = $this->rates['Bloqueos'] ?? null;
		unset($this->rates['Bloqueos']);
		$coverage = min(1,($this->seconds['Bloqueos'] ?? 0)/max(1,$hosts*3600));
		$logHosts = count(array_unique(array_column($this->logs,0)));
		$severityPartial = false;
		foreach (array_slice(self::IPS,1) as $key) {
			if (($this->seconds[$key] ?? 0)<$hosts*3420) $severityPartial = true;
		}
		return ['lines'=>$lines,'trafficPartial'=>$this->partial,
			'ips'=>['actions'=>(bool)$actions,'parts'=>$actions ?: array_map('round',$this->rates),
				'blocked'=>$actions ? ($actions['Bloqueos'] ?? 0) : ($blocks===null ? null : round($blocks)),
				'coverage'=>$coverage,'sources'=>$logHosts,'limited'=>$this->limited,
				'partial'=>$actions ? ($this->limited || $logHosts<$hosts) : $severityPartial]];
	}
}
