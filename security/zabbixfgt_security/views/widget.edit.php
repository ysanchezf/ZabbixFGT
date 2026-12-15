<?php declare(strict_types=1);

$f = $data['fields'];
(new CWidgetFormView($data))
	->addField(new CWidgetFieldMultiSelectGroupView($f['groupids']))
	->addField(new CWidgetFieldMultiSelectHostView($f['hostids']))
	->addField(new CWidgetFieldSelectView($f['days']))
	->addField(new CWidgetFieldSelectView($f['locale']))
	->addField(new CWidgetFieldCheckBoxView($f['comparable']))
	->show();
