<?php declare(strict_types = 1);

use Modules\ObserniaFortiGateOverview\Includes\HistoryService;
use Modules\ObserniaFortiGateOverview\Includes\ProblemService;
use Modules\ObserniaFortiGateOverview\Actions\WidgetView;

require __DIR__.'/../includes/SiteConfig.php';
require __DIR__.'/../includes/DiscoveryStatus.php';
require __DIR__.'/../includes/ReportService.php';
require __DIR__.'/../includes/HistoryService.php';
require __DIR__.'/../includes/ProblemService.php';
require __DIR__.'/../actions/WidgetView.php';

const EVENT_SOURCE_TRIGGERS = 0;
const EVENT_OBJECT_TRIGGER = 0;

function check(bool $condition, string $name): void {
	if (!$condition) {
		throw new RuntimeException($name);
	}
	echo "OK $name\n";
}

class API {
	public static array $handlers = [];

	public static function __callStatic($name, $args): self {
		return new self($name);
	}

	public function __construct(private string $name) {}

	public function get(array $options): mixed {
		return (self::$handlers[$this->name])($options);
	}
}

class CControllerResponseData {
	public function __construct(public array $data) {}
}

class CControllerDashboardWidgetView {
	protected array $fields_values = ['hostids' => ['1', '2']];
	protected object $widget;
	private array $input;
	private array $payload;

	public function run(array $input): array {
		$this->input = $input;
		$this->widget = $this;
		$this->doAction();
		return $this->payload;
	}

	protected function getInput($key, $default) { return $this->input[$key] ?? $default; }
	protected function setResponse($response) { $this->payload = $response->data['payload']; }
	protected function getDefaultName() { return 'ZabbixFGT'; }
	protected function getDebugMode() { return 0; }
}

$event = ['name' => 'Interface wan1(ISP): Link down', 'acknowledged' => '1', 'suppressed' => '0',
	'objectid' => '17', 'eventid' => '9007199254740993', 'severity' => 5, 'clock' => 3602];
API::$handlers['Trigger'] = fn($q) => [17 => ['hosts' => [['hostid' => '1'], ['hostid' => '3']]]];
API::$handlers['Problem'] = fn($q) => $q['recent'] === false
	? array_merge(array_fill(0, 201, ['severity' => 2, 'eventid' => '10'] + $event), [$event]) : [];
$events = ProblemService::byHost(['1', '2']);
check(count($events[1]) === 202 && count($events) === 1, 'no global cap, only requested hosts');
check($events[1][0]['eventid'] === $event['eventid'] && $events[1][0]['triggerid'] === '17'
	&& $events[1][0]['acknowledged'] && !$events[1][0]['suppressed'], 'priority and exact event identity');

$items = [
	['itemid' => '10', 'value_type' => '0', 'key_' => 'fgate.cpu.util'],
	['itemid' => '11', 'value_type' => '0', 'key_' => 'fgate.memory.util']
];
API::$handlers['Trend'] = fn($q) => [
	['itemid' => '10', 'clock' => 3600, 'num' => 60, 'value_avg' => 40, 'value_min' => 0, 'value_max' => 90],
	['itemid' => '10', 'clock' => 7200, 'num' => 30, 'value_avg' => 30, 'value_min' => 1, 'value_max' => 80]
];
$seen = [];
API::$handlers['History'] = function ($query) use (&$seen) {
	$result = [];
	foreach ($query['itemids'] as $id) {
		for ($t = $query['time_from']; $t <= $query['time_till']; $t += 1) {
			if (isset($seen[$id][$t])) {
				throw new RuntimeException('Repeated second');
			}
			$seen[$id][$t] = true;
			if ($t % 60 === 0) {
				$result[] = ['itemid' => $id, 'clock' => $t, 'value' => 5];
			}
		}
	}
	return $result;
};
$data = (new HistoryService(1800, 9000))->read($items);
check(count($seen[10]) === 3601 && !isset($seen[10][3600]) && isset($seen[10][7200])
	&& count($seen[11]) === 7201, 'non-overlapping hours and per-series fallback');
check(array_sum(array_column($data['history'][10], 4)) === 121, 'preserve trend sample count');
API::$handlers['Trend'] = static fn() => throw new RuntimeException('Trends unavailable');
API::$handlers['History'] = function ($query) {
	$rows = [];
	for ($t = $query['time_from']; $t <= $query['time_till'] && count($rows) < $query['limit']; $t++) {
		$rows[] = ['itemid' => '10', 'clock' => $t, 'value' => $t];
	}
	return $rows;
};
$data = (new HistoryService(0, 7200))->read([$items[0]]);
$points = $data['history'][10];
check(!$data['partial'] && count($points) <= 320 && array_sum(array_column($points, 4)) === 7201,
	'bounded downsampling and page splitting');
