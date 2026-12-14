<?php declare(strict_types = 1);

use Modules\ObserniaFortiGateOverview\Includes\HistoryService;
use Modules\ObserniaFortiGateOverview\Includes\ProblemService;
use Modules\ObserniaFortiGateOverview\Actions\WidgetView;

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
$queries = [];
API::$handlers['Item'] = function ($q) use ($items, &$queries) {
	$queries[] = $q;
	$id = (string) $q['hostids'][0];
	if (isset($q['itemids']) && $q['itemids'] !== ['10']) return [];
	$rows = [$items[0] + ['hostid' => $id, 'lastclock' => 1, 'state' => 0, 'lastvalue' => 30]];
	if ($q['output'] === ['itemid', 'key_']) {
		$rows[] = ['itemid' => '12', 'key_' => 'fgate.netif.get_data[wan1]'];
	}
	return $rows;
};
API::$handlers['History'] = fn() => throw new RuntimeException('Unexpected history request');
$widget = new WidgetView();
$summary = $widget->run([]);
check($summary['hosts'][0]['detail'] && !$summary['hosts'][1]['detail'] && isset($queries[2]['filter']['key_'])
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
