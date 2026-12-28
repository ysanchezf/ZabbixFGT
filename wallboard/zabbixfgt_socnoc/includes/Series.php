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
	private const LOG_PAGES = 50;
	private const DAY = 86400;
	private int $start, $ipsStart;
	private array $counters = [];
	private bool $ipsPartial = false;

	public function __construct(private int $now,int $reset=0) {
		$this->start = $now-3600;
		$this->ipsStart = max($now-self::DAY,min($reset,$now));
	}

	public function remember(array $item): void {
		$key = $item['key_'];
		if (isset(Events::KEYS[$key]) && (int)$item['value_type']===4 && Events::KEYS[$key]!=='Trap') {
			$this->logs[$item['itemid']] = [(string)$item['hostid'],Events::KEYS[$key]];
		}
		if (isset(self::IPS[$key]) && (int)$item['value_type']===0) {
			if (!preg_match('/^(\d+)(s|m|h)?$/D',$item['delay'],$m)) return;
			$cadence = (int)$m[1]*(['s'=>1,'m'=>60,'h'=>3600][$m[2] ?? 's']);
			if ($cadence>0 && $cadence<=3600) $this->counters[$item['itemid']] = [self::IPS[$key],$cadence];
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

	private function numeric(array $items,int $type,int $from,int $to): void {
		$buffer = min(5400,(int)ceil(1.5*max(array_column($items,1))));
		if (++$this->calls>48) {
			if ($buffer) $this->ipsPartial = true;
			else $this->partial = true;
			return;
		}
		$rows = $this->history($items,$type,$from-$buffer,$to,7001);
		if (count($rows)>7000) {
			unset($rows);
			if (count($items)===1) {
				if ($buffer) $this->ipsPartial = true;
				else $this->partial = true;
			}
			else foreach (array_chunk($items,(int)ceil(count($items)/2),true) as $part) $this->numeric($part,$type,$from,$to);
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
					if ($prev!==null && $time>=$from && $time<=$to && $time-$prev<=1.5*$cadence
							&& ($this->ipsStart===$this->now-self::DAY || $prev>=$this->ipsStart)) {
						$dt = $time-max($prev,$this->ipsStart);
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

	// Hourly averages cover the interior. Keep raw data for the two edges
	// and the last full hour, which may not yet have been flushed to trends.
	private function dailyRates(): void {
		$first = (int)ceil($this->ipsStart/3600)*3600;
		$recent = intdiv($this->now,3600)*3600-3600;
		foreach ($first<$recent ? array_chunk($this->counters,120,true) : [] as $batch) {
			try {
				$rows = API::Trend()->get(['itemids'=>array_keys($batch),'time_from'=>$first,
					'time_till'=>$recent-1,'output'=>['itemid','clock','value_avg','num']]);
				if (!is_array($rows)) throw new \RuntimeException('Trends unavailable');
				foreach ($rows as $row) {
					[$key,$delay] = $batch[$row['itemid']];
					if ($row['num']<=0 || $row['value_avg']<0) continue;
					$duration = min(3600,$delay*(int)$row['num']);
					$this->seconds[$key] = ($this->seconds[$key] ?? 0)+$duration;
					$this->rates[$key] = ($this->rates[$key] ?? 0)+$duration*$row['value_avg'];
				}
				unset($rows);
			}
			catch (\Exception $e) {
				$this->ipsPartial = true;
			}
		}
		$this->calls = 0;
		$windows = $first<$recent ? [[$this->ipsStart,$first-1],[$recent,$this->now]] : [[$this->ipsStart,$this->now]];
		foreach ($windows as [$from,$to]) {
			if ($from>$to) continue;
			foreach (array_chunk($this->counters,50,true) as $batch) {
				try {
					$this->numeric($batch,0,$from,$to);
				}
				catch (\Exception $e) {
					$this->ipsPartial = true;
				}
			}
		}
	}

	private function actions(): array {
		if (!$this->logs) return [];
		$parser = new Events();
		$until = $this->now;
		for ($page=0;$page<self::LOG_PAGES && $until>=$this->ipsStart;$page++) {
			$rows = $this->history($this->logs,4,$this->ipsStart,$until,201,true);
			$more = count($rows)>200;
			$cut = $more ? (int)array_pop($rows)['clock'] : $this->ipsStart-1;
			if ($more && $cut===(int)$rows[0]['clock']) {
				$cut--;
				$this->limited = true;
			}
			foreach ($rows as $r) {
				if ((int)$r['clock']<=$cut || !isset($this->logs[$r['itemid']])) continue;
				[$host,$source] = $this->logs[$r['itemid']];
				$parser->accept($host,$source,$r['value'],(int)$r['clock'],$this->ipsStart,$this->now);
			}
			if (!$more || $this->limited) break;
			$until = $cut;
			if ($page===self::LOG_PAGES-1) $this->limited = true;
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
					$this->numeric($batch,$type,$this->start,$this->now);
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
		if (!$actions) $this->dailyRates();
		$blocks = $this->rates['Bloqueos'] ?? null;
		unset($this->rates['Bloqueos']);
		$reset = $this->ipsStart>$this->now-self::DAY;
		if ($reset && !$actions && $this->now-$this->ipsStart<=180 && !$this->ipsPartial) {
			foreach ($this->counters as [$label]) {
				if ($label==='Bloqueos') $blocks ??= 0;
				else $this->rates[$label] ??= 0;
			}
		}
		$coverage = min(1,($this->seconds['Bloqueos'] ?? 0)/max(1,$hosts*self::DAY));
		$logHosts = count(array_unique(array_column($this->logs,0)));
		$severityPartial = $this->ipsPartial || $coverage<0.95;
		foreach (array_slice(self::IPS,1) as $key) {
			if (($this->seconds[$key] ?? 0)<$hosts*self::DAY*0.95) $severityPartial = true;
		}
		return ['lines'=>$lines,'trafficPartial'=>$this->partial,
			'ips'=>['resetAt'=>$reset?$this->ipsStart:null,'waiting'=>$reset && !$actions && !$this->seconds,'actions'=>(bool)$actions,'parts'=>$actions ?: array_map('round',$this->rates),
				'blocked'=>$actions ? ($actions['Bloqueos'] ?? 0) : ($blocks===null ? null : round($blocks)),
				'coverage'=>$coverage,'sources'=>$logHosts,'limited'=>$this->limited,
				'partial'=>$actions ? ($this->limited || $logHosts<$hosts) : $severityPartial]];
	}
}
