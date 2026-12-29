<?php declare(strict_types=1);

namespace Modules\ZabbixFgtSocNoc\Includes;

/** A host is reduced before the next API batch. No raw item values are sent to the browser. */
final class Device {
	public const CORE = [
		'system.cpu.util[fgSysCpuUsage.0]'=>'cpu',
		'vm.memory.util[memoryUsedPercentage.0]'=>'ram',
		'system.uptime[fgSysUpTime.0]'=>'uptime',
		'net.ipv4.sessions[fgSysSesCount.0]'=>'sessions',
		'zabbix[host,snmp,available]'=>'snmp',
		'ha.mode[fgHaSystemMode.0]'=>'mode'
	];

	public static function needed(string $key): bool {
		return isset(self::CORE[$key]) || preg_match(
			'/^(?:zfg\.wan\.(?:ip|note)|net\.if\.(?:status|adminstatus|in|out)|sdwan_health\.(?:state|loss)|ha\.sync\.status|vpn\.tunnel\.status|zfg\.vpn\.phase|zfg\.ike\.status)\[/', $key);
	}

	private static function names(string $csv): array {
		return array_fill_keys(array_filter(array_map('trim',explode(',',strtolower($csv))),'strlen'),true);
	}

	public static function summarize(array $items, array $config, int $now, int $ttl): array {
		$metadata = $probeKeys = $ports = $losses = $probes = $states = $phases = $ike = $sync = $core = [];
		$clock = 0;
		foreach ($items as $i) {
			$k = $i['key_'];
			$time = (int)$i['lastclock'];
			$valid = !$i['state'] && $time>0 && $time<=$now+60 && trim((string)$i['lastvalue'])!=='';
			// HA mode can be polled hourly with a one-day heartbeat on the official template.
			$age = $now-$time;
			$limit = $k==='ha.mode[fgHaSystemMode.0]' ? 26*3600 : $ttl;
			$n = $valid && $age<=$limit && is_numeric($i['lastvalue']) ? (float)$i['lastvalue'] : null;
			if (preg_match('/^zfg\.wan\.(ip|note)\[(?:if|sd)\.[\d.]+,"[^"]+"\]$/D',$k,$field)) {
				if ($valid && preg_match('/^WAN · (.+?) · (?:última IPv4 observada|comentario) \(/u',$i['name'],$port)) {
					$name = strtolower(trim($port[1]));
					$v = trim((string)$i['lastvalue']);
					if ($field[1]==='ip' && !preg_match('/^[\d., ]+ \([\d\/: ]+ RD\)$/D',$v)) continue;
					if ($time>($metadata[$name][$field[1]][0] ?? 0)) {
						$metadata[$name][$field[1]] = [$time,$v==='-'?'':$v];
					}
				}
				continue;
			}
			if (isset(self::CORE[$k])) {
				$field = self::CORE[$k];
				$core[$field] = $n;
				if (!in_array($field,['mode','snmp'],true) && $valid && is_numeric($i['lastvalue'])) {
					$clock = max($clock,$time);
				}
			}
			elseif (preg_match('/^net\.if\.(status|adminstatus|in|out)\[[^.\]]+\.([\d.]+)\]$/D',$k,$m)) {
				$id = $m[2];
				if (preg_match('/^Interface\s+\[?([^(:\]]+?)(?:\((.*?)\))?\]?:/iu',$i['name'],$parts)) {
					$ports[$id]['name'] = trim($parts[1]);
					$ports[$id]['alias'] = trim($parts[2] ?? '');
				}
				if ($m[1]==='in' || $m[1]==='out') {
					$ports[$id]['traffic'][$m[1]] = [$i['itemid'],(int)$i['value_type']];
				}
				else {
					$ports[$id][$m[1]] = $n;
					$ports[$id]['keys'][] = $k;
				}
			}
			elseif (preg_match('/^sdwan_health\.(state|loss)\[/',$k,$m)
					&& preg_match('/^SD-WAN\s+\[([^\]]+)\]\s*:\s*\[([^\]]+)\]/i',$i['name'],$parts)) {
				$link = strtolower(trim($parts[2]));
				if ($link==='') continue;
				$probeKeys[$link][] = $k;
				if ($m[1]==='state') $probes[$link][] = $n;
				elseif ($n!==null && $n>=0 && $n<=100 && $age<180) {
					$probes[$link] ??= [];
					if ($n>30 && $n>($losses[$link][0] ?? 0)) $losses[$link] = [$n,$parts[1]];
				}
			}
			elseif (str_starts_with($k,'ha.sync.status[') && $n!==null) $sync[] = $n;
			elseif (preg_match('/^vpn\.tunnel\.status\[fgVpnTunEntStatus\.([\d.]+)\]$/D',$k,$m)) {
				$name = preg_match('/^VPN\s+(.+):\s+/u',$i['name'],$parts) ? trim($parts[1]) : '';
				$states[$m[1]] = [$n,$name];
			}
			elseif (preg_match('/^zfg\.vpn\.phase\[([\d.]+)\]$/D',$k,$m) && $valid && $age<=7500) {
				$phases[$m[1]] = trim($i['lastvalue']);
			}
			elseif (preg_match('/^zfg\.ike\.status\[([^\]]+)\]$/D',$k,$m)) {
				$ike[trim($m[1],'" ')][] = $n;
			}
		}
		$cluster = in_array($core['mode'] ?? null,[2.0,3.0],true);
		$haFault = $cluster && in_array(0.0,$sync,true);
		$ha = match ($core['mode'] ?? null) {
			1.0=>'Individual · HA no aplica', 2.0=>'Activo-activo', 3.0=>'Activo-pasivo', default=>'Sin información'
		};
		if ($cluster) $ha .= $haFault ? ' · Sin sincronizar' : (in_array(1.0,$sync,true) ? ' · Sincronización observada' : ' · Sin lectura de sincronización');
		$wan = self::wan($ports,$probes,$losses,$probeKeys,$config,$metadata);
		$vpn = self::vpn($states,$phases,$ike,$config);
		$snmp = $core['snmp'] ?? null;
		$fresh = $clock>0 && $now-$clock<=$ttl && $snmp!==0.0;
		$notes = $wan['outages'];
		if ($haFault) $notes[] = 'HA sin sincronizar';
		if ($vpn['down']) $notes[] = 'VPN confirmadas abajo · '.implode(', ',$vpn['down']);
		if ($snmp===0.0) $notes[] = 'SNMP no disponible';
		elseif (!$fresh) $notes[] = 'Sin telemetría reciente de CPU, RAM, sesiones o uptime';
		$allDown = $wan['down'] && count($wan['down'])===$wan['total'];
		$level = ($snmp===0.0 || $allDown) ? 'crit' : (!$fresh ? 'unknown' : ($notes ? 'warn' : 'ok'));
		return ['fresh'=>$fresh,'clock'=>$clock,'level'=>$level,'cpu'=>$core['cpu'] ?? null,'ram'=>$core['ram'] ?? null,
			'ha'=>$ha,'cluster'=>$cluster,'wan'=>$wan,'vpn'=>$vpn,'notes'=>$notes];
	}

