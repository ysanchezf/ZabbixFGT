<?php declare(strict_types = 1);

/*
 * Obsernia FortiGate Overview
 * Copyright (C) 2026 Pablo Lisaso — Obsernia
 * https://obsernia.com/
 */

namespace Modules\ObserniaFortiGateOverview\Actions;

use API;
use CControllerDashboardWidgetView;
use CControllerResponseData;

use Modules\ObserniaFortiGateOverview\Includes\HistoryService;
use Modules\ObserniaFortiGateOverview\Includes\ProblemService;

class WidgetView extends CControllerDashboardWidgetView {
	private const DEFAULTS = [
		'show_overview' => 1,
		'show_interface_map' => 1,
		'show_interfaces' => 1,
		'show_sdwan' => 1,
		'show_vpn' => 1,
		'show_ha' => 1,
		'show_sensors' => 1,
		'show_vdom' => 1,
		'show_security' => 1,
		'wan_regex' => '(wan|internet|isp|outside|uplink|broadband|sdwan)',
		'expected_down_regex' => '^(ssl\.|quarantine\.|onboarding\.|fortilink)$',
		'history_hours' => 12,
		'stale_minutes' => 15,
		'enable_auto_rotation' => 0,
		'page_display_period' => 30,
		'cpu_warn' => 80,
		'cpu_crit' => 90,
		'memory_warn' => 80,
		'memory_crit' => 90,
		'disk_free_warn' => 20,
		'disk_free_crit' => 10,
		'bandwidth_warn' => 75,
		'bandwidth_crit' => 90,
		'latency_warn' => 100,
		'latency_crit' => 200,
		'jitter_warn' => 20,
		'jitter_crit' => 50,
		'loss_warn' => 5,
		'loss_crit' => 20,
		'temperature_warn' => 60,
		'temperature_crit' => 75
	];

	private const SUMMARY_KEYS = [
		'icmpping', 'zabbix[host,snmp,available]', 'fgate.api.status',
		'system.cpu.util[fgSysCpuUsage.0]', 'fgate.cpu.util',
		'vm.memory.util[memoryUsedPercentage.0]', 'fgate.memory.util',
		'system.uptime[fgSysUpTime.0]', 'fgate.uptime', 'net.ipv4.sessions[fgSysSesCount.0]',
		'system.hw.model', 'fgate.device.model', 'system.hw.firmware', 'fgate.device.firmware',
		'vpn.tunnel.active[fgVpnTunnelUpCount.0]'
	];

	protected function init(): void {
		parent::init();
		$this->addValidationRules([
			'fg_mode' => 'in summary,detail,history',
			'fg_hostid' => 'db hosts.hostid',
			'fg_items' => 'array',
			'fg_hours' => 'int32|ge 1|le 168'
		]);
	}

	protected function doAction(): void {
		$settings = $this->publicSettings($this->fields_values);
		$settings['history_hours'] = max(1, min(168, $settings['history_hours']));
		$settings['stale_minutes'] = max(1, min(1440, $settings['stale_minutes']));
		$hostids = array_values(array_unique(array_filter(array_map('strval', $this->fields_values['hostids'] ?? []))));
		$mode = $this->getInput('fg_mode', 'summary');
		$selected = (string) $this->getInput('fg_hostid', '');
		$now = time();
		if ($mode === 'summary') {
			$payload = [
				'settings' => $settings,
				'hosts' => $hostids ? $this->hosts($hostids, $selected) : [],
				'generated_at' => $now
			];
		}
		elseif (!in_array($selected, $hostids, true)) {
			$payload = ['unavailable' => true];
		}
		elseif ($mode === 'detail') {
			$payload = ['hostid' => $selected, 'items' => $this->detail($selected)];
		}
		else {
			$payload = $this->history($selected, $settings['history_hours'], $now);
		}

		$this->setResponse(new CControllerResponseData([
			'name' => $this->getInput('name', $this->widget->getDefaultName()),
			'payload' => $payload,
			'user' => ['debug_mode' => $this->getDebugMode()]
		]));
	}

