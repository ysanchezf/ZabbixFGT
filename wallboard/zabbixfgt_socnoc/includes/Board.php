<?php declare(strict_types=1);

namespace Modules\ZabbixFgtSocNoc\Includes;

use API;

final class Board {
	private const MAX_HOSTS = 250;

	public function __construct(private int $now) {}

	public function read(array $fields): array {
		$hosts = [];
		foreach (['hostids','groupids'] as $scope) {
			if (empty($fields[$scope])) continue;
			$rows = API::Host()->get([$scope=>$fields[$scope],'monitored_hosts'=>true,
				'output'=>['hostid','name','maintenance_status'],'limit'=>self::MAX_HOSTS+1]);
			if (!is_array($rows)) throw new \RuntimeException('Host selection unavailable');
			foreach ($rows as $host) {
				$id = (string)$host['hostid'];
				$hosts[$id] = ['id'=>$id,'name'=>$host['name'],'maintenance'=>(bool)$host['maintenance_status']];
			}
		}
		if (!$hosts) return ['error'=>'Seleccione equipos o grupos con FortiGate monitorizados y accesibles.'];
		if (count($hosts)>self::MAX_HOSTS) return ['error'=>'Seleccione hasta 250 equipos. Divida los grupos por sede.'];
		// Keep positions stable across severity changes.
		uasort($hosts,fn($a,$b)=>strnatcasecmp($a['name'],$b['name']) ?: $a['id']<=>$b['id']);
		$ids = array_keys($hosts);
		$config = SiteConfig::read($ids);
		$series = new Series($this->now);
		$ttl = 60*max(2,min(60,(int)($fields['stale'] ?? 15)));
		$ports = 0;
		$partial = false;
		foreach (array_chunk($ids,6) as $batch) {
			try {
				$items = $this->items($batch,$series);
			}
			catch (\Exception $err) {
				$items = [];
				$partial = true;
			}
			foreach ($batch as $id) {
				$h = Device::summarize($items[$id] ?? [],$config[$id] ?? [],$this->now,$ttl);
				$series->links($h['wan']['traffic']);
				$ports += $h['wan']['total'];
				unset($h['wan']['traffic']);
				$hosts[$id] += $h;
			}
			unset($items);
		}
		try {
			$issues = $this->problems($hosts);
		}
		catch (\Exception $err) {
			$issues = null;
			foreach ($hosts as &$host) {
				if ($host['level']==='ok') $host['level']='unknown';
			}
			unset($host);
		}
		foreach ($hosts as &$host) unset($host['vpn']['index']);
		unset($host);
		return ['hosts'=>array_values($hosts),'issues'=>$issues,'partial'=>$partial]+$series->result(count($hosts),$ports);
	}

	private function items(array $hosts, Series $series): array {
		$metadata = API::Item()->get(['hostids'=>$hosts,'filter'=>['status'=>0],
			'output'=>['itemid','key_','hostid','value_type','delay']]);
		if (!is_array($metadata)) throw new \RuntimeException('Item discovery failed');
		$ids = $result = [];
		foreach ($metadata as $i) {
			if (!in_array($i['hostid'],$hosts)) continue;
			$series->remember($i);
			if (Device::needed($i['key_'])) $ids[] = $i['itemid'];
		}
		unset($metadata);
		foreach (array_chunk($ids,1000) as $batch) {
			$rows = API::Item()->get(['hostids'=>$hosts,'itemids'=>$batch,'filter'=>['status'=>0],
				'output'=>['itemid','hostid','name','key_','lastvalue','lastclock','state','value_type']]);
			if (!is_array($rows) || count($rows)!==count($batch)) throw new \RuntimeException('Incomplete snapshot');
			foreach ($rows as $row) $result[$row['hostid']][] = $row;
		}
		return $result;
	}

	/** Identify HA by trigger dependencies, never by a substring in a host or event name. */
	public static function onlyHa(array $items): bool {
		if (!$items) return false;
		foreach ($items as $i) {
			if (!preg_match('/^(?:(?:zfg\.)?ha\.|zfg\.lld\.count\[ha\]|vdom\.ha\.)/', $i['key_'] ?? '')) return false;
		}
		return true;
	}

