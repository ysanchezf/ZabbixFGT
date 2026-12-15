<?php declare(strict_types = 1);

// Run from the root of either revision. No database or network is used.
use Modules\ObserniaFortiGateOverview\Actions\WidgetView;

foreach (glob('includes/*.php') as $file) {
	if (basename($file) !== 'WidgetForm.php') {
		require $file;
	}
}
require 'actions/WidgetView.php';
const EVENT_SOURCE_TRIGGERS = 0;
const EVENT_OBJECT_TRIGGER = 0;

class CControllerResponseData {
	public function __construct(public array $data) {}
}
class CControllerDashboardWidgetView {
	protected array $fields_values;
	private array $payload;
	protected object $widget;
	public function run(int $size): array {
		$this->fields_values = ['hostids' => range(1, $size)];
		$this->widget = $this;
		$this->doAction();
		return $this->payload;
	}
	protected function getInput($key, $default) { return $default; }
	protected function setResponse($response) { $this->payload = $response->data['payload']; }
	protected function getDefaultName() { return 'ZabbixFGT'; }
	protected function getDebugMode() { return 0; }
}
class API {
	public static int $queries = 0;
	public static array $keys = ['system.cpu.util[fgSysCpuUsage.0]'];
	public static function __callStatic($name, $args): self { return new self($name); }
	public function __construct(private string $service) {}
	public function get(array $q): array {
		self::$queries++;
		$out = [];
		if ($this->service === 'Host') {
			foreach ($q['hostids'] as $h) {
				$out[$h] = ['hostid'=>(string)$h, 'name'=>"Test $h", 'host'=>"lab$h",
					'status'=>0, 'maintenance_status'=>0];
			}
		}
		if ($this->service === 'Item') {
			if (isset($q['itemids'])) {
				foreach ($q['itemids'] as $id) {
					$key = self::$keys[$id % 10000];
					$out[] = ['itemid'=>(string)$id, 'hostid'=>(string)intdiv((int)$id, 10000), 'key_'=>$key,
						'name'=>$key, 'state'=>0, 'lastvalue'=>'1', 'lastclock'=>time(), 'units'=>''];
				}
			}
			else {
				foreach ($q['hostids'] as $h) {
					foreach (self::$keys as $i=>$key) {
						$out[] = ['itemid'=>(string)($h*10000+$i), 'key_'=>$key];
					}
				}
			}
		}
		return $out;
	}
}
for ($i = 1; $i <= 20; $i++) {
	foreach (['net.if.status[ifOperStatus.', 'net.if.in[ifHCInOctets.', 'net.if.out[ifHCOutOctets.',
		'net.if.speed[ifHighSpeed.', 'vpn.tunnel.status[fgVpnTunEntStatus.', 'zfg.vpn.phase[',
		'vpn.tunnel.in[fgVpnTunEntStatus.', 'vpn.tunnel.out[fgVpnTunEntStatus.'] as $prefix) {
		API::$keys[] = $prefix.$i.']';
	}
}
$n = (int)($argv[1] ?? 5);
$start = hrtime(true);
$payload = (new WidgetView())->run($n);
if (count($payload['hosts']) !== $n || array_filter($payload['hosts'], fn($h)=>
	$h['query_failed'] || count($h['items']) !== count(API::$keys))) {
	throw new RuntimeException('Unexpected data loss');
}
$bytes = strlen(json_encode($payload, JSON_THROW_ON_ERROR));
printf("%d %.2f %.2f %d %d\n", $n, (hrtime(true)-$start)/1e6, memory_get_peak_usage(true)/1048576,
	API::$queries, $bytes);
