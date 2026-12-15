<?php declare(strict_types=1);

(new CWidgetView($data))
	->addItem((new CDiv())->addClass('zfs-root'))
	->setVar('security', $data['security'])
	->show();