	private static function wan(array $ports, array $probes, array $losses, array $probeKeys, array $config, array $metadata): array {
		$manual = self::names($config['wan'] ?? '') + ($config['links'] ?? []);
		$exclude = self::names($config['exclude'] ?? '');
		$keys = $byName = $aliases = $worst = $members = [];
		foreach ($ports as $port) {
			if (empty($port['name'])) continue;
			$name = strtolower($port['name']);
			$alias = strtolower($port['alias']);
			$byName[$name] = ($byName[$name] ?? []) + $port;
			if ($alias!=='') $aliases[$alias][$name] = true;
		}
		foreach ($probeKeys as $label=>$rawKeys) {
			$name = !isset($byName[$label]) && count($aliases[$label] ?? [])===1 ? array_key_first($aliases[$label]) : $label;
			if (isset($metadata[$label])) $metadata[$name] ??= $metadata[$label];
			$keys[$name] = array_merge($keys[$name] ?? [],$rawKeys);
			if (!isset($probes[$label])) continue;
			$samples = $probes[$label];
			if (isset($losses[$label]) && $losses[$label][0]>($worst[$name][0] ?? 0)) {
				$worst[$name] = $losses[$label];
			}
			$members[$name] = array_merge($members[$name] ?? [],$samples);
		}
		$wan = ['total'=>0,'up'=>0,'down'=>[],'pending'=>0,'traffic'=>[],'outages'=>[],'index'=>[],'online'=>[],'links'=>[]];
		foreach ($byName+$members as $name=>$_) {
			$p = $byName[$name] ?? [];
			$identity = $name.' '.($p['alias'] ?? '');
			if (isset($exclude[$name]) || ($p['adminstatus'] ?? null)===2.0
					|| preg_match('/^(ssl\.|quarantine\.|onboarding\.|fortilink)/i',$name)) continue;
			if (!isset($members[$name]) && !isset($manual[$name]) && !preg_match('/wan|internet|isp|outside|uplink|broadband/i',$identity)) continue;
			$wan['total']++;
			foreach (array_merge($p['keys'] ?? [],$keys[$name] ?? []) as $key) {
				$wan['index'][$key] = (string)$name;
			}
			$state = $p['status'] ?? null;
			// Probe-only links are counted once. A failed probe alone cannot override an UP port.
			if (!array_key_exists('status',$p) && isset($members[$name])) {
				$checks = $members[$name];
				if (in_array(0.0,$checks,true)) $state = 1.0;
				elseif ($checks && !array_filter($checks,fn($v)=>$v!==1.0)) $state = 2.0;
			}
			if (isset($worst[$name])) {
				[$loss,$probe] = $worst[$name];
				$state = 2.0;
				$wan['outages'][] = 'ISP DOWN · '.trim(($p['name'] ?? $name).' '.($p['alias'] ?? ''))
					.' · '.$probe.' · pérdida '.$loss.' %';
			}
			if ($state===1.0) {
				$wan['up']++;
				$wan['online'][] = (string)$name;
			}
			elseif (in_array($state,[2.0,6.0,7.0],true)) {
				$wan['down'][] = $p['name'] ?? (string)$name;
				if (!isset($worst[$name])) {
					$reason = !array_key_exists('status',$p) ? 'Todas las sondas caídas' : match ($state) {
						6.0=>'Interfaz ausente', 7.0=>'Capa inferior caída', default=>'Estado operativo DOWN'
					};
					$wan['outages'][] = trim(($p['name'] ?? $name).' '.($p['alias'] ?? '')).' · '.$reason;
				}
			}
			else $wan['pending']++;
			$status = $state===1.0 ? 'up' : (in_array($state,[2.0,6.0,7.0],true) ? 'down' : 'pending');
			$wan['links'][] = ['ip'=>$metadata[$name]['ip'][1] ?? '',
				'note'=>$metadata[$name]['note'][1] ?? '','status'=>$status,'label'=>$status==='down'
				? $wan['outages'][array_key_last($wan['outages'])]
				: trim(($p['name'] ?? $name).' '.($p['alias'] ?? ''))];
			foreach ($p['traffic'] ?? [] as $dir=>[$id,$type]) $wan['traffic'][$id] = [$type,$dir];
		}
		return $wan;
	}

