<?php declare(strict_types=1);
use Modules\ZabbixFgtSocNoc\Includes\{Device,Board,Series};

require __DIR__.'/../includes/SiteConfig.php';
require __DIR__.'/../security/zabbixfgt_security/includes/Events.php';
class_alias(Modules\ObserniaFortiGateOverview\Includes\SiteConfig::class,Modules\ZabbixFgtSocNoc\Includes\SiteConfig::class);
class_alias(Modules\ZabbixFgtSecurity\Includes\Events::class,Modules\ZabbixFgtSocNoc\Includes\Events::class);
foreach (['Device','Series','Threats','Board'] as $class) require __DIR__."/../wallboard/zabbixfgt_socnoc/includes/$class.php";

const INTERFACE_TYPE_SNMP=2, EVENT_SOURCE_TRIGGERS=0, EVENT_OBJECT_TRIGGER=0, NOW=200000;
function check(bool $test,string $reason): void {
	if (!$test) throw new RuntimeException($reason);
}
function metric(string $key,$v,string $name='',int $age=1,string $host='1'): array {
	static $id=0;
	check(Device::needed($key),$key);
	return ['name'=>$name,'hostid'=>$host,'itemid'=>(string)++$id,'key_'=>$key,'value_type'=>3,
		'lastclock'=>NOW-$age,'lastvalue'=>(string)$v,'delay'=>'1m','state'=>0];
}
function summary(array $items,array $config=[]): array {
	return Device::summarize($items,$config,NOW,900);
}
$cpu=metric('system.cpu.util[fgSysCpuUsage.0]',0);
$mode='ha.mode[fgHaSystemMode.0]';
$sync=metric('ha.sync.status[fgHaStatsSyncStatus.1]',0);
foreach ([[],[metric($mode,1)],[metric($mode,0)],[metric($mode,3,'',98000)]] as $modes) {
	$h=summary([$cpu,$sync,...$modes]);
	check(!$h['cluster'] && $h['level']==='ok','Standalone or missing HA must be neutral');
}
foreach ([2,3] as $m) {
	check(summary([$cpu,metric($mode,$m),$sync])['level']==='warn','HA sync failure in a cluster');
	check(summary([$cpu,metric($mode,$m)])['level']==='ok','No HA warning just because sync is unknown');
}
check(summary([metric($cpu['key_'],10,'',901)])['level']==='unknown','Expired readings');
check(summary([$cpu,metric('zabbix[host,snmp,available]',0)])['level']==='crit','SNMP unavailable');
$wan=summary([$cpu,metric('net.if.status[ifOperStatus.1]',1,'Interface port1(Fiber): Link'),
	metric('sdwan_health.state[check.1]',0,'SD-WAN [x]:[Fiber]: status'),
	metric('sdwan_health.state[check.2]',0,'SD-WAN [y]:[port1]: status'),
	metric('sdwan_health.state[check.3]',0,'SD-WAN [y]:[port2]: status'),
	metric('net.if.status[ifOperStatus.2]',2,'Interface wan3(): Link'),
	metric('net.if.adminstatus[ifAdminStatus.2]',2,'Interface wan3(): Admin')]);
check($wan['wan']['total']===2 && $wan['wan']['up']===2 && $wan['level']==='ok','SD-WAN, aliases and admin down');
check(count($wan["wan"]["links"])===2 && $wan["wan"]["links"][0]["status"]==="up","WAN rows match counted links");
$addr=summary([$cpu,metric('net.if.status[ifOperStatus.8]',2,'Interface wan1(): Link'),
	metric('zfg.wan.ip[if.8,"wan1"]','203.0.113.3 (28/12/2026 12:34 RD)','WAN · wan1 · última IPv4 observada (if 8)',7200),
	metric('zfg.wan.note[if.8,"wan1"]','Fibra','WAN · wan1 · comentario (if 8)')])['wan']['links'][0];
check($addr['status']==='down' && str_starts_with($addr['ip'],'203.0.113.3') && $addr['note']==='Fibra','WAN last known address');
$vpn=[$cpu,metric('zfg.vpn.phase[1]','HQ'),metric('zfg.vpn.phase[2]','HQ'),
	metric('vpn.tunnel.status[fgVpnTunEntStatus.1]',1)];
