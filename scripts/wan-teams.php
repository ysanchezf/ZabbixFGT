<?php declare(strict_types=1);
// CLI only. Run outside the Zabbix web tree via the systemd timer.
use Modules\ZabbixFgtSocNoc\Includes\{Board,Device,SiteConfig};
if (PHP_SAPI!=='cli') exit;
ini_set('display_errors','0');
ini_set('log_errors','0');
set_exception_handler(function(Throwable $e) {
	fwrite(STDERR,"Error de consulta o entrega WAN. Compruebe el token, los permisos, TLS y el flujo.\n");
	exit(1);
});
foreach (['Board','Device','SiteConfig'] as $file) require __DIR__."/includes/$file.php";
function postJson(string $url,array $body,string $token=''): string {
	$headers = "Content-Type: application/json\r\n";
	if ($token!=='') $headers .= "Authorization: Bearer $token\r\n";
	$ctx = stream_context_create(['http'=>['method'=>'POST','header'=>$headers,
		'content'=>json_encode($body,JSON_THROW_ON_ERROR),'follow_location'=>0,'timeout'=>15,'ignore_errors'=>true]]);
	$response = @file_get_contents($url,false,$ctx);
	if ($response===false || !preg_match('/^HTTP\/\S+ 2\d\d /',$http_response_header[0] ?? '')) {
		throw new RuntimeException();
	}
	return $response;
}
final class API {
	public static array $config;
	public static function __callStatic($method,$args) { return new self(strtolower($method)); }
	public function __construct(private string $method) {}
	public function get(array $params): array {
		$body = ['jsonrpc'=>'2.0','method'=>$this->method.'.get','params'=>$params,'id'=>1];
		$value = json_decode(postJson(self::$config['api'],$body,self::$config['token']),true,512,JSON_THROW_ON_ERROR);
		if (!is_array($value['result'] ?? null)) {
			fwrite(STDERR,"Consulta fallida: ".$this->method.".get\n");
			throw new Error();
		}
		return $value['result'];
	}
}

function snapshot(array $hosts,int $now): array {
	$ids = array_column($hosts,'hostid');
	$macros = SiteConfig::read($ids);
	$items = $events = $links = [];
	$rows = API::Item()->get(['hostids'=>$ids,'filter'=>['status'=>0],'searchByAny'=>true,
		'startSearch'=>true,'search'=>['key_'=>['sdwan_health.loss[','sdwan_health.state[','net.if.status[','net.if.adminstatus[']],
		'output'=>['key_','hostid','name','lastclock','lastvalue','state']]);
	foreach ($rows as $row) $items[$row['hostid']][] = $row;
	$problems = API::Problem()->get(['hostids'=>$ids,'source'=>0,'object'=>0,'recent'=>false,
		'output'=>['eventid','objectid','name','suppressed','clock']]);
	if ($problems) {
		$triggers = API::Trigger()->get(['triggerids'=>array_values(array_unique(array_column($problems,'objectid'))),
			'output'=>['triggerid'],'selectHosts'=>['hostid'],'selectItems'=>['key_'],'preservekeys'=>true]);
		foreach ($problems as $e) {
			$t = $triggers[$e['objectid']] ?? throw new RuntimeException();
			if (count($t['hosts'])===1) $events[$t['hosts'][0]['hostid']][] = [$t,$e];
		}
	}
	foreach ($hosts as $host) {
		$id = $host['hostid'];
		if ($host['maintenance_status'] || empty($items[$id])) continue;
		$wan = Device::summarize($items[$id],$macros[$id] ?? [],$now,179)['wan'];
		foreach ($wan['down'] as $i=>$name) {
			$links[$id.'/'.strtolower($name)] = ['host'=>$host['name'],'link'=>$name,
				'detail'=>$wan['outages'][$i],'events'=>[],'suppressed'=>false,'down'=>true,'failed'=>[]];
		}
		foreach ($wan['online'] as $name) $links[$id.'/'.$name]=['host'=>$host['name'],'link'=>$name,'down'=>false,'good'=>[]];
		foreach ($items[$id] as $row) {
			$key = $row['key_'];
			$name = $wan['index'][$key] ?? null;
			$k = $id.'/'.$name;
			if ($name===null || !isset($links[$k]) || $row['state'] || $now-$row['lastclock']>=180
					|| $row['lastclock']>$now+60 || !is_numeric($row['lastvalue'])) continue;
			$v = (float)$row['lastvalue'];
			if (str_starts_with($key,'sdwan_health.loss[')) {
				if ($v<0 || $v>100) continue;
				$bad = $v>30;
			}
			elseif (str_starts_with($key,'sdwan_health.state[')) {
				if (!in_array($v,[0.0,1.0],true)) continue;
				$bad = $v===1.0;
			}
			elseif (str_starts_with($key,'net.if.status[')) {
				if (!in_array($v,[1.0,2.0,6.0,7.0],true)) continue;
				$bad = $v!==1.0;
			}
			else continue;
			$links[$k][$bad?'failed':'good'][]=$key;
		}
		foreach ($events[$id] ?? [] as [$t,$e]) {
			$name = Board::wanLink($t,$e['name'],$wan);
			$k = $id.'/'.$name;
			if ($name===null || !isset($links[$k])) continue;
			if ($e['suppressed']) $links[$k]['suppressed']=true;
			$links[$k]['events'][]=$e['eventid'];
		}
	}
	return $links;
}

