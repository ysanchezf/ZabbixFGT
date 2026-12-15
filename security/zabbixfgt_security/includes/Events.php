<?php declare(strict_types=1);

namespace Modules\ZabbixFgtSecurity\Includes;

final class Events {
	public const KEYS = [
		'zfg.security.syslog'=>'Syslog',
		'zfg.security.faz'=>'FortiAnalyzer',
		'snmptrap["fgTrapIps(Signature|Anomaly)|12356[.]101[.]2[.]0[.]50[34]([^0-9]|$)"]'=>'Trap'
	];
	private array $events = [];
	private array $seen = [];
	public int $invalid = 0;

	private static function trap(string $raw): ?array {
		if (!preg_match('/\b(fgTrapIpsSignature|fgTrapIpsAnomaly|1\.3\.6\.1\.4\.1\.12356\.101\.2\.0\.50[34])\b/i', $raw, $match)) return null;
		$f = ['action'=>'detected'];
		foreach (['SigId'=>[1,'attackid'], 'SrcIp'=>[2,'srcip'], 'SigMsg'=>[3,'attack']] as $name=>[$oid,$key]) {
			$re = '/(?:fgIpsTrap'.$name.'\b|1\.3\.6\.1\.4\.1\.12356\.101\.9\.3\.'.$oid.'\b)(?:\.0)?'
				.'\h*(?:type=\d+\h+value=|=|:)?\h*(?:(?:INTEGER|IpAddress|STRING|Gauge32|Unsigned32):\h*)?'
				.($key === 'attack' ? '([^\r\n]+)' : '"?([\d.]+)').'/i';
			if (preg_match($re, $raw, $m)) $f[$key] = trim($m[1], " \t\"");
		}
		return $f;
	}

	private static function clean($v): string {
		if (!is_string($v) && !is_int($v)) return '';
		preg_match('/^.{0,160}/us', trim((string)$v), $m);
		return preg_replace('/[\x00-\x1f\x7f]/', '', $m[0] ?? '');
	}

	public function accept(string $host, string $source, string $raw, int $received, int $start, int $end): void {
		if (strlen($raw)>16384) {
			$this->invalid++;
			return;
		}
		$trap = $source === 'Trap';
		$f = $trap ? self::trap($raw) : json_decode($raw,true,8);
		if (!is_array($f) || (!$trap && (($f['type'] ?? '') !== 'utm' || ($f['subtype'] ?? '') !== 'ips'))) {
			$this->invalid++;
			return;
		}
		$get = static fn($k)=>self::clean($f[$k] ?? '');
		$address = static fn($k)=>filter_var($get($k), FILTER_VALIDATE_IP) ?: '';
		$sig = preg_match('/^[1-9]\d{0,9}$/D',$get('attackid')) ? $get('attackid') : '';
		$action = strtolower($get('action'));
		$outcome = match ($action) {
			'dropped','drop','blocked','block','deny','denied','drop_session','block_session'=>'blocked',
			'reset','reset_client','reset_server','reset_both','reset-client','reset-server','reset-both'=>'reset',
			'pass','pass_session','passed','allow','allowed','accept','accepted'=>'allowed',
			'detected','monitor','monitored','detect'=>'detected',
			default=>'unknown'
		};
		$timestamp = $get('eventtime');
		$clock = $received;
		$precision = 'receipt';
		if (preg_match('/^\d{10}(?:\d{3}|\d{6}|\d{9})?$/D',$timestamp)) {
			$clock = (int)substr($timestamp,0,10);
			$precision = 'device';
		}
		elseif (preg_match('/^[+-]\d{4}$/D',$get('tz'))) {
			$date = \DateTimeImmutable::createFromFormat('!Y-m-d H:i:s O', $get('date').' '.$get('time').' '.$get('tz'));
			if ($date && $date->format('Y-m-d H:i:s O') === $get('date').' '.$get('time').' '.$get('tz')) {
				$clock = $date->getTimestamp();
				$precision = 'device';
			}
		}
		if ($clock<$start || $clock>$end) return;
		$e = ['host'=>$host,'time'=>$clock,'clock'=>$precision,'device'=>$get('devid'),
			'src'=>$address('srcip'),'dst'=>$address('dstip'),'country'=>$get('srccountry'),
			'sig'=>$sig,'name'=>$get('attack'),'severity'=>strtolower($get('severity')),
			'policy'=>$get('policyid'),'vdom'=>$get('vd'),'outcome'=>$outcome,'evidence'=>[$source=>$action],
			'ref'=>$sig ? 'https://www.fortiguard.com/encyclopedia/ips/'.$sig : ''];
		// Never collapse repeated hits based on IP alone or on a coarse receipt timestamp.
		$incident = $get('incidentserialno');
		$unique = $incident !== '' && $incident !== '0';
		if ($sig && $e['src'] && ($unique || (preg_match('/^\d{16}(?:\d{3})?$/D',$timestamp) && $e['dst']))) {
			$key = json_encode([$host,$e['device'],$e['vdom'],$sig,$e['src'],$e['dst'],$unique ? $incident : $timestamp,
				$unique ? intdiv($clock,86400) : [$get('srcport'),$get('dstport'),$e['policy']]]);
			if (isset($this->seen[$key])) {
				$old = &$this->events[$this->seen[$key]];
				if ($old['outcome'] !== $outcome) {
					if (in_array($old['outcome'],['unknown','detected'],true)) $old['outcome'] = $outcome;
					elseif (!in_array($outcome,['unknown','detected'],true)) $old['outcome'] = 'conflict';
				}
				foreach ($e as $k=>$v) if ($old[$k]==='') $old[$k]=$v;
				$old['evidence'] += $e['evidence'];
				return;
			}
			$this->seen[$key] = count($this->events);
		}
		$this->events[] = $e;
	}

	public function rows(): array {
		usort($this->events, static fn($a,$b)=>$b['time']<=>$a['time']);
		return $this->events;
	}
}
