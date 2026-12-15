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

use Modules\ObserniaFortiGateOverview\Includes\DiscoveryStatus;
use Modules\ObserniaFortiGateOverview\Includes\HistoryService;
use Modules\ObserniaFortiGateOverview\Includes\ProblemService;

use Modules\ObserniaFortiGateOverview\Includes\SiteConfig;
use Modules\ObserniaFortiGateOverview\Includes\ReportService;

class WidgetView extends CControllerDashboardWidgetView {
	private const DEFAULTS = [
		'source_mode' => 0,
		'critical_vpn' => '',
		'critical_if' => '',
		'fleet_size' => 50,
		'executive' => 0,
		'brand' => 'ZabbixFGT',
		'logo' => '',
		'accent' => '',
		'min_coverage' => 95,
		'renew_days' => 90,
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
		'history_hours' => 2160,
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
		'vfs.fs.pfree', 'fgate.fs.util', 'system.hw.model', 'fgate.device.model', 'system.hw.firmware', 'fgate.device.firmware',
		'vpn.tunnel.active[fgVpnTunnelUpCount.0]', 'fgate.device.firmwares_avail', 'ha.mode[fgHaSystemMode.0]'
	];

	protected function init(): void {
		parent::init();
		$this->addValidationRules([
			'fg_mode' => 'in summary,detail,history,events,report,discovery',
			'fg_batch' => 'in 0,1',
			'fg_severity' => 'int32|ge 0|le 5',
			'fg_page' => 'int32|ge 1|le 100000',
			'fg_dashboard' => 'in 0,1',
			'fg_from' => 'int32|ge 1',
			'fg_until' => 'int32|ge 1',
			'fg_limit' => 'string',
			'fg_hostid' => 'db hosts.hostid',
			'fg_items' => 'array',
			'fg_hours' => 'int32|ge 1|le 2160'
		]);
	}

	protected function doAction(): void {
		$settings = $this->publicSettings($this->fields_values);
		$settings['history_hours'] = max(1, min(2160, $settings['history_hours']));
		$settings['stale_minutes'] = max(1, min(1440, $settings['stale_minutes']));
		$hostids = array_values(array_unique(array_filter(array_map('strval', $this->fields_values['hostids'] ?? []))));
		$mode = $this->getInput('fg_mode', 'summary');
		$selected = (string) $this->getInput('fg_hostid', '');
		$groups = $this->fields_values['groupids'] ?? [];
		if ($groups && ($mode === 'summary' || !in_array($selected, $hostids, true))) {
			$options = ['groupids' => $groups, 'output' => ['hostid']];
			if ($mode !== 'summary') {
				$options['hostids'] = [$selected];
			}
			$members = API::Host()->get($options);
			if (is_array($members)) {
				$hostids = array_values(array_unique(array_merge($hostids, array_map('strval', array_column($members, 'hostid')))));
			}
		}
		$now = time();
		$period = $this->fields_values['time_period'] ?? [];
		$from = (int) ($period['from_ts'] ?? 0);
		$until = min($now, (int) ($period['to_ts'] ?? 0));
		$dashboard = $from > 0 && $until > $from ? [$from, $until] : null;
		if ($mode === 'summary') {
			$payload = [
				'settings' => $settings,
				'hosts' => $hostids ? $this->hosts($hostids, $selected) : [],
				'generated_at' => $now,
				'dashboard' => $dashboard,
				'update' => $this->availableVersion()
			];
		}
		elseif (!in_array($selected, $hostids, true)) {
			$payload = ['unavailable' => true];
		}
		elseif ($mode === 'detail') {
			try {
				$payload = ['hostid' => $selected, 'items' => $this->detail($selected)];
			}
			catch (\Exception $e) {
				$payload = ['unavailable' => true];
			}
		}
		elseif ($mode === 'discovery') {
			$payload = ['hostid' => $selected, 'sources' => DiscoveryStatus::read($selected)];
		}
		elseif ($mode === 'events') {
			try {
				$events = ProblemService::byHost([$selected])[$selected] ?? [];
				$min = (int) $this->getInput('fg_severity', 0);
				$events = array_values(array_filter($events, static fn($e) => $e['severity'] >= $min));
			}
			catch (\Exception $e) {
				$events = null;
			}
			$page = min(max(1, (int) ceil(count($events ?? []) / 20)), (int) $this->getInput('fg_page', 1));
			$payload = $events === null ? ['unavailable' => true] : [
				'events' => array_slice($events, ($page - 1) * 20, 20), 'page' => $page, 'total' => count($events)
			];
		}
		else {
			$payload = $this->history($selected, $settings, $now, $dashboard, $mode === 'report');
		}

		$this->setResponse(new CControllerResponseData([
			'name' => $this->getInput('name', $this->widget->getDefaultName()),
			'payload' => $payload,
			'user' => ['debug_mode' => $this->getDebugMode()]
		]));
	}

