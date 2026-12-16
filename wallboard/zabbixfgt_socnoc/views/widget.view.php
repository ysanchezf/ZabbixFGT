<?php declare(strict_types=1);

(new CWidgetView($data))
	->addItem((new CDiv())->addClass('zwn'))
	->setVar('socnoc', $data['socnoc'])
	->show();