check(min(array_column($points, 2)) === 0.0 && max(array_column($points, 3)) === 7200.0
	&& array_sum(array_map(fn($p) => $p[1] * $p[4], $points)) === 3600.0 * 7201, 'weighted sum and extrema');

API::$handlers['Host'] = fn() => [
	2 => ['hostid' => '2', 'name' => 'B', 'host' => 'b', 'status' => 0, 'maintenance_status' => 0, 'interfaces' => []],
	1 => ['hostid' => '1', 'name' => 'A', 'host' => 'a', 'status' => 0, 'maintenance_status' => 0, 'interfaces' => []]
];
API::$handlers['UserMacro'] = fn() => [
	['hostid' => '1', 'type' => 0, 'macro' => '{$FGT.VPN.PHASE1:"LAN-A"}', 'value' => 'Central'],
	['hostid' => '1', 'type' => 0, 'macro' => '{$FGT.VPN.SITE:"Central"}', 'value' => 'Oficina'],
	['hostid' => '1', 'type' => 1, 'macro' => '{$FGT.VPN.PHASE1:"secret"}', 'value' => 'hidden'],
	['hostid' => '1', 'type' => 0, 'macro' => '{$FGT.WAN.DOWNLOAD:"wan1"}', 'value' => '100M'],
	['hostid' => '1', 'type' => 1, 'macro' => '{$FGT.WAN.ISP:"wan1"}', 'value' => 'secret'],
	['hostid' => '1', 'type' => 0, 'macro' => '{$FGT.UNRELATED}', 'value' => 'other']
];
$queries = [];
API::$handlers['Item'] = function ($q) use ($items, &$queries) {
	$queries[] = $q;
	$id = (string) $q['hostids'][0];
	if (isset($q['itemids']) && $q['itemids'] !== ['10']) return [];
	$rows = [$items[0] + ['hostid' => $id, 'lastclock' => 1, 'state' => 0, 'lastvalue' => 30]];
	if ($q['output'] === ['itemid', 'key_']) {
		$rows[] = ['itemid' => '12', 'key_' => 'fgate.netif.get_data[wan1]'];
		$rows[] = ['itemid' => '13', 'key_' => 'zfg.ike.raw'];
	}
	return $rows;
};
API::$handlers['History'] = fn() => throw new RuntimeException('Unexpected history request');
$widget = new WidgetView();
$summary = $widget->run([]);
check($summary['hosts'][0]['detail'] && !$summary['hosts'][1]['detail'] && $queries[2]['output'] === ['itemid', 'key_'] && $queries[3]['itemids'] === ['10']
	&& $queries[1]['itemids'] === ['10'], 'summary skips raw JSON and other host details');
check($summary['hosts'][0]['problem_count'] === 202 && count($summary['hosts'][0]['problems']) === 5,
	'full counts, five visible events');
check($widget->run(['fg_mode' => 'detail', 'fg_hostid' => '2'])['hostid'] === '2', 'lazy detail');
$history = ['fg_mode' => 'history', 'fg_hostid' => '1', 'fg_items' => ['10']];
check(isset($widget->run(['fg_hostid' => '3'] + $history)['unavailable']), 'host outside widget');
check(isset($widget->run(['fg_items' => ['99']] + $history)['unavailable']), 'unavailable item');
check(isset($widget->run(['fg_items' => array_fill(0, 13, '10')] + $history)['unavailable']), 'request size');
API::$handlers['History'] = fn($q) => [['itemid' => '10', 'value' => 4, 'clock' => $q['time_from']]];
check(count($widget->run($history)['history'][10]) === 1, 'history requested explicitly');
API::$handlers['Problem'] = fn() => false;
check($widget->run([])['hosts'][0]['problem_count'] === null, 'failed query is distinct from zero problems');

$original = API::$handlers['Item'];
API::$handlers['Item'] = static function($q) use ($original) {
	if ($q['output'] === ['itemid', 'key_'] && (string) $q['hostids'][0] === '1') {
		return false;
	}
	return $original($q);
};
$fallback = $widget->run([]);
check($fallback['hosts'][0]['query_failed'] && !$fallback['hosts'][1]['query_failed']
	&& count($fallback['hosts'][1]['items']) > 0, 'failed detail keeps the rest of the fleet available');
check($widget->run(['fg_mode'=>'detail','fg_hostid'=>'1'])['unavailable'], 'failed detail never becomes empty success');
// Read the same operational keys on every host without relying on prefix search.
$keys = ['fgate.cpu.util', 'net.if.status[ifOperStatus.7]', 'sdwan_health.state[fgVWLHealthCheckLinkState.2.7]',
	'vpn.tunnel.status[fgVpnTunEntStatus.7]', 'ha.sync.status[fgHaStatsSyncStatus.1]', 'zfg.vpn.phase[7]',
	'zfg.ike.status["Office"]', 'fgate.netif.in[wan1]', 'fgate.sdwan_health.status["1.2"]'];
