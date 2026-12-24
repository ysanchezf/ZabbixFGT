<?php declare(strict_types=1);
// CLI only. Run outside the Zabbix web tree via the systemd timer.
use Modules\ZabbixFgtSocNoc\Includes\{Board,Device,SiteConfig};
if (PHP_SAPI!=='cli') exit;
ini_set('display_errors','0');
ini_set('log_errors','0');
final class WanFailure extends Error {}
set_exception_handler(function(Throwable $e) {
	// Never print transport errors or response bodies: they can contain full secret URLs.
	$detail = $e instanceof WanFailure ? $e->getMessage() : 'Error interno '.get_class($e).' en línea '.$e->getLine();
	fwrite(STDERR,"WAN · $detail\n");
	exit(1);
});
foreach (['Board','Device','SiteConfig'] as $file) {
	$path = __DIR__."/includes/$file.php";
	if (!is_readable($path)) throw new WanFailure("No se puede leer includes/$file.php. Revise permisos y SELinux.");
	require $path;
}
function postJson(string $url,array $body,string $token=''): string {
	$stage = $body['method'] ?? 'Teams';
	$headers = "Content-Type: application/json\r\nConnection: close\r\n";
	if ($token!=='') $headers .= "Authorization: Bearer $token\r\n";
	$json = json_encode($body,JSON_THROW_ON_ERROR);
	if (function_exists('curl_init')) {
		$ch = curl_init($url);
		curl_setopt_array($ch,[CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>$json,
			CURLOPT_HTTPHEADER=>explode("\r\n",trim($headers)),CURLOPT_RETURNTRANSFER=>true,
			CURLOPT_FOLLOWLOCATION=>false,CURLOPT_TIMEOUT=>15,CURLOPT_CONNECTTIMEOUT=>5,
			CURLOPT_SSL_VERIFYHOST=>2,CURLOPT_SSL_VERIFYPEER=>true]);
		$response = curl_exec($ch);
		$code = (int)curl_getinfo($ch,CURLINFO_HTTP_CODE);
		$failure = match (curl_errno($ch)) {
			6=>'DNS',7=>'conexión rechazada o inaccesible',28=>'tiempo agotado',
			35,51,60,77=>'TLS. Revise nombre y cadena del certificado',
			default=>'transporte cURL '.curl_errno($ch)
		};
	}
	else {
		if (!ini_get('allow_url_fopen')) throw new WanFailure('Falta cURL en PHP CLI y allow_url_fopen está desactivado.');
		$ctx = stream_context_create(['http'=>['method'=>'POST','header'=>$headers,
			'content'=>$json,'follow_location'=>0,'timeout'=>15,'ignore_errors'=>true]]);
		$failure = 'conexión fallida';
		set_error_handler(static function($level,$message) use (&$failure) {
			if (preg_match('/SSL|certificate|crypto/i',$message)) $failure='TLS. Revise nombre y cadena del certificado';
			elseif (preg_match('/getaddrinfo|resolve/i',$message)) $failure='DNS';
			elseif (str_contains($message,'refused')) $failure='conexión rechazada';
			return true;
		});
		try { $response = file_get_contents($url,false,$ctx); }
		finally { restore_error_handler(); }
		$code = (int)(explode(' ',$http_response_header[0] ?? '')[1] ?? 0);
	}
	if (!$code) throw new WanFailure("$stage · $failure");
	if ($code<200 || $code>=300) {
		$hint = match (true) {
			$code>=300 && $code<400=>'Redirección bloqueada. Use la URL final del frontend.',
			$code===404=>'Ruta no encontrada. Revise si corresponde /zabbix o la raíz.',
			$code===401 || $code===403=>'Acceso denegado. Revise la autenticación y el servidor web.',
			default=>'Respuesta HTTP no válida.'
		};
		throw new WanFailure("$stage · HTTP $code · $hint");
	}
	if ($response===false) throw new WanFailure("$stage · lectura fallida");
	return $response;
}
final class API {
	public static array $config;
	public static function __callStatic($method,$args) { return new self(strtolower($method)); }
	public function __construct(private string $method) {}
	public function get(array $params): array {
		$method = $this->method.'.get';
		$body = ['jsonrpc'=>'2.0','method'=>$method,'params'=>$params,'id'=>1];
		$value = json_decode(postJson(self::$config['api'],$body,self::$config['token']),true);
		if (!is_array($value['result'] ?? null)) {
			$error = (string)($value['error']['data'] ?? '');
			$hint = match (true) {
				!isset($value['error'])=>'La respuesta no es JSON-RPC de Zabbix. Compruebe la ruta del frontend.',
				(bool)preg_match('/not authorized|session|token/i',$error)=>'Token rechazado o vencido. Revise también la cabecera Authorization en Apache.',
				(bool)preg_match('/permission|access|allowed/i',$error)=>'API denegada. Revise los permisos del rol para este método.',
				default=>'Error JSON-RPC '.(int)($value['error']['code'] ?? 0)
			};
			throw new WanFailure("$method · $hint");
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
$credential = getenv('CREDENTIALS_DIRECTORY').'/config';
if (!is_readable($credential)) throw new WanFailure('systemd no pudo cargar la credencial config.');
$config = API::$config = json_decode(file_get_contents($credential),true);
foreach (['api','group','media','token','webhook'] as $key) {
	if (empty($config[$key])) throw new WanFailure("Configuración incompleta · $key");
}
$check = in_array('--check',$argv,true);
if ($check) echo "Credencial cargada · grupo ".(int)$config['group']." · comprobación sin envíos\n";
$hosts = API::Host()->get(['groupids'=>[$config['group']],'monitored_hosts'=>true,
	'output'=>['hostid','name','maintenance_status'],'limit'=>251]);
if (!$hosts) throw new WanFailure('host.get · grupo sin equipos monitorizados visibles. Revise ID de grupo y permisos de lectura.');
if (count($hosts)>250) throw new WanFailure('host.get · grupo demasiado grande. Máximo 250 equipos.');
if ($check) {
	echo "host.get OK · ".count($hosts)." equipos visibles\n";
	API::Alert()->get(['eventids'=>['1'],'output'=>['eventid'],'limit'=>1]);
	API::Trigger()->get(['hostids'=>[$hosts[0]['hostid']],'output'=>['triggerid'],'limit'=>1]);
}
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
if (!$count) throw new WanFailure('Sin enlaces con lecturas recientes. Revise grupo, mantenimiento, interfaces y datos de los últimos 3 minutos.');
