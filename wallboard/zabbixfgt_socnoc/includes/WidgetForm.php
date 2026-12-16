<?php declare(strict_types=1);

namespace Modules\ZabbixFgtSocNoc\Includes;

use Zabbix\Widgets\CWidgetForm;
use Zabbix\Widgets\Fields\{CWidgetFieldMultiSelectHost,CWidgetFieldMultiSelectGroup,CWidgetFieldIntegerBox};

class WidgetForm extends CWidgetForm {
	public function addFields(): self {
		return $this
			->addField(new CWidgetFieldMultiSelectGroup('groupids', _('Host groups')))
			->addField(new CWidgetFieldMultiSelectHost('hostids', _('Hosts')))
			->addField((new CWidgetFieldIntegerBox('stale', 'Lectura vencida después de (min)', 2, 60))->setDefault(15));
	}

	public function validate(bool $strict=false): array {
		$errors = parent::validate($strict);
		if ($strict && !$this->getFieldValue('groupids') && !$this->getFieldValue('hostids')) {
			$errors[] = 'Seleccione al menos un equipo o grupo de FortiGate.';
		}
		return $errors;
	}
}