$hidden = ['net.if.walk', 'vpn.tunnel.walk', 'zfg.ike.raw', 'fgate.netif.get_data[wan1]', 'fgate.netif.data_errors'];
API::$handlers['Item'] = static function ($q) use ($keys, $hidden) {
	$out = [];
	foreach ($q['hostids'] as $id) {
		foreach (array_merge($keys, $hidden) as $n => $key) {
			$itemid = (string) ($id * 100 + $n);
			if (isset($q['itemids']) && !in_array($itemid, $q['itemids'], true)) {
				continue;
			}
			$out[] = ['itemid' => $itemid, 'hostid' => (string) $id, 'key_' => $key,
				'lastclock' => 42, 'lastvalue' => 1, 'state' => 0];
		}
	}
	return $out;
};
foreach (['1','2'] as $sid) {
	$rows = $widget->run(['fg_hostid' => $sid])['hosts'];
	foreach ($rows as $row) {
		check(array_column($row['items'], 'key_') === $keys && !$row['query_failed'],
			'operational keys match after changing selected device');
	}
}

$only = new class extends WidgetView {
	protected array $fields_values = ['hostids' => ['1','2'], 'source_mode'=>1];
};
foreach ($only->run([])['hosts'] as $entry) {
	check(array_column($entry['items'], 'key_') === array_values(array_filter($keys,
		fn($k) => !str_starts_with($k, 'fgate.') && !str_starts_with($k, 'zfg.ike.'))),
		'SNMP Only skips HTTP and IKE before fetching values');
}
check($widget->run(['fg_mode' => 'discovery', 'fg_hostid' => '3'])['unavailable'], 'discovery requires widget scope');
API::$handlers['DiscoveryRule'] = static fn($q) => [
	['key_' => 'net.if.discovery', 'status' => '0', 'state' => '0', 'error' => ''],
	['key_' => 'vpn.tunnel.discovery', 'status' => '1', 'state' => '0', 'error' => 'SECRET']
];
API::$handlers['Item'] = static function ($q) {
	if ($q['hostids'] !== ['1'] || in_array('lastvalue', $q['output'])) {
		throw new Error('Unexpected scope or raw data read');
	}
	if (isset($q['selectDiscoveryData'])) {
		return [
			['key_' => 'net.if.status[ifOperStatus.1]', 'status' => '1', 'state' => '0',
				'discoveryData' => ['status' => '1', 'disable_source' => '1']],
			['key_' => 'net.if.status[ifOperStatus.2]', 'status' => '0', 'state' => '1'],
			['key_' => 'net.if.status[ifOperStatus.3]', 'status' => '0', 'state' => '0'],
			['key_' => 'net.if.in[ifHCInOctets.3]', 'status' => '0', 'state' => '0']
		];
	}
	return [['key_' => 'net.if.walk', 'status' => '0', 'state' => '0'],
		['key_' => 'vpn.tunnel.walk', 'status' => '0', 'state' => '1', 'error' => 'Timeout SECRET']];
};
$audit = $widget->run(['fg_mode' => 'discovery', 'fg_hostid' => '1']);
$sources = array_column($audit['sources'], null, 'rule');
check($sources['net.if.discovery']['counts'] === ['enabled' => 1, 'disabled' => 1, 'unsupported' => 1,
	'lost' => 1, 'lld_disabled' => 1], 'discovery distinguishes lost, disabled and unsupported items');
check($sources['vpn.tunnel.discovery']['master_status'] === 'Tiempo agotado'
	&& $sources['vpn.tunnel.discovery']['rule_status'] === 'Deshabilitado'
	&& !str_contains(json_encode($audit), 'SECRET'), 'diagnostic labels never expose raw error text');
API::$handlers['DiscoveryRule'] = static fn() => false;
API::$handlers['Item'] = static fn() => false;
$audit = $widget->run(['fg_mode' => 'discovery', 'fg_hostid' => '1']);
check($audit['sources'][0]['counts'] === null && $audit['sources'][0]['rule_status'] === 'Consulta no disponible',
	'API failures never become a successful count of zero');
$batch_sizes = [];
API::$handlers['Item'] = static function($q) use (&$batch_sizes) {
	if (!isset($q['itemids'])) {
		return array_map(fn($n) => ['itemid'=>(string) $n,'key_'=>"net.if.status[$n]"], range(1, 501));
	}
	$batch_sizes[] = count($q['itemids']);
	return array_map(fn($id) => ['itemid'=>$id, 'lastclock'=>1, 'state'=>0], $q['itemids']);
};
check(count($widget->run(['fg_mode'=>'detail','fg_hostid'=>'1'])['items']) === 501 && $batch_sizes === [500,1],
	'large detail uses bounded batches');
