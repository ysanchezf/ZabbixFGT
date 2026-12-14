<?php declare(strict_types = 1);

/*
 * Obsernia FortiGate Overview
 * Copyright (C) 2026 Pablo Lisaso — Obsernia
 * https://obsernia.com/
 */

/** @var CView $this */
/** @var array $data */

(new CWidgetView($data))
	->addItem((new CDiv())->addClass('obsernia-fortigate-root'))
	->setVar('fortigate', $data['payload'])
	->show();
