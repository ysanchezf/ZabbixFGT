<?php declare(strict_types = 1);

namespace Modules\ObserniaFortiGateOverview\Includes;

use API;

// Read metadata only. Raw walks, HTTP responses, credentials and API errors stay off the dashboard.
final class DiscoveryStatus {
	// Each prefix counts one representative item per resource, not every counter on that resource.
	private const SOURCES = [
		['Interfaces SNMP', 'net.if.walk', 'net.if.discovery', 'net.if.status['],
		['SD-WAN SNMP', 'sdwan_health.walk', 'sdwan_health.discovery', 'sdwan_health.state['],
		['VPN SNMP', 'vpn.tunnel.walk', 'vpn.tunnel.discovery', 'vpn.tunnel.status['],
		['HA SNMP', 'ha.members.walk', 'ha.discovery', 'ha.sync.status['],
		['Interfaces HTTP', 'fgate.netif.get_data', 'fgate.netif.discovery', 'fgate.netif.status['],
		['SD-WAN HTTP', 'fgate.sdwan.get_data', 'fgate.sdwan_health.discovery', 'fgate.sdwan_health.status['],
		['Fase 1', 'zfg.vpn.walk', 'zfg.vpn.discovery', 'zfg.vpn.phase['],
		['IKE', 'zfg.ike.raw', 'zfg.ike.discovery', 'zfg.ike.status[']
	];

	private static function status(?array $row, bool $available): string {
		if (!$available) {
			return 'Consulta no disponible';
		}
		if (!$row) {
			return 'No visible';
		}
		if ((int) $row['status'] !== 0) {
			return 'Deshabilitado';
		}
		$error = trim((string) ($row['error'] ?? ''));
		if ($error === '' && (int) ($row['state'] ?? 0) === 0) {
			return 'Habilitado';
		}
		foreach ([
			'/timed? ?out|timeout/i' => 'Tiempo agotado',
			'/authentication|authorization|access denied|unauthorized|forbidden|HTTP (401|403)/i' => 'Acceso rechazado',
			'/no such (object|instance)|no data available for this oid/i' => 'OID no disponible',
			'/preprocessing|cannot extract|jsonpath|invalid json/i' => 'Error de preprocesamiento',
			'/regular expression|invalid filter|macro/i' => 'Revisar filtro o macro'
		] as $pattern => $label) {
			if (preg_match($pattern, $error)) {
				return $label;
			}
		}
		return 'Error en Zabbix';
	}

	private static function metadata(string $hostid, bool $rules): ?array {
		try {
			$service = $rules ? API::DiscoveryRule() : API::Item();
			$rows = $service->get([
				'hostids' => [$hostid],
				'filter' => ['key_' => array_column(self::SOURCES, $rules ? 2 : 1)],
				'output' => ['key_', 'status', 'state', 'error']
			]);
			return is_array($rows) ? array_column($rows, null, 'key_') : null;
		}
		catch (\Exception $e) {
			return null;
		}
	}

	public static function read(string $hostid): array {
		$masters = self::metadata($hostid, false);
		$rules = self::metadata($hostid, true);
		try {
			// Include disabled resources to distinguish lost LLD objects from failed polling.
			$items = API::Item()->get([
				'hostids' => [$hostid],
				'output' => ['key_', 'status', 'state'],
				'selectDiscoveryData' => ['status', 'disable_source']
			]);
		}
		catch (\Exception $e) {
			$items = null;
		}
		$result = [];
		foreach (self::SOURCES as [$name, $master, $rule, $prefix]) {
			$counts = ['enabled' => 0, 'disabled' => 0, 'unsupported' => 0, 'lost' => 0, 'lld_disabled' => 0];
			foreach (is_array($items) ? $items : [] as $item) {
				if (!str_starts_with($item['key_'], $prefix)) {
					continue;
				}
				$lld = $item['discoveryData'] ?? [];
				if ((int) ($lld['status'] ?? 0) === 1) {
					$counts['lost']++;
				}
				if ((int) $item['status'] !== 0) {
					$counts['disabled']++;
					if ((int) ($lld['disable_source'] ?? 0) === 1) {
						$counts['lld_disabled']++;
					}
				}
				elseif ((int) ($item['state'] ?? 0) !== 0) {
					$counts['unsupported']++;
				}
				else {
					$counts['enabled']++;
				}
			}
			$result[] = [
				'name' => $name, 'master' => $master, 'rule' => $rule, 'prefix' => $prefix,
				'master_status' => self::status($masters[$master] ?? null, $masters !== null),
				'rule_status' => self::status($rules[$rule] ?? null, $rules !== null),
				'counts' => is_array($items) ? $counts : null
			];
		}
		return $result;
	}
}