	// Match only the known selector prototypes, never mixed triggers.
	private static function selector(array $trigger, array $event, array $hosts): ?array {
		if (count($trigger['hosts'])!==1 || count($trigger['items'] ?? [])!==1) return null;
		$id = array_values($trigger['hosts'])[0]['hostid'];
		$key = array_values($trigger['items'])[0]['key_'] ?? '';
		if (!isset($hosts[$id]) || !preg_match('/^vpn\.tunnel\.status\[fgVpnTunEntStatus\.([\d.]+)\]$/D',$key,$m)
				|| !preg_match('/^VPN IPsec \[.+\] selector \[([\d.]+)\] (data missing|is down)$/D',$event['name'],$n)
				|| $m[1]!==$n[1]) return null;
		$vpn = $hosts[$id]['vpn'];
		[$state,$phase] = $vpn['index'][$m[1]] ?? [null,null];
		if ($n[2]==='data missing' || $state!==1.0) {
			return [$id,'collection','IPsec · revisar datos de selectores',1];
		}
		if ($phase===null) return [$id,'unmapped','Fase 2 inactiva · sin asociación',2];
		if (in_array($phase,$vpn['down'],true)) return [$id,'down/'.$phase,'VPN confirmada abajo · '.$phase,4];
		return [$id,'check/'.$phase,'Fase 2 inactiva · '.$phase,2];
	}

	private function problems(array &$hosts): array {
		$rows = API::Problem()->get(['hostids'=>array_keys($hosts),'source'=>EVENT_SOURCE_TRIGGERS,
			'object'=>EVENT_OBJECT_TRIGGER,'recent'=>false,'suppressed'=>false,
			'output'=>['eventid','objectid','severity','clock','acknowledged','name']]);
		if (!is_array($rows)) throw new \RuntimeException('Problems unavailable');
		if (!$rows) return [];
		$triggers = API::Trigger()->get(['triggerids'=>array_values(array_unique(array_column($rows,'objectid'))),
			'output'=>['triggerid'],'selectHosts'=>['hostid'],'selectItems'=>['key_'],'preservekeys'=>true]);
		$result = $groups = [];
		foreach ($rows as $event) {
			$t = $triggers[$event['objectid']] ?? null;
			if (!$t || empty($t['hosts'])) throw new \RuntimeException('Missing trigger mapping');
			$haOnly = self::onlyHa($t['items'] ?? []);
			$severity = (int)$event['severity'];
			$group = self::selector($t,$event,$hosts);
			if ($group) $severity = min($severity,$group[3]);
			$ids = [];
			foreach ($t['hosts'] as $ref) {
				$id = $ref['hostid'];
				if (!isset($hosts[$id])) continue;
				// Only a confirmed cluster participates in HA-only alarms. No event is modified.
				if ($haOnly && !$hosts[$id]['cluster']) {
					$hosts[$id]['haExcluded'] = ($hosts[$id]['haExcluded'] ?? 0)+1;
					continue;
				}
				$ids[] = (string)$id;
				if ($severity>=4) $hosts[$id]['level']='crit';
				elseif ($severity>=2 && $hosts[$id]['level']!=='crit') $hosts[$id]['level']='warn';
			}
			if (!$ids) continue;
			$entry = ['id'=>(string)$event['eventid'],'trigger'=>(string)$event['objectid'],'hosts'=>$ids,'severity'=>$severity,
				'name'=>$event['name'],'ack'=>(bool)$event['acknowledged'],'time'=>(int)$event['clock']];
			if (!$group) {
				$result[] = $entry;
				continue;
			}
			$key = $group[0].'/'.$group[1];
			if (!isset($groups[$key])) {
				$groups[$key] = $entry + ['children'=>[]];
				$groups[$key]['name'] = $group[2];
			}
			$entry['severity'] = (int)$event['severity'];
			$groups[$key]['children'][] = $entry;
			$groups[$key]['ack'] = $groups[$key]['ack'] && $entry['ack'];
			$groups[$key]['time'] = min($groups[$key]['time'],$entry['time']);
			$groups[$key]['severity'] = max($groups[$key]['severity'],$severity);
		}
		foreach ($groups as $entry) {
			$entry['name'] .= ' ('.count($entry['children']).')';
			$result[] = $entry;
		}
		usort($result,fn($a,$b)=>$b['severity']<=>$a['severity'] ?: $a['ack']<=>$b['ack'] ?: $b['time']<=>$a['time']);
		return $result;
	}
}
