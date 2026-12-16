<?php declare(strict_types=1);

namespace Modules\ZabbixFgtSocNoc\Actions;

use CControllerDashboardWidgetView;
use CControllerResponseData;
use Modules\ZabbixFgtSocNoc\Includes\Board;

class WidgetView extends CControllerDashboardWidgetView {
	protected function doAction(): void {
		$now = time();
		try {
			$payload = (new Board($now))->read($this->fields_values);
		}
		catch (\Throwable $e) {
			$payload = ['error'=>'No se pudo consultar la flota. Revise los permisos y la API de Zabbix.'];
		}
		$this->setResponse(new CControllerResponseData([
			'name'=>$this->getInput('name',$this->widget->getDefaultName()),
			'socnoc'=>['now'=>$now]+$payload,
			'user'=>['debug_mode'=>$this->getDebugMode()]
		]));
	}
}