$both=[...$vpn,metric('vpn.tunnel.status[fgVpnTunEntStatus.2]',1)];
$ike=metric('zfg.ike.status[HQ]',0);
check(summary($both)['vpn']['pending']===1,'No IKE means unconfirmed');
check(summary([...$both,$ike])['vpn']['down']===['HQ'],'All selectors down plus IKE');
check(summary([...$both,$ike],['vdom'=>[1=>'a',2=>'b']])['vpn']['pending']===2,'Ambiguous IKE across VDOMs');
$mix=summary([...$vpn,metric('vpn.tunnel.status[fgVpnTunEntStatus.2]',2)]);
check($mix['vpn']['partial']===1 && $mix['vpn']['up']===1 && $mix['level']==='ok','Partial is not down');

$port=metric('net.if.status[ifOperStatus.1]',1,'Interface port1(Fiber): Link');
check($mix['vpn']['links']===[['label'=>'HQ','status'=>'partial']], 'One row per phase, not selector');
check(summary($both)['vpn']['links'][0]['status']==='pending','Unconfirmed row');
check(summary([...$both,$ike])['vpn']['links'][0]['status']==='down','Confirmed outage row');
$loss=fn($v,$age=1)=>metric('sdwan_health.loss[fgVWLHealthCheckLinkPacketLoss.1.1]',$v,'SD-WAN [Google]:[Fiber]: Pérdida',$age);
foreach ([$loss(30),$loss(31,181),$loss(101),$loss('')] as $reading) {
	check(summary([$cpu,$port,$reading],['wan'=>'port1'])['wan']['up']===1,'Ignore expired or invalid readings and 30%');
}
$links=summary([$cpu,$port,$loss(30.1),metric('sdwan_health.loss[check.2]',60,'SD-WAN [DNS]:[port1]: Loss'),
	metric('sdwan_health.state[check.3]',0,'SD-WAN [DNS]:[port2]: Status')]);
check($links['wan']['down']===['port1'] && $links['wan']['up']===1 && str_contains($links['notes'][0],'60 %'),'One ISP down per link including aliases');
check(summary([$cpu,$loss(31)])['wan']['down']===['fiber'],'Probe-only ISP');
class API {
	public static array $items=[], $events=[], $triggers=[], $history=[];
	public static function __callStatic($name,$args) { return new self($name); }
	public function __construct(private string $name) {}
	public function get(array $opt): array {
		switch ($this->name) {
			case 'Host':
				check(!in_array('details',$opt['selectInterfaces'],true),'Never request SNMP credentials');
				return [['hostid'=>'1','name'=>'A','maintenance_status'=>0,'inventory'=>['location_city'=>'Santiago'],
					'interfaces'=>[['type'=>1,'main'=>1],['type'=>2,'main'=>0],
						['type'=>'2','main'=>'1','useip'=>'1','ip'=>'192.0.2.42']]]];
			case 'UserMacro': return [];
			case 'Item': return self::$items;
			case 'Trigger': return self::$triggers;
			case 'Problem':
				check(in_array('suppressed',$opt['output'],true) && !$opt['recent'],'Active unsuppressed only');
				return self::$events;
			case 'Trend':
				check($opt['time_from']===115200 && $opt['time_till']===194399,'Interior trend hours');
				return [['itemid'=>5,'clock'=>144000,'value_avg'=>2,'num'=>60]];
			case 'History':
				check(!in_array(7,$opt['itemids']),'No severity history on wallboard');
				return array_filter(self::$history,fn($r)=>in_array($r['itemid'],$opt['itemids'])
				&& $r['clock']>=$opt['time_from'] && $r['clock']<=$opt['time_till']);
			default: throw new LogicException($this->name);
		}
	}
}
API::$items=[$cpu,$sync,metric($mode,1)];
API::$events=[['eventid'=>'100','objectid'=>'2','name'=>'HA issue','severity'=>4,'clock'=>NOW-1,'acknowledged'=>0]];
API::$triggers=[2=>['hosts'=>[['hostid'=>'1'],['hostid'=>'99']],'items'=>[['key_'=>$sync['key_']]]]];
$read=fn()=>(new Board(NOW))->read(['groupids'=>['22']]);
$result=$read();
check($result['hosts'][0]['ip']==='192.0.2.42' && $result['hosts'][0]['city']==='Santiago','Primary SNMP IP and city');
check(!$result['issues'] && $result['hosts'][0]['level']==='ok' && $result['hosts'][0]['haExcluded']===1,'HA event exclusion');
API::$items=[$cpu,$sync,metric($mode,3)];
check($read()['hosts'][0]['level']==='crit','Cluster problem still visible');
API::$items=[$cpu,$sync];
API::$triggers[2]['items'][]=['key_'=>$cpu['key_']];
$result=$read();
check($result['issues'][0]['hosts']===['1'] && $result['hosts'][0]['level']==='crit','Mixed trigger and host scope');
$series=new Series(NOW);
$series->remember(['itemid'=>5,'key_'=>Series::BLOCKED,'value_type'=>0,'delay'=>'1m']);
$series->links([1=>[0,'in'],2=>[0,'in']]);
foreach ([[1,20,6],[1,25,4],[2,30,7],[5,800,10],[5,80,1],[5,20,2]] as [$id,$age,$v]) {
	API::$history[]=['itemid'=>$id,'clock'=>NOW-$age,'value'=>$v];
}
$result=$series->result(1,2);
check($result['lines']['in'][59]===12.0 && $result['lines']['in'][58]===null,'Average before summing, retain gaps');
check($result['ips']['blocked']===7320.0 && $result['ips']['partial'],'Do not extrapolate SNMP over gaps');