	// Optional marker written by the local CLI. No network access during dashboard refresh.
	private function availableVersion(): ?string {
		$file = '/var/lib/zabbixfgt/available';
		if (!@is_readable($file)) {
			return null;
		}
		$value = trim((string) @file_get_contents($file, false, null, 0, 64));
		return preg_match('/^\d+\.\d+\.\d+$/D', $value) && version_compare($value, '3.0.0', '>') ? $value : null;
	}

	private function hosts(array $ids, string $selected): array {
		$hosts = API::Host()->get([
			'output' => ['hostid', 'host', 'name', 'status', 'maintenance_status'],
			'hostids' => $ids,
			'selectHostGroups' => ['name'],
			'selectInventory' => ['location_lat', 'location_lon', 'site_city'],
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

		$config = SiteConfig::read(array_keys($hosts));
		$others = array_values(array_diff(array_keys($hosts), [$selected]));
		$by_host = [];
		$failed = [];
		try {
			$by_host[$selected] = $this->detail($selected);
		}
		catch (\Exception $e) {
			// Keep the dashboard usable even if the selected device has too many items.
			$failed[$selected] = true;
			$others[] = $selected;
		}
		// Match discovered items by the same metadata path as detail, then read only dashboard values.
		foreach (array_chunk($others, 16) as $batch) {
			try {
				$rows = $this->deviceItems($batch, false);
			}
			catch (\Exception $e) {
				// Do not discard healthy neighbours if one device changed during the read.
				$rows = [];
				foreach ($batch as $id) {
					try {
						array_push($rows, ...$this->deviceItems([$id], false));
					}
					catch (\Exception $e) {
						$failed[$id] = true;
						try {
							$keys = array_values(array_filter(self::SUMMARY_KEYS, [$this, 'allowedSource']));
							array_push($rows, ...$this->items(['hostids' => [$id], 'filter' => ['key_' => $keys]]));
						}
						catch (\Exception $e) {
							// The host remains visible with query_failed set.
						}
					}
				}
			}
			foreach ($rows as $item) {
				$id = $item['hostid'];
				if (count($hosts) > 10) {
					// Wire format is confined to large fleet summaries. Keep detail API unchanged.
					$item = [$item['itemid'], $item['key_'], $item['lastvalue'], $item['lastclock'],
						$item['state'], $item['name'], $item['units'] ?? ''];
				}
				$by_host[$id][] = $item;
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
				'interfaces_meta' => array_values($host['interfaces'] ?? []),
				'query_failed' => isset($failed[$key]),
				'groups' => array_column($host['hostgroups'] ?? [], 'name'),
				'inventory' => $host['inventory'] ?? [],
				'config' => $config[$key] ?? [],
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
			throw new \RuntimeException('Item query failed');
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
		return $this->deviceItems([$id], true);
	}

	private function allowedSource(string $key): bool {
		return (int) ($this->fields_values['source_mode'] ?? 0) !== 1
			|| !preg_match('/^(?:fgate\.|zfg\.ike\.|zfg\.sdwan\.active$|ha\.firmware\[|icmpping)/', $key);
	}

	private static function displayKey(string $key, bool $detail): bool {
		if (str_contains($key, '.walk') || str_contains($key, '.get_data')
				|| str_contains($key, '.data_errors') || $key === 'zfg.ike.raw') {
			return false;
		}
		if (in_array($key, self::SUMMARY_KEYS, true) || $key === 'zfg.sdwan.active') {
			return true;
		}
		if (preg_match('/^(?:(?:net\.if|fgate\.netif)\.(?:status|in|out|(?:in|out)\.(?:errors|discards)|speed|type|adminstatus|admin_status)'
				.'|(?:fgate\.)?sdwan_health\.(?:state|status|latency|jitter|loss)'
				.'|vpn\.tunnel\.(?:status|in|out)|zfg\.(?:ike\.status|vpn\.(?:peer|phase)|ha\.synced)'
				.'|ha\.(?:primary\.serialnumber|hostname|sync\.status|serialnumber)'
				.'|fgate\.service\.(?:expire|license))\[/', $key)) {
			return true;
		}
		if (preg_match('/(?:[.](?:raw|secret|token|password|community|credentials?|private|auth|headers?)(?:[.\[]|$))/i', $key)) {
			return false;
		}
		return $detail && preg_match('/^(?:zfg\.lld|system\.hw|vm\.memory|vfs\.fs|net\.if|vpn|ips|ha|hw\.sensor|sdwan_health|vdom|fgate\.(?:device|memory|fs|netif|sdwan_health|service))\./', $key);
	}

	private function deviceItems(array $hosts, bool $detail): array {
		$rows = API::Item()->get([
			'output' => ['itemid', 'key_'],
			'hostids' => $hosts,
			'filter' => ['status' => 0]
		]);
		if (!is_array($rows)) {
			throw new \RuntimeException('Item discovery failed');
		}
		$ids = [];
		foreach ($rows as $row) {
			if ($this->allowedSource($row['key_']) && self::displayKey($row['key_'], $detail)) {
				$ids[] = $row['itemid'];
			}
		}
		unset($rows);
		$items = [];
		foreach (array_chunk($ids, $detail ? 500 : 1000) as $batch) {
			$values = $this->items(['hostids' => $hosts, 'itemids' => $batch]);
			if (count($values) !== count($batch)) {
				throw new \RuntimeException('Incomplete item response');
			}
			array_push($items, ...$values);
		}
		return $items;
	}

	private function history(string $id, array $settings, int $now, ?array $dashboard, bool $report): array {
		$ids = $this->getInput('fg_items', []);
		if (!$ids || count($ids) > ($report && !$this->getInput('fg_batch', 0) ? 1 : 12)) {
			return ['unavailable' => true];
		}
		foreach ($ids as $itemid) {
			if (!is_string($itemid) || !preg_match('/^[1-9][0-9]{0,19}$/D', $itemid)) {
				return ['unavailable' => true];
			}
		}

		$max_hours = $settings['history_hours'];
		$hours = min($max_hours, (int) $this->getInput('fg_hours', 1));
		$from = $now - 3600 * $hours;
		if ($this->getInput('fg_dashboard', 0)) {
			if (!$dashboard || $dashboard[1] - $dashboard[0] > $max_hours * 3600) {
				return ['unavailable' => true];
			}
			[$from, $now] = $dashboard;
		}
		$items = API::Item()->get([
			'output' => ['itemid', 'key_', 'value_type'],
			'hostids' => [$id],
			'itemids' => array_values(array_unique($ids)),
			'filter' => ['status' => 0, 'value_type' => $report ? [0, 1, 3, 4] : [0, 3]]
		]);
		if (!is_array($items) || count($items) !== count(array_unique($ids))) {
			return ['unavailable' => true];
		}
		foreach ($items as $item) {
			if (!$this->allowedSource($item['key_']) || ($report && !ReportService::kind($item['key_']))) {
				return ['unavailable' => true];
			}
		}
		if ($report) {
			$start = (int) $this->getInput('fg_from', 0);
			$end = min($now, (int) $this->getInput('fg_until', 0));
			$limit = (float) $this->getInput('fg_limit', '0');
			if ($start <= 0 || $end <= $start || $end - $start > 32 * 86400 || !is_finite($limit)) {
				return ['unavailable' => true];
			}
			try {
				if ($this->getInput('fg_batch', 0)) {
					return ReportService::page($items, $start, $end);
				}
				return ReportService::read(reset($items), $start, $end, $settings['stale_minutes'] * 60, $limit);
			}
			catch (\Exception $e) {
				return ['unavailable' => true];
			}
		}
		foreach ($items as $item) {
			if (!$this->needsHistory($item)) {
				return ['unavailable' => true];
			}
		}
		return (new HistoryService($from, $now))->read($items) + ['from' => $from];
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
		if (ReportService::kind($key) && ReportService::kind($key) !== 'primary') {
			return true;
		}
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