API::$handlers['Item'] = $original;
check($summary['hosts'][0]['config'] === [
		'phase1' => ['LAN-A' => 'Central'], 'vpn' => ['central' => 'Oficina'],
		'links' => ['wan1' => ['download' => 100000000.0]]
	],
	'only intended plain-text host settings, decimal Mbps');
API::$handlers['UserMacro'] = fn() => throw new RuntimeException('Access denied');
check($widget->run([])['hosts'][0]['config'] === [], 'no macro permissions, use defaults');
API::$handlers['Problem'] = fn() => array_fill(0, 22, $event);
$page = $widget->run(['fg_mode' => 'events', 'fg_hostid' => '1', 'fg_page' => 9]);
check($page['total'] === 22 && $page['page'] === 2 && count($page['events']) === 2, 'last open problem page');
class GroupWidget extends WidgetView {
	protected array $fields_values = ['groupids' => ['40'], 'time_period' => ['from_ts' => 120, 'to_ts' => 600]];
}
$group = new GroupWidget();
API::$handlers['Host'] = fn($q) => ($q['groupids'] ?? []) === ['40'] && $q['hostids'] === ['1']
	? [['hostid' => '1']] : [];
check(!empty($group->run($history + ['fg_dashboard' => 1])['history'])
	&& $group->run($history + ['fg_dashboard' => 1])['from'] === 120,
	'group membership and dashboard period');
check(isset($group->run(['fg_hostid' => '3'] + $history)['unavailable']), 'no access outside group');

use Modules\ObserniaFortiGateOverview\Includes\ReportService;
$r = ReportService::summarize([120 => 1, 180 => 2, 60 => 2, 420 => 1], 0, 480, 60, 'vpn', 0);
check($r['outages'] === 1 && $r['failed'] === 120 && $r['percent'] == 50 && $r['coverage'] == 50
	&& $r['last_up'] === 180 && $r['last_down'] === 120, 'VPN gap is unknown and never counted as uptime');
$r = ReportService::summarize([0 => 'A', 30 => 'B', 60 => 'B'], 0, 120, 60, 'primary', 0);
check($r['changes'] === 1 && $r['events'] === [[30, 'B']] && $r['percent'] === null, 'HA change');
$r = ReportService::summarize([0 => 10, 60 => 11], 0, 120, 60, 'sla', 10);
check($r['percent'] == 50 && $r['outages'] === 1, 'SLA is inclusive');
$r = ReportService::summarize(range(1, 100), 0, 100, 1, 'traffic', 0);
check($r['p95'] === 95.0 && $r['bytes'] == 5050 / 8 && $r['percent'] === null, 'P95 and integrated volume');
check(ReportService::summarize([], 0, 60, 60, 'probe', 0)['percent'] === null, 'unknown availability');
$report = ['fg_mode' => 'report', 'fg_from' => 1, 'fg_until' => 301] + $history;
check(isset($widget->run($report)['unavailable']), 'unsupported report series');
API::$handlers['Item'] = fn() => [['itemid' => '10', 'key_' => 'icmpping', 'value_type' => 3]];
check(isset($widget->run(['fg_until' => 86400 * 33] + $report)['unavailable']), 'report period limit');
API::$handlers['History'] = fn() => [['clock' => 1, 'value' => 1], ['clock' => 61, 'value' => 0]];
check($widget->run($report)['failed'] === 240, 'explicit report with authorized item');

$series = [
 ['itemid'=>'41','value_type'=>'0','key_'=>'net.if.in[1]'],
 ['itemid'=>'42','value_type'=>'3','key_'=>'icmpping']
];
API::$handlers['History'] = function($q) {
 $rows=[];
 for($t=$q['time_from'];$t<=$q['time_till'] && count($rows)<$q['limit'];$t++){
  if($q['history']===3 || $t%2===0)$rows[]=['itemid'=>$q['itemids'][0],'clock'=>$t,'value'=>'1'];
 }
 return $rows;
};
$batch=ReportService::page($series,1,18001);
check($batch['next']===12001 && count($batch['series'][41])===12000 && count($batch['series'][42])===24000,
 'synchronized page ending across history types');
check(ReportService::page([['itemid'=>'9','value_type'=>'1','key_'=>'system.hw.serialnumber']],1,60)['unavailable'],
 'reject unsupported keys before batch lookup');
check(count($widget->run($report+['fg_batch'=>1])['series'][10])===600,'batched controller');
