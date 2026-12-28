<?php declare(strict_types=1);
namespace Modules\ZabbixFgtSocNoc\Includes;

use API;

final class Threats {
	private const FILE='/var/lib/zfg-threats-public/summary.json';
	private const KEYS=['ips','blocked','detected','reset','other','anomaly','waf','critical'];

	public static function read(array $hosts,array $config,int $now): ?array {
		try {
			if (!@is_readable(self::FILE)) return null;
			$raw=@file_get_contents(self::FILE,false,null,0,4194305);
			if (!$raw || strlen($raw)>4194304) return null;
			$snapshot=json_decode($raw,true,8,JSON_THROW_ON_ERROR);
			$items=API::Item()->get(['hostids'=>array_keys($hosts),
				'filter'=>['status'=>0,'key_'=>['system.hw.serialnumber']],
				'output'=>['hostid','lastvalue','state','lastclock']]);
			return self::select($snapshot,$items,$hosts,$config,$now);
		}
		catch (\Throwable $e) { return null; }
	}

	public static function select(array $data,array $items,array $hosts,array $config,int $now): ?array {
		if (!is_array($data['devices']??null) || !isset($data['now']) ||
				$data['now']<$now-180 || $data['now']>$now+60) return null;
		$signals=$owners=$countries=$sites=$rows=[];
		$sum=array_fill_keys(self::KEYS,0);
		foreach ($items as $item) {
			$id=$item['hostid'];
			$serial=strtoupper(trim($item['lastvalue']));
			if (isset($hosts[$id]) && !$item['state'] && $item['lastclock']>0 &&
					preg_match('/^[A-Z0-9_-]{6,64}$/D',$serial)) $owners[$serial][$id]=true;
		}
		$mapped=0;
		foreach ($owners as $serial=>$ids) {
			if (count($ids)!==1) continue;
			$mapped++;
			$id=array_key_first($ids);
			$r=$data['devices'][$serial]??null;
			if (!$r) continue;
			$site=trim($config[$id]['site']??'');
			$sites[$site!==''?'site:'.$site:'host:'.$id]=true;
			foreach (self::KEYS as $k) $sum[$k]+=(int)$r[$k];
			foreach ($r['countries'] as $country) $countries[$country]=true;
			foreach ($r['signals']??$r['blocks']??[] as $b) {
				$kind=$b['kind']??'ips';
				if (!in_array($kind,['ips','anomaly','waf'],true) ||
						!in_array($b['action'],['blocked','dropped','deny','detected'],true) ||
						(!isset($b['kind']) && $b['action']==='detected')) continue;
				$times=array_values(array_filter($b['times']??[$b['ts']],
					fn($ts)=>is_int($ts) && $ts>$now-86400 && $ts<=$now));
				if (!$times) continue;
				$signals[]=['id'=>(string)$id,'site'=>$site,'times'=>$times,'kind'=>$kind,
					'severity'=>$b['severity']??'unknown','attack'=>$b['attack'],'src'=>$b['src'],
					'country'=>$b['country'],'dst'=>$b['dst'],'action'=>$b['action'],
					'extra'=>array_intersect_key($b['extra']??[],array_flip(['signature','proto','dstport',
						'policyid','profile','threshold','rate','hostname','httpmethod','path']))];
			}
			$rows[]=['id'=>(string)$id,'site'=>$site,'last'=>(int)$r['last'],
				'total'=>$r['ips']+$r['waf']+$r['anomaly']]+array_intersect_key($r,$sum);
		}
		usort($rows,fn($a,$b)=>$b['critical']<=>$a['critical'] ?: $b['total']<=>$a['total']);
		return $sum+['signals'=>$signals,'countries'=>count($countries),'sites'=>count($sites),'rows'=>$rows,
			'mapped'=>$mapped,'partial'=>$data['partial'] || $mapped<count($hosts),'time'=>$data['now']];
	}
}
