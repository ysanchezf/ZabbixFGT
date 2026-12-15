<?php declare(strict_types = 1);

namespace Modules\ObserniaFortiGateOverview\Includes;

use API;

final class SiteConfig {
	/** Only explicitly supported, non-secret host macros may enter the response. */
	public static function read(array $hostids): array {
		try {
			$rows = API::UserMacro()->get([
				'hostids' => $hostids,
				'output' => ['hostid', 'macro', 'type', 'value'],
				'filter' => ['type' => 0],
				'search' => ['macro' => '{$FGT.'],
				'startSearch' => true
			]);
		}
		catch (\Exception $e) {
			return [];
		}
		$config = [];
		foreach (is_array($rows) ? $rows : [] as $row) {
			if ((int) ($row['type'] ?? -1) !== 0 || !isset($row['value'])) {
				continue;
			}
			$key = $row['macro'];
			$value = trim($row['value']);
			$id = $row['hostid'];
			if (preg_match('/^\{\$FGT\.(SITE|WAN|EXCLUDE|DYNAMIC|SUPPORT|EOS|FORTICARE|FORTIGUARD)\}$/D', $key, $m)) {
				$config[$id][strtolower($m[1])] = $value;
			}
			elseif (preg_match('/^\{\$FGT\.VPN\.(SITE|PHASE1|VDOM):"?([^"{}]+)"?\}$/D', $key, $m)) {
				$name = trim($m[2]);
				if ($m[1] === 'VDOM' && preg_match('/^[0-9]+(?:[.][0-9]+)*$/D', $name)) {
					$config[$id]['vdom'][$name] = $value;
				}
				elseif ($m[1] === 'PHASE1') {
					$config[$id]['phase1'][$name] = $value;
				}
				elseif ($m[1] === 'SITE') {
					$config[$id]['vpn'][strtolower($name)] = $value;
				}
			}
			elseif (preg_match('/^\{\$FGT\.WAN\.(ISP|LOGO|SLA|ROLE|DOWNLOAD|UPLOAD|LATENCY|LOSS|JITTER):"?([^"{}]+)"?\}$/D', $key, $m)) {
				$field = strtolower($m[1]);
				$port = strtolower(trim($m[2]));
				if (in_array($field, ['isp', 'logo', 'role'], true)) {
					$config[$id]['links'][$port][$field] = $value;
				}
				elseif (in_array($field, ['download', 'upload'], true)) {
					if (preg_match('/^(\d+(?:\.\d+)?)\s*([kmgt]?)(?:bps)?$/iD', $value, $v)) {
						$bps = (float) $v[1] * (1000 ** strpos(' KMGT', strtoupper($v[2])));
						if ($bps > 0 && $bps <= 1e15) {
							$config[$id]['links'][$port][$field] = $bps;
						}
					}
				}
				elseif (is_numeric($value) && (float) $value >= 0 && (float) $value <= (in_array($field, ['loss', 'sla'], true) ? 100 : 60000)) {
					$config[$id]['links'][$port][$field] = (float) $value;
				}
			}
			elseif (preg_match('/^\{\$FGT\.(CPU|MEMORY|BANDWIDTH|LATENCY|LOSS|JITTER|TEMPERATURE|DISK_FREE)\.(WARN|CRIT)\}$/D', $key, $m)
					&& is_numeric($value) && (float) $value >= 0 && (float) $value <= 60000) {
				$config[$id]['thresholds'][strtolower($m[1].'_'.$m[2])] = (float) $value;
			}
		}
		return $config;
	}
}
