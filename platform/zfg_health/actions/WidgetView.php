<?php declare(strict_types=1);
namespace Modules\ZfgHealth\Actions;

use API;
use CControllerDashboardWidgetView;
use CControllerResponseData;

class WidgetView extends CControllerDashboardWidgetView {
    private function read(int $now): array {
        $hosts = API::Host()->get(['filter'=>['host'=>'ZFG-PLATFORM'],'monitored_hosts'=>true,'output'=>['hostid']]);
        if (!$hosts) return ['error'=>'ZFG-PLATFORM no está disponible. Revise el equipo y los permisos de lectura.'];
        $id = $hosts[0]['hostid'];
        $keys = ['snmp'=>'zabbix[process,snmp poller,avg,busy]', 'pre'=>'zabbix[process,preprocessing manager,avg,busy]',
            'cache'=>'zabbix[vcache,buffer,pused]','queue'=>'zabbix[queue,1m]','unsupported'=>'zabbix[items_unsupported]',
            'count'=>'zabbix[items]', 'rate'=>'zabbix[wcache,values]'];
        foreach (['cpu','ram','disk','db','snapshot'] as $key) $keys[$key]='zfg.health.'.$key;
        $items=API::Item()->get(['hostids'=>[$id],'filter'=>['key_'=>array_values($keys),'status'=>0],
            'output'=>['itemid','key_','state','lastclock','lastvalue']]);
        $metrics=$lines=$series=[];
        foreach ($items as $item) {
            $field=array_search($item['key_'],$keys,true);
            if ($field===false || $item['state']!=0 || $item['lastclock']<$now-($field==='db'?129600:240)) continue;
            if ($field==='snapshot') $local=json_decode($item['lastvalue'],true);
            else $metrics[$field]=(float)$item['lastvalue'];
            if (in_array($field,['cpu','ram','disk','rate','db'],true)) $lines[$field]=$item['itemid'];
        }
        if (!isset($local['ts']) || abs($now-$local['ts'])>240) return ['error'=>'Sin muestra local reciente. Revise zfg-health.timer y el envío a ZFG-PLATFORM.'];
        foreach ($lines as $field=>$itemid) {
            $db=$field==='db';
            $period=$db?14*86400:(in_array($field,['cpu','ram'],true)?86400:3600);
            $bucket=$db?86400:60;
            $rows=API::History()->get(['history'=>0,'itemids'=>[$itemid],'output'=>['clock','value'],
                'time_from'=>$now-$period,'sortfield'=>'clock','sortorder'=>'DESC','limit'=>$db?60:1500]);
            foreach ($rows as $r) {
                $index=(int)floor(($now-$r['clock'])/$bucket);
                $series[$field][$index]??=(float)$r['value'];
            }
        }
        $problems=API::Problem()->get(['hostids'=>[$id],'source'=>0,'object'=>0,
            'output'=>['name','severity','clock'],'limit'=>100]);
        usort($problems,static fn($a,$b)=>$b['severity']<=>$a['severity']);
        $delivery=null;
        try {
            $types=API::MediaType()->get(['filter'=>['name'=>'MS Teams Workflow'],'output'=>['mediatypeid']]);
            if ($types) {
                $alerts=API::Alert()->get(['hostids'=>[$id],'mediatypeids'=>[$types[0]['mediatypeid']],
                    'output'=>['clock','status'],'sortfield'=>'alertid','sortorder'=>'DESC','limit'=>1]);
                if ($alerts) $delivery=['clock'=>(int)$alerts[0]['clock'],'status'=>(int)$alerts[0]['status']];
            }
        } catch (\Throwable $e) {}
        return compact('local','metrics','series','problems','delivery');
    }

    protected function doAction(): void {
        $now=time();
        try { $data=$this->read($now); }
        catch (\Throwable $e) { $data=['error'=>'No se pudo leer la plataforma. Revise los permisos y la API.']; }
        $this->setResponse(new CControllerResponseData(['name'=>$this->getInput('name',$this->widget->getDefaultName()),
            'health'=>['now'=>$now]+$data,'user'=>['debug_mode'=>$this->getDebugMode()]]));
    }
}
