<?php
class CControllerDashboardWidgetView {}
class API {
    static $allowed=false;
    static function __callStatic($name,$args){
        return new class($name) {
            function __construct(private string $name){}
            function get($options){
                switch($this->name){
                    case 'Host':
                        if ($options['filter']['host']!=='ZFG-PLATFORM') throw new Exception();
                        return API::$allowed?[['hostid'=>'99']]:[];
                    case 'Item':
                        if ($options['hostids']!==['99']) throw new Exception();
                        return [['key_'=>'zfg.health.snapshot','state'=>'0','lastclock'=>1000,
                            'lastvalue'=>'{"ts":1000,"cpu":5}'],
                            ['itemid'=>'1','key_'=>'zfg.health.cpu','state'=>0,'lastclock'=>1000,'lastvalue'=>'5']];
                    case 'History':
                        return [['clock'=>999,'value'=>'5']];
                    case 'Problem':
                        return [['severity'=>2],['severity'=>4]];
                    case 'MediaType':
                        throw new Exception('No access');
                }
                throw new Exception('Unexpected call');
            }
        };
    }
}
require __DIR__.'/zfg_health/actions/WidgetView.php';
$widget=new Modules\ZfgHealth\Actions\WidgetView();
$method=new ReflectionMethod($widget,'read');
if (!isset($method->invoke($widget,1000)['error'])) exit(1);
API::$allowed=true;
$data=$method->invoke($widget,1000);
if ($data['delivery']!==null || $data['series']['cpu'][0]!==5.0 || $data['problems'][0]['severity']!==4) exit(1);
if (!isset($method->invoke($widget,1500)['error'])) exit(1);
echo "Permissions, ordering and stale data OK\n";
