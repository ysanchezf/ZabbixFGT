<?php declare(strict_types = 1);

namespace Modules\ObserniaFortiGateOverview\Includes;

use API;
use RuntimeException;

final class ProblemService {
	/** Map open events to their hosts, including triggers spanning several hosts. */
	public static function byHost(array $hostids): array {
		$events = API::Problem()->get([
			'output' => ['eventid', 'objectid', 'name', 'severity', 'clock', 'acknowledged', 'suppressed'],
			'hostids' => $hostids,
			'source' => EVENT_SOURCE_TRIGGERS,
			'object' => EVENT_OBJECT_TRIGGER,
			'recent' => false
		]);
		if (!is_array($events)) {
			throw new RuntimeException('Problem data unavailable');
		}
		if (!$events) {
			return [];
		}

		$triggers = API::Trigger()->get([
			'output' => ['triggerid'],
			'triggerids' => array_values(array_unique(array_column($events, 'objectid'))),
			'selectHosts' => ['hostid'],
			'preservekeys' => true
		]);
		$allowed = array_fill_keys($hostids, true);
		$result = [];
		foreach ($events as $event) {
			$triggerid = (string) $event['objectid'];
			if (empty($triggers[$triggerid]['hosts'])) {
				throw new RuntimeException('Incomplete event mapping');
			}
			foreach ($triggers[$triggerid]['hosts'] as $host) {
				$id = $host['hostid'];
				if (isset($allowed[$id])) {
					$result[$id][] = [
						'eventid' => (string) $event['eventid'],
						'triggerid' => $triggerid,
						'name' => $event['name'],
						'severity' => (int) $event['severity'],
						'clock' => (int) $event['clock'],
						'acknowledged' => (bool) $event['acknowledged'],
						'suppressed' => (bool) $event['suppressed']
					];
				}
			}
		}
		foreach ($result as &$rows) {
			usort($rows, static fn(array $a, array $b): int =>
				$b['severity'] <=> $a['severity'] ?: $b['clock'] <=> $a['clock']
			);
		}
		unset($rows);
		return $result;
	}
}
