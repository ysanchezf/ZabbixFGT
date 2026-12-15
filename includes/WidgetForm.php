<?php declare(strict_types = 1);

/*
 * Obsernia FortiGate Overview
 * Copyright (C) 2026 Pablo Lisaso — Obsernia
 * https://obsernia.com/
 */

namespace Modules\ObserniaFortiGateOverview\Includes;

use Zabbix\Widgets\CWidgetField;
use Zabbix\Widgets\CWidgetForm;
use Zabbix\Widgets\Fields\CWidgetFieldCheckBox;
use Zabbix\Widgets\Fields\CWidgetFieldMultiSelectHost;
use Zabbix\Widgets\Fields\CWidgetFieldNumericBox;
use Zabbix\Widgets\Fields\CWidgetFieldIntegerBox;
use Zabbix\Widgets\Fields\CWidgetFieldTextBox;
use Zabbix\Widgets\Fields\CWidgetFieldSelect;

use CWidgetsData;
use Zabbix\Widgets\Fields\CWidgetFieldTimePeriod;
use Zabbix\Widgets\Fields\CWidgetFieldMultiSelectGroup;

class WidgetForm extends CWidgetForm {

	public function validate(bool $strict = false): array {
		$errors = parent::validate($strict);
		if ($strict && !$this->getFieldValue('hostids') && !$this->getFieldValue('groupids')) {
			$errors[] = _('Select at least one host or host group.');
		}
		return $errors;
	}

