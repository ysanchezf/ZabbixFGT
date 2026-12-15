<?php declare(strict_types=1);

namespace Modules\ZabbixFgtSecurity\Actions;

use API;
use CControllerDashboardWidgetView;
use CControllerResponseData;
use Modules\ZabbixFgtSecurity\Includes\{Events, Rates, Catalog};

class WidgetView extends CControllerDashboardWidgetView {
	protected function init(): void {
		parent::init();
		$this->addValidationRules(['security_days'=>'in 1,7,30,90']);
	}

	protected function doAction(): void {
		$f = $this->fields_values;
		$days = (int)$this->getInput('security_days', $f['days'] ?? 7);
		$locale = (int)($f['locale'] ?? 0);
		$es = $locale===1 || (!$locale && str_starts_with(\CWebUser::$data['lang'] ?? '', 'es'));
		$data = ['days'=>$days,'es'=>$es,'comparable'=>!empty($f['comparable']),'now'=>time()];
		try {
			$data += $this->load($f, $days, $data['now']);
		}
		catch (\Throwable $e) {
			$data['failed'] = true;
		}
		$this->setResponse(new CControllerResponseData([
			'name'=>$this->getInput('name', $this->widget->getDefaultName()),
			'security'=>$data, 'user'=>['debug_mode'=>$this->getDebugMode()]
		]));
	}

	private function load(array $f, int $days, int $now): array {
		$hosts = [];
		foreach (['hostids','groupids'] as $scope) {
			if (empty($f[$scope])) continue;
			$rows = API::Host()->get([$scope=>$f[$scope], 'output'=>['hostid','name'],
				'selectInventory'=>['site_city'],'monitored_hosts'=>true, 'limit'=>251]);
			foreach ($rows as $r) {
				$id = $r['hostid'];
				$hosts[$id] = ['id'=>(string)$id, 'name'=>$r['name'], 'site'=>$r['inventory']['site_city'] ?? '',
					'totals'=>[], 'bins'=>[], 'coverage'=>[], 'sources'=>[]];
			}
		}
		if (!$hosts || count($hosts)>250) return ['scope'=>count($hosts)];
		$items = API::Item()->get(['hostids'=>array_keys($hosts), 'monitored'=>true,
			'filter'=>['key_'=>array_keys(Rates::KEYS + Events::KEYS)],
			'output'=>['itemid','key_','hostid','value_type','lastclock','lastvalue','delay']]);
		$rates = new Rates($now,$days);
		$rates->read($hosts, $items);
		$logs = [];
		foreach ($items as $i) {
			if (!isset($hosts[$i['hostid']],Events::KEYS[$i['key_']]) || (int)$i['value_type']!==4) continue;
			$source = Events::KEYS[$i['key_']];
			$logs[$i['itemid']] = [(string)$i['hostid'],$source];
			$hosts[$i['hostid']]['sources'][] = $source;
		}
		$start = $now-$days*86400;
		$truncated = false;
		$parser = new Events();
		if ($logs) {
			// Bound peak memory even for unusually large TEXT rows. Do not page through a tied second.
			$until = $now;
			for ($n=0;$n<10 && $until>=$start;$n++) {
				$rows = API::History()->get(['itemids'=>array_keys($logs),'history'=>4,
					'output'=>['itemid','clock','value'],'sortfield'=>'clock','sortorder'=>'DESC',
					'time_from'=>$start,'time_till'=>$until,'limit'=>201]);
				if (!is_array($rows)) throw new \RuntimeException();
				$more = count($rows)>200;
				$cut = $more ? (int)array_pop($rows)['clock'] : $start-1;
				if ($more && (int)$rows[0]['clock']===$cut) {
					// A burst exceeds one page within a second. Keep the page and declare truncation.
					$cut--;
					$truncated = true;
				}
				foreach ($rows as $r) {
					if ((int)$r['clock']<=$cut || !isset($logs[$r['itemid']])) continue;
					[$id,$source] = $logs[$r['itemid']];
					$parser->accept($id,$source,$r['value'],(int)$r['clock'],$start,$now);
				}
				if (!$more || $truncated) break;
				if ($cut===$until || $n===9) {
					$truncated = true;
					break;
				}
				$until = $cut;
			}
		}
		$events = $parser->rows();
		try {
			$intel = Catalog::load($events,$now);
		}
		catch (\Throwable $e) {
			// Optional intelligence must never prevent SNMP rendering.
			$intel = [];
		}
		return ['hosts'=>array_values($hosts),'events'=>$events,'truncated'=>$truncated,
			'invalid'=>$parser->invalid,'partial'=>$rates->partial,'intel'=>$intel];
	}
}