function delivery(array $links,array &$state,int $now,callable $send,callable $save): void {
	foreach ($links as $k=>$link) {
		if (!empty($link['suppressed'])) continue;
		if (!$link['down']) {
			if (!isset($state[$k]) || !empty($link['events']) || array_diff($state[$k]['failed'],$link['good'])) continue;
			if ($state[$k]['sent']) $send($link,false);
			unset($state[$k]);
			$save($state);
			continue;
		}
		if (!$link['failed']) continue;
		if (!isset($state[$k])) {
			$state[$k]=['since'=>$now,'sent'=>false,'failed'=>$link['failed']];
			$save($state);
		}
		if ($state[$k]['sent'] || ($link['events'] && $now-$state[$k]['since']<60)) continue;
		if ($link['events']) {
			$alerts = API::Alert()->get(['eventids'=>$link['events'],'output'=>['alerttype','status','mediatypeid']]);
			foreach ($alerts as $a) {
				if ((int)$a['alerttype']===0 && (int)$a['mediatypeid']===API::$config['media'] && (int)$a['status']!==2) continue 2;
			}
		}
		$send($link,true);
		$state[$k]['sent']=true;
		$save($state);
	}
}

function notify(array $link,bool $down): void {
	$title = $down?'WAN DOWN · High':'WAN recuperada';
	$text = $link['host'].' · '.($down?$link['detail']:$link['link']);
	$card = ['type'=>'AdaptiveCard','version'=>'1.4','body'=>[
		['type'=>'TextBlock','text'=>'ZabbixFGT · '.$title,'weight'=>'Bolder','color'=>$down?'Attention':'Good'],
		['type'=>'TextBlock','text'=>$text,'wrap'=>true],
		['type'=>'TextBlock','text'=>'Lectura SOC + NOC · '.date('c'),'isSubtle'=>true]]];
	postJson(API::$config['webhook'],['type'=>'message','attachments'=>[
		['contentType'=>'application/vnd.microsoft.card.adaptive','contentUrl'=>null,'content'=>$card]]]);
	echo "Solicitud aceptada: $title\n";
}

if (realpath($_SERVER['SCRIPT_FILENAME'])!==__FILE__) return;
$config = API::$config = json_decode(file_get_contents(getenv('CREDENTIALS_DIRECTORY').'/config'),true,512,JSON_THROW_ON_ERROR);
$hosts = API::Host()->get(['groupids'=>[$config['group']],'monitored_hosts'=>true,
	'output'=>['hostid','name','maintenance_status'],'limit'=>251]);
if (!$hosts || count($hosts)>250) throw new RuntimeException();
$dir = getenv('STATE_DIRECTORY');
$lock = fopen($dir.'/lock','c');
if (!$lock || !flock($lock,LOCK_EX|LOCK_NB)) exit(1);
$file = $dir.'/links.json';
$state = is_file($file)?json_decode(file_get_contents($file),true,512,JSON_THROW_ON_ERROR):[];
$save = function(array $state) use ($file) {
	$json = json_encode($state,JSON_THROW_ON_ERROR);
	if (file_put_contents($file.'.tmp',$json)!==strlen($json) || !rename($file.'.tmp',$file)) throw new RuntimeException();
};
$count=0;
foreach (array_chunk($hosts,6) as $batch) {
	$links = snapshot($batch,time());
	$count+=count($links);
	if (in_array('--check',$argv,true)) {
		foreach ($links as $link) if ($link['down']) echo $link['host'].' · '.$link['detail'].' · eventos '.count($link['events']).PHP_EOL;
	}
	else delivery($links,$state,time(),'notify',$save);
}
echo count($hosts)." equipos, $count enlaces evaluables\n";
if (!$count) exit(2);