	private function hosts(array $ids, string $selected): array {
		$hosts = API::Host()->get([
			'output' => ['hostid', 'host', 'name', 'status', 'maintenance_status'],
			'hostids' => $ids,
			'selectInterfaces' => ['ip', 'dns', 'type', 'main', 'useip'],
			'preservekeys' => true
		]);
		if (!is_array($hosts) || !$hosts) {
			return [];
		}
		uasort($hosts, static fn($a, $b) => strcasecmp($a['name'], $b['name']));
		if (!isset($hosts[$selected])) {
			$selected = (string) array_key_first($hosts);
		}

		$others = array_values(array_diff(array_keys($hosts), [$selected]));
		$by_host = [$selected => $this->detail($selected)];
		if ($others) {
			foreach ($this->items(['hostids' => $others, 'filter' => ['key_' => self::SUMMARY_KEYS]]) as $item) {
				$by_host[$item['hostid']][] = $item;
			}
		}
		try {
			$problems = ProblemService::byHost(array_keys($hosts));
		}
		catch (\Exception $e) {
			$problems = null;
		}
		$result = [];
		foreach ($hosts as $key => $host) {
			$events = $problems[$key] ?? [];
			$result[] = [
				'hostid' => (string) $key,
				'name' => $host['name'],
				'technical_name' => $host['host'],
				'enabled' => (int) $host['status'] === 0,
				'maintenance' => (int) $host['maintenance_status'] === 1,
				'interfaces_meta' => $host['interfaces'],
				'items' => $by_host[$key] ?? [],
				'detail' => (string) $key === $selected,
				'problem_count' => $problems === null ? null : count($events),
				'problems' => array_slice($events, 0, 5)
			];
		}
		return $result;
	}

	private function items(array $options): array {
		$options['filter']['status'] = 0;
		$rows = API::Item()->get($options + [
			'output' => ['itemid', 'hostid', 'name', 'key_', 'lastvalue', 'lastclock', 'units', 'state']
		]);
		if (!is_array($rows)) {
			return [];
		}
		foreach ($rows as &$item) {
			$item['itemid'] = (string) $item['itemid'];
			$item['lastclock'] = (int) $item['lastclock'];
			$item['state'] = (int) $item['state'];
		}
		unset($item);
		return array_values($rows);
	}

	private function detail(string $id): array {
		// Select metadata first: skip raw walks, HTTP JSON and per-policy data before reading values.
		$rows = API::Item()->get([
			'output' => ['itemid', 'key_'],
			'hostids' => [$id],
			'filter' => ['status' => 0]
		]);
		$ids = [];
		foreach (is_array($rows) ? $rows : [] as $row) {
			$key = $row['key_'];
			if (str_contains($key, '.walk') || str_contains($key, '.get_data')) {
				continue;
			}
			if (in_array($key, self::SUMMARY_KEYS, true)
					|| preg_match('/^(?:system\.hw|vm\.memory|vfs\.fs|net\.if|vpn|ips|ha|hw\.sensor|sdwan_health|vdom|fgate\.(?:device|memory|fs|netif|sdwan_health))\./', $key)) {
				$ids[] = $row['itemid'];
			}
		}
		return $ids ? $this->items(['hostids' => [$id], 'itemids' => $ids]) : [];
	}

	private function history(string $id, int $max_hours, int $now): array {
		$ids = $this->getInput('fg_items', []);
		if (!$ids || count($ids) > 12) {
			return ['unavailable' => true];
		}
		foreach ($ids as $itemid) {
			if (!is_string($itemid) || !preg_match('/^[1-9][0-9]{0,19}$/D', $itemid)) {
				return ['unavailable' => true];
			}
		}

		$hours = min($max_hours, (int) $this->getInput('fg_hours', 1));
		$items = API::Item()->get([
			'output' => ['itemid', 'key_', 'value_type'],
			'hostids' => [$id],
			'itemids' => array_values(array_unique($ids)),
			'filter' => ['status' => 0, 'value_type' => [0, 3]]
		]);
		if (!is_array($items) || count($items) !== count(array_unique($ids))) {
			return ['unavailable' => true];
		}
		foreach ($items as $item) {
			if (!$this->needsHistory($item)) {
				return ['unavailable' => true];
			}
		}
		return (new HistoryService($now - 3600 * $hours, $now))->read($items);
	}

	private function publicSettings(array $settings): array {
		$result = [];
		foreach (self::DEFAULTS as $key => $default) {
			$value = $settings[$key] ?? $default;
			$result[$key] = is_int($default) ? (int) $value : (string) $value;
		}
		return $result;
	}

	private function needsHistory(array $item): bool {
		$key = $item['key_'];
		if (in_array($key, [
			'system.cpu.util[fgSysCpuUsage.0]',
			'vm.memory.util[memoryUsedPercentage.0]',
			'vfs.fs.pfree',
			'net.ipv4.sessions[fgSysSesCount.0]',
			'vpn.tunnel.active[fgVpnTunnelUpCount.0]',
			'vpn.users.count[fgVpnSslStatsLoginUsers.0]',
			'fgate.cpu.util',
			'fgate.memory.util',
			'fgate.fs.util'
		], true)) {
			return true;
		}

		if ((str_starts_with($key, 'sdwan_health.') || str_starts_with($key, 'fgate.sdwan_health.'))
				&& (str_contains($key, '.latency[') || str_contains($key, '.jitter[') || str_contains($key, '.loss['))) {
			return true;
		}

		return strncmp($key, 'net.if.in[', 10) === 0 || strncmp($key, 'net.if.out[', 11) === 0
			|| str_starts_with($key, 'fgate.netif.in[') || str_starts_with($key, 'fgate.netif.out[');
	}

}