check(abs($result['ips']['coverage']-3660/86400)<0.000001,'Daily coverage');
$logs=new Series(NOW);
$logs->remember(['itemid'=>6,'hostid'=>1,'key_'=>'zfg.security.syslog','value_type'=>4]);
foreach ([86399,86401] as $age) API::$history[]=['itemid'=>6,'clock'=>NOW-$age,'value'=>'{"type":"utm","subtype":"ips","action":"blocked"}'];
check($logs->result(1,0)['ips']['blocked']===1,'Only last 24 hours of IPS logs');

// Reproduce 38 lost selectors and an active pair on a single gateway.
API::$events=API::$triggers=[];
API::$items=$both;
for ($i=1;$i<=40;$i++) {
	$type=$i<=2?'is down':'data missing';
	API::$events[]=['eventid'=>(string)(200+$i),'objectid'=>(string)$i,'name'=>"VPN IPsec [Lab] selector [$i] $type",
		'severity'=>4,'clock'=>NOW-$i,'acknowledged'=>(int)($i!==3)];
	API::$triggers[$i]=['hosts'=>[['hostid'=>'1']],'items'=>[['key_'=>"vpn.tunnel.status[fgVpnTunEntStatus.$i]"]]];
}
$result=$read();
check(count($result['issues'])===2 && $result['hosts'][0]['level']==='warn','Two groups, no assumed IKE outage');
[$active,$lost]=$result['issues'];
check(count($lost['children'])===38 && !$lost['ack'] && $lost['severity']===1 && $lost['children'][0]['severity']===4,'Missing telemetry grouped without dropping events');
check(count($active['children'])===2 && $active['severity']===2 && $active['ack'],'Group by phase');
check(!isset($result['hosts'][0]['vpn']['index']),'Internal mapping stays on server');
API::$items[]=$ike;
check($read()['hosts'][0]['level']==='crit','Confirmed IKE + all phase 2 down still critical');
API::$items=[$cpu];
check($read()['hosts'][0]['level']==='ok','Lost selectors alone never mark the firewall down');
API::$triggers[3]['items'][]=['key_'=>$cpu['key_']];
check($read()['hosts'][0]['level']==='crit','Mixed dependency is not suppressed');
API::$events[2]['name']='VPN IPsec [Lab] selector [99] data missing';
array_pop(API::$triggers[3]['items']);
check($read()['hosts'][0]['level']==='crit','Different index cannot be reclassified');
API::$items=[$cpu,$port,$loss(48)];
API::$events=API::$triggers=[];
$result=$read();
check(count($result['issues'])===1 && $result['issues'][0]['observed'] && $result['issues'][0]['ack']===null,'One measured critical outage without a native event');
foreach ([1,2] as $n) {
	API::$events[]=['eventid'=>(string)$n,'objectid'=>(string)$n,'name'=>'ISP DOWN · SDPilot · Fiber · SLA','severity'=>4,'clock'=>NOW-2,'acknowledged'=>0];
	API::$triggers[$n]=['hosts'=>[['hostid'=>'1']],'items'=>[['key_'=>$loss(48)['key_']]]];
}
$result=$read();
check(count($result['issues'])===1 && count($result['issues'][0]['children'])===2,'One link with two native events');
API::$events[0]['suppressed']=API::$events[1]['suppressed']=1;
check(!$read()['issues'],'Do not recreate suppressed problems');
echo "SOC + NOC backend OK\n";

