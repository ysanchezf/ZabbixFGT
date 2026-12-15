<?php declare(strict_types=1);

use Modules\ZabbixFgtSecurity\Includes\{Events,Rates,Catalog};

foreach (['Rates','Events','Catalog'] as $unit) require __DIR__."/../security/zabbixfgt_security/includes/$unit.php";
function check($ok,$label) {
	if (!$ok) throw new RuntimeException($label);
}
class API {
	public static array $trend = [], $raw = [];
	public static int $calls = 0;
	public static function Trend() {return new self;}
	public static function History() {return new self;}
	public function get($opts) {
		self::$calls++;
		$data = isset($opts['history'])?self::$raw:self::$trend;
		return array_filter($data,fn($r)=>in_array($r['itemid'],$opts['itemids']) &&
			$r['clock']>=$opts['time_from'] && $r['clock']<=$opts['time_till']);
	}
}

$now = 1797300000;
$now -= $now%3600;
$keys = array_flip(Rates::KEYS);
$items = [];
foreach (['detected','blocked','uptime','identity'] as $n=>$k) {
	$items[]=['itemid'=>$n+1,'key_'=>$keys[$k],'hostid'=>1,'value_type'=>0,'delay'=>'1m'];
}
function history($now,$items,$days=1) {
	$hosts = [1=>['totals'=>[],'coverage'=>[]]];
	(new Rates($now,$days))->read($hosts,$items);
	return $hosts[1];
}
check(Rates::cadence('2m')===120 && Rates::cadence('1m;30s/1-7')===null,'intervals');
for ($t=$now-14*86400;$t<$now-3600;$t+=3600) {
	foreach ([1=>2,2=>1] as $id=>$v) API::$trend[]=['itemid'=>$id,'clock'=>$t,'num'=>60,'value_avg'=>$v];
}
for ($t=$now-3660;$t<$now;$t+=60) {
	foreach ([1=>2,2=>1] as $id=>$v) API::$raw[]=['itemid'=>$id,'clock'=>$t,'value'=>$v];
}
$h = history($now,$items);
check($h['totals']['detected']==172800 && $h['totals']['blocked']==86400 && $h['paired'],'weighted totals');
check($h['week']==1209600 && $h['prior']==1209600,'two weeks, no overlap');
array_pop(API::$raw);
check(!history($now,$items)['paired'],'coverage mismatch');
API::$raw[]=['itemid'=>4,'clock'=>$now-7300,'value'=>'a'];
API::$raw[]=['itemid'=>4,'clock'=>$now-7100,'value'=>'b'];
$h = history($now,$items);
check($h['interrupted'] && $h['totals']['detected']<172800,'HA boundary');
API::$trend = API::$raw = [];
foreach ([0,45,220,280] as $delta) API::$raw[]=['itemid'=>1,'clock'=>$now-900+$delta,'value'=>2];
check(history($now,$items)['totals']['detected']==210,'actual dt, missing reset or wrap interval skipped');
API::$raw[]=['itemid'=>3,'clock'=>$now-1000,'value'=>4000];
API::$raw[]=['itemid'=>3,'clock'=>$now-940,'value'=>15];
check(!history($now,$items)['totals'],'uptime reset');
API::$raw = [];
API::$trend[]=['itemid'=>1,'clock'=>$now-7200,'num'=>11,'value_avg'=>0.5];
check(history($now,$items)['totals']['detected']==330,'sparse trend');

$events = new Events();
$events->accept('1','Trap',"FORTINET-FORTIGATE-MIB::fgTrapIpsSignature\nfgIpsTrapSigId.0 = INTEGER: 215\nfgIpsTrapSrcIp.0 = IpAddress: 192.0.2.15\nfgIpsTrapSigMsg.0 = STRING: \"blocked\"", $now,0,$now);
$events->accept('1','Trap',".1.3.6.1.4.1.12356.101.2.0.504\n.1.3.6.1.4.1.12356.101.9.3.1.0 type=2 value=INTEGER: 216\n.1.3.6.1.4.1.12356.101.9.3.2.0 = IpAddress: 192.0.2.17",$now,0,$now);
$a=$events->rows();
check($a[0]['sig']==='215' && $a[1]['src']==='192.0.2.17' && $a[1]['sig']==='216' && $a[0]['outcome']==='detected','traps');
$base=['type'=>'utm','subtype'=>'ips','incidentserialno'=>'321','devid'=>'lab','vd'=>'root','srcip'=>'192.0.2.15','attackid'=>'215'];
foreach (['Syslog','FortiAnalyzer'] as $source) {
	$events->accept('1',$source,json_encode($base+['action'=>'dropped']),$now,0,$now);
}
$a=$events->rows();
check(count($a)===3 && count($a[2]['evidence'])===2 && $a[2]['outcome']==='blocked','one IPS event across logs');
$events->accept('1','Syslog',json_encode($base+['action'=>'allow']),$now,0,$now);
check($events->rows()[2]['outcome']==='conflict','contradictory evidence');
$events->accept('2','Syslog',json_encode($base+['action'=>'reset']),$now,0,$now);
check($events->rows()[3]['outcome']==='reset','separate host');
$events->accept('1','Syslog','{"type":"traffic","action":"deny"}',$now,0,$now);
check($events->invalid===1,'non IPS rejected');
$path=tempnam(sys_get_temp_dir(),'zfs-test');
$k='CVE-2099-0001';
$j='CVE-2099-0002';
file_put_contents($path,json_encode(['schema'=>1,'records'=>[$k=>['published'=>gmdate('c',$now-100)],$j=>[]],
	'mapping'=>[215=>[$k,$j],216=>[$k]],'status'=>[]]));
$info=Catalog::load($a,$now,$path);
unlink($path);
check(count($a)===3 && $a[0]['cves']===[$k,$j] && $a[1]['cves']===[$k] && $info['weekly']===[$k],'public vs many-to-many');
$hosts=$many=[];
for ($n=1;$n<=250;$n++) {
	$hosts[$n]=[];
	foreach ($items as $i) $many[]=array_merge($i,['hostid'=>$n,'itemid'=>$n*10+$i['itemid']]);
}
API::$calls=0;
$rates=new Rates($now,90);
$rates->read($hosts,$many);
check($rates->partial && API::$calls<=110,'bounded read budget');
echo "Security backend, events and query budget OK\n";