	private static function vpn(array $states, array $phases, array $ike, array $config): array {
		$groups = $counts = [];
		$vpn = ['total'=>0,'up'=>0,'pending'=>0,'down'=>[],'unmapped'=>0,'partial'=>0,'index'=>[],'links'=>[]];
		foreach ($states as $index=>[$status,$name]) {
			$phase = $phases[$index] ?? $config['phase1'][$name] ?? '';
			$vpn['index'][$index] = [$status,null];
			if ($phase==='') {
				$vpn['unmapped']++;
				continue;
			}
			$vdom = $config['vdom'][$index] ?? '';
			$id = json_encode([$vdom,$phase]);
			if (!isset($groups[$id])) {
				$groups[$id] = ['phase'=>$phase,'name'=>$vdom==='' ? $phase : $vdom.' / '.$phase,'states'=>[]];
				$counts[$phase] = ($counts[$phase] ?? 0)+1;
			}
			$groups[$id]['states'][] = $status;
			$vpn['index'][$index][1] = $groups[$id]['name'];
		}
		foreach ($groups as $g) {
			$vpn['total']++;
			$key = $g['phase'];
			$signal = $counts[$key]===1 && count($ike[$key] ?? [])===1 ? $ike[$key][0] : null;
			$up = count(array_filter($g['states'],fn($n)=>$n===2.0));
			$down = count(array_filter($g['states'],fn($n)=>$n===1.0));
			if ($up && $signal!==0.0) {
				$vpn['up']++;
				$status = $up<count($g['states']) ? 'partial' : 'up';
				if ($status==='partial') $vpn['partial']++;
			}
			elseif ($signal===0.0 && $down===count($g['states'])) {
				$status = 'down';
				$vpn['down'][] = $g['name'];
			}
			else {
				$status = 'pending';
				$vpn['pending']++;
			}
			$vpn['links'][] = ['label'=>$g['name'],'status'=>$status];
		}
		return $vpn;
	}
}
