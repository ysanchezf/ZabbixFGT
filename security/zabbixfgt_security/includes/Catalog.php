<?php declare(strict_types=1);

namespace Modules\ZabbixFgtSecurity\Includes;

final class Catalog {
	public static function load(array &$events, int $now, string $file='/var/lib/zabbixfgt-security/catalog.json'): array {
		$blob = @file_get_contents($file, false, null, 0, 8388609);
		if (!$blob || strlen($blob)>8388608) return [];
		$data = json_decode($blob,true,12);
		if (($data['schema'] ?? null)!==1 || !isset($data['records'],$data['status'])) return [];
		$weekly = [];
		$records = [];
		foreach ($data['records'] as $cve=>$row) {
			if (!preg_match('/^CVE-\d{4}-\d{4,}$/D',$cve)) continue;
			foreach (['published','updated','added','advisory'] as $k) {
				$date = !empty($row[$k]) ? (new \DateTimeImmutable($row[$k],new \DateTimeZone('UTC')))->getTimestamp() : false;
				if ($date && $date>=$now-604800 && $date<=$now) {
					$weekly[$cve] = $row;
					break;
				}
			}
		}
		$rank = static fn($r)=>[(int)($r['kev'] ?? false), $r['cvss'] ?? -1, $r['epss'] ?? -1];
		uasort($weekly,static fn($x,$y)=>$rank($y)<=>$rank($x));
		$weekly = array_slice($weekly,0,30,true);
		foreach ($events as &$e) {
			$e['cves'] = [];
			$e['reviewed'] = $data['reviewed'][$e['sig']] ?? null;
			foreach ($data['mapping'][$e['sig']] ?? [] as $cve) {
				if (!isset($data['records'][$cve]) || !preg_match('/^CVE-\d{4}-\d{4,}$/D',$cve)) continue;
				$e['cves'][] = $cve;
				$records[$cve] = $data['records'][$cve];
			}
		}
		return ['weekly'=>array_keys($weekly),'records'=>$records+$weekly,'status'=>$data['status']];
	}
}