	public function addFields(): self {
		return $this
			->addField((new CWidgetFieldSelect('source_mode', _('Monitoring mode'), [
				0 => _('Automatic'), 1 => 'SNMP Only', 2 => 'IKE + IPsec'
			]))->setDefault(0))
			->addField((new CWidgetFieldTextBox('critical_vpn', _('Critical VPNs (phase 1, CSV)')))->setDefault(''))
			->addField((new CWidgetFieldTextBox('critical_if', _('Critical interfaces (CSV)')))->setDefault(''))
			->addField((new CWidgetFieldSelect('fleet_size', _('Firewalls per page'), [
				25 => '25', 50 => '50', 100 => '100', 250 => '250'
			]))->setDefault(50))
			->addField((new CWidgetFieldIntegerBox('executive', _('Executive PDF (0 off, 1 day, 2 week, 3 month)'), 0, 3))->setDefault(0))
			->addField((new CWidgetFieldTextBox('brand', _('Organization')))->setDefault('ZabbixFGT'))
			->addField((new CWidgetFieldTextBox('logo', _('Logo (local path /images/logo.png)')))->setDefault(''))
			->addField((new CWidgetFieldTextBox('accent', _('Accent color (#RRGGBB)')))->setDefault(''))
			->addField((new CWidgetFieldIntegerBox('min_coverage', _('Minimum coverage (%)'), 1, 100))->setDefault(95))
			->addField((new CWidgetFieldIntegerBox('renew_days', _('Renewal notice (days)'), 1, 365))->setDefault(90))
			->addField(new CWidgetFieldMultiSelectGroup('groupids', _('Host groups')))
			->addField(new CWidgetFieldMultiSelectHost('hostids', _('FortiGate hosts')))
			->addField((new CWidgetFieldTimePeriod('time_period', _('Time period')))
				->setDefault([
					CWidgetField::FOREIGN_REFERENCE_KEY => CWidgetField::createTypedReference(
						CWidgetField::REFERENCE_DASHBOARD, CWidgetsData::DATA_TYPE_TIME_PERIOD
					)
				])
				->setDefaultPeriod(['from' => 'now-1h', 'to' => 'now'])
				->setFlags(CWidgetField::FLAG_NOT_EMPTY | CWidgetField::FLAG_LABEL_ASTERISK))
			->addField((new CWidgetFieldTextBox('wan_regex', _('WAN interface regular expression')))
				->setDefault('(wan|internet|isp|outside|uplink|broadband|sdwan)'))
			->addField((new CWidgetFieldTextBox('expected_down_regex', _('Expected DOWN interface regular expression')))
				->setDefault('^(ssl\\.|quarantine\\.|onboarding\\.|fortilink)$'))
			->addField((new CWidgetFieldIntegerBox('history_hours', _('History period (hours)'), 1, 2160))->setDefault(2160))
			->addField((new CWidgetFieldIntegerBox('stale_minutes', _('Data freshness (minutes, 1-1440)'), 1, 1440))->setDefault(15))
			->addField((new CWidgetFieldCheckBox('enable_auto_rotation', _('Enable automatic firewall rotation')))->setDefault(0))
			->addField((new CWidgetFieldNumericBox('page_display_period', _('Firewall display period (seconds, 0 = off)')))->setDefault(30))

			->addField((new CWidgetFieldCheckBox('show_overview', _('Show overview')))->setDefault(1))
			->addField((new CWidgetFieldCheckBox('show_interface_map', _('Show interface map in overview')))->setDefault(1))
			->addField((new CWidgetFieldCheckBox('show_interfaces', _('Show network interfaces')))->setDefault(1))
			->addField((new CWidgetFieldCheckBox('show_sdwan', _('Show SD-WAN')))->setDefault(1))
			->addField((new CWidgetFieldCheckBox('show_vpn', _('Show VPN')))->setDefault(1))
			->addField((new CWidgetFieldCheckBox('show_ha', _('Show HA cluster')))->setDefault(1))
			->addField((new CWidgetFieldCheckBox('show_sensors', _('Show hardware sensors')))->setDefault(1))
			->addField((new CWidgetFieldCheckBox('show_vdom', _('Show VDOM')))->setDefault(1))
			->addField((new CWidgetFieldCheckBox('show_security', _('Show IPS security counters')))->setDefault(1))

			->addField((new CWidgetFieldNumericBox('cpu_warn', _('CPU warning (%)')))->setDefault(80))
			->addField((new CWidgetFieldNumericBox('cpu_crit', _('CPU critical (%)')))->setDefault(90))
			->addField((new CWidgetFieldNumericBox('memory_warn', _('Memory warning (%)')))->setDefault(80))
			->addField((new CWidgetFieldNumericBox('memory_crit', _('Memory critical (%)')))->setDefault(90))
			->addField((new CWidgetFieldNumericBox('disk_free_warn', _('Disk free warning (%)')))->setDefault(20))
			->addField((new CWidgetFieldNumericBox('disk_free_crit', _('Disk free critical (%)')))->setDefault(10))
			->addField((new CWidgetFieldNumericBox('bandwidth_warn', _('WAN utilization warning (%)')))->setDefault(75))
			->addField((new CWidgetFieldNumericBox('bandwidth_crit', _('WAN utilization critical (%)')))->setDefault(90))
			->addField((new CWidgetFieldNumericBox('latency_warn', _('SD-WAN latency warning (ms)')))->setDefault(100))
			->addField((new CWidgetFieldNumericBox('latency_crit', _('SD-WAN latency critical (ms)')))->setDefault(200))
			->addField((new CWidgetFieldNumericBox('jitter_warn', _('SD-WAN jitter warning (ms)')))->setDefault(20))
			->addField((new CWidgetFieldNumericBox('jitter_crit', _('SD-WAN jitter critical (ms)')))->setDefault(50))
			->addField((new CWidgetFieldNumericBox('loss_warn', _('SD-WAN packet loss warning (%)')))->setDefault(5))
			->addField((new CWidgetFieldNumericBox('loss_crit', _('SD-WAN packet loss critical (%)')))->setDefault(20))
			->addField((new CWidgetFieldNumericBox('temperature_warn', _('Temperature warning (°C)')))->setDefault(60))
			->addField((new CWidgetFieldNumericBox('temperature_crit', _('Temperature critical (°C)')))->setDefault(75));
	}
}
