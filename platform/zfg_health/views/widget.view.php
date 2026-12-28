<?php declare(strict_types=1);

(new CWidgetView($data))
	->addItem((new CDiv())->addClass('zfg-health'))
	->setVar('health', $data['health'])
	->show();
