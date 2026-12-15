<?php declare(strict_types=1);

namespace Modules\ZabbixFgtSecurity\Includes;

use Zabbix\Widgets\CWidgetForm;
use Zabbix\Widgets\Fields\{CWidgetFieldMultiSelectGroup, CWidgetFieldMultiSelectHost, CWidgetFieldSelect, CWidgetFieldCheckBox};

class WidgetForm extends CWidgetForm {
	public function addFields(): self {
		$es = str_starts_with(\CWebUser::$data['lang'] ?? '', 'es');
		return $this
			->addField(new CWidgetFieldMultiSelectGroup('groupids', _('Host groups')))
			->addField(new CWidgetFieldMultiSelectHost('hostids', _('Hosts')))
			->addField((new CWidgetFieldSelect('days', _('Period'), [1=>'24 h', 7=>'7 d', 30=>'30 d', 90=>'90 d']))->setDefault(7))
			->addField((new CWidgetFieldSelect('locale', _('Language'), [0=>'Auto', 1=>'Español', 2=>'English']))->setDefault(0))
			->addField((new CWidgetFieldCheckBox('comparable', $es
				? 'Verifiqué que bloqueadas es un subconjunto de detectadas en el mismo VDOM'
				: 'I verified blocked is a subset of detected in the same VDOM'))->setDefault(0));
	}

	public function validate(bool $strict = false): array {
		$errors = parent::validate($strict);
		if ($strict && !$this->getFieldValue('hostids') && !$this->getFieldValue('groupids')) {
			$errors[] = _('Select at least one host or host group.');
		}
		return $errors;
	}
}
