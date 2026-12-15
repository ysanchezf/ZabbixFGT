<?php declare(strict_types=1);

use Modules\ZabbixFgtSecurity\Actions\WidgetView;

foreach (['Rates','Events','Catalog'] as $unit) require __DIR__."/../security/zabbixfgt_security/includes/$unit.php";
require __DIR__.'/../security/zabbixfgt_security/actions/WidgetView.php';
class CControllerDashboardWidgetView {}
class API {
	public static int $queries=0;
	private function __construct(private string $method) {}
	public static function Host() {return new self('host');}
	public static function Item() {return new self('item');}
	public static function History() {return new self('history');}
	public function get($opts) {
		self::$queries++;
		if ($this->method==='host') {
			if (isset($opts['groupids']) && $opts['groupids']===[99]) return [];
			// A group or host selector may include inaccessible members. Only one is returned.
			return [['hostid'=>'7','name'=>'visible']];
		}
		if ($this->method==='item') {
			if ($opts['hostids']!==[7]) throw new Exception('unscoped items');
			return [['itemid'=>22,'hostid'=>7,'value_type'=>4,'key_'=>'zfg.security.faz']];
		}
		if ($opts['itemids']!==[22]) throw new Exception('unscoped history');
		return [['itemid'=>22,'clock'=>100,'value'=>'{"type":"utm","subtype":"ips","action":"detected","user":"sensitive"}']];
	}
}
$method=new ReflectionMethod(WidgetView::class,'load');
$widget=new WidgetView();
$empty=$method->invoke($widget,[],1,120);
if ($empty!==['scope'=>0] || API::$queries) throw new Exception('empty scope');
$none=$method->invoke($widget,['groupids'=>[99]],1,120);
if ($none!==['scope'=>0] || API::$queries!==1) throw new Exception('denied group');
$data=$method->invoke($widget,['hostids'=>[7,9],'groupids'=>[45]],1,120);
if (count($data['hosts'])!==1 || count($data['events'])!==1 || str_contains(json_encode($data),'sensitive')) {
	throw new Exception('unexpected data');
}
echo "Security group and host scope OK\n";