$threat=['countries'=>['Costa Rica'],'ips'=>2,'detected'=>1,'blocked'=>1,'reset'=>0,'other'=>0,
	'critical'=>1,'anomaly'=>1,'waf'=>1,'last'=>NOW-1];
$feed=['now'=>NOW,'partial'=>false,'devices'=>['FGT001'=>$threat,'FGT002'=>$threat]];
$serial=['hostid'=>1,'lastvalue'=>'FGT001','lastclock'=>NOW,'state'=>0];
$select=fn($feed,$items,$hosts)=>Modules\ZabbixFgtSocNoc\Includes\Threats::select($feed,$items,$hosts,[],NOW);
$summary=$select($feed,[$serial,['hostid'=>2,'lastvalue'=>'FGT002']+$serial],[1=>true]);
check($summary['ips']===2 && $summary['sites']===1 && $summary['rows'][0]['total']===4,'Only authorized serial');
check(!$select($feed,[$serial,['hostid'=>2]+$serial],[1=>true,2=>true])['rows'],'Exclude ambiguous serial');
check($select(['now'=>NOW-181]+$feed,[$serial],[1=>true])===null,'Expired local snapshot');

$block=['ts'=>NOW-10,'attack'=>'Signature','src'=>'192.0.2.3','country'=>'Test','dst'=>'192.0.2.4','action'=>'dropped','n'=>1];
$feed['devices']['FGT001']['blocks']=[$block,['ts'=>NOW-86401]+$block,['action'=>'detected']+$block];
$feed['devices']['FGT002']['blocks']=[['attack'=>'Private']+$block];
$selected=$select($feed,[$serial,['hostid'=>2,'lastvalue'=>'FGT002']+$serial],[1=>true]);
check(count($selected['signals'])===1 && $selected['signals'][0]['attack']==='Signature','Filter block details by device, action and time');
check(!$select($feed,[$serial,['hostid'=>2]+$serial],[1=>true,2=>true])['signals'],'Exclude ambiguous IP details');
$counter=['itemid'=>5,'key_'=>Series::BLOCKED,'value_type'=>0,'delay'=>'1m'];
foreach ([0=>0,60=>0,100=>120] as $age=>$count) {
    $s=new Series(NOW,NOW-$age);
    $s->remember($counter);
    $s->remember(['itemid'=>7,'key_'=>'ips.detected.crit[fgIpsCritSevDetections.0]']+$counter);
    $s->links([1=>[0,'in'],2=>[0,'in']]);
    $result=$s->result(1,2);
    check($result['ips']['blocked']==$count && !isset($result['ips']['parts']) &&
        $result['lines']['in'][59]===12.0,'Reset only IPS and exclude crossing samples');
}
$signal=['times'=>[NOW-86401,NOW-3,NOW-1,NOW+5],'kind'=>'waf','action'=>'detected','severity'=>'high',
    'extra'=>['httpmethod'=>'GET','secret'=>'never']] + $block;
$feed['devices']['FGT001']['signals']=[$signal,['action'=>'monitor']+$signal,['kind'=>'dns']+$signal];
$selected=$select($feed,[$serial],[1=>true]);
check(count($selected['signals'])===1 && $selected['signals'][0]['times']===[NOW-3,NOW-1] &&
    $selected['signals'][0]['extra']===['httpmethod'=>'GET'],'Only authorized and in-window WAF fields');
