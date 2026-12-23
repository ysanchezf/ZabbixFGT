#!/bin/bash
# Diagnóstico local. Solo escribe en salida estándar. No consulta APIs ni bases de datos.
export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin
exec 2>/dev/null
echo '=== Plataforma ==='
date -Is
cat /etc/rocky-release
uname -rm
echo "CPU $(nproc)"
uptime
free -h
for d in / /var /var/log /var/lib/mysql /var/lib/pgsql; do
 [ -d "$d" ] && echo "$d $(df -h --output=size,avail,pcent "$d"|tail -1) total libre uso"
done
echo '=== Hora ==='
timedatectl show -p Timezone -p NTPSynchronized -p NTP
chronyc tracking |grep -E '^(Stratum|System time|Last offset|Root dispersion|Leap status)'
chronyc -n sources |awk '/^[\^=#]/{print $1,"stratum",$3,"reach",$5,"LastRx",$6}'
echo '=== Paquetes ==='
rpm -qa --qf '%{NAME} %{VERSION}-%{RELEASE}\n' |grep -E '^(zabbix|php |php-fpm |php-snmp |net-snmp|mysql-server |mariadb-server |postgresql[0-9]*-server |rsyslog |httpd |nginx )'|sort
echo '=== Servicios instalados ==='
for s in zabbix-server zabbix-proxy zabbix-agent zabbix-agent2 httpd nginx php-fpm mysqld mariadb postgresql chronyd rsyslog firewalld; do
 [ "$(systemctl show "$s" -p LoadState --value)" = loaded ] || continue
 echo "$s $(systemctl is-active "$s") $(systemctl is-enabled "$s") reinicios=$(systemctl show "$s" -p NRestarts --value)"
done
echo '=== Configuracion explicita, puede haber otros Include ==='
for f in /etc/zabbix/zabbix_{server,proxy}.conf /etc/zabbix/zabbix_{server,proxy}.conf.d/*.conf; do
 [ -r "$f" ] || continue
 echo "${f##*/}"
 grep -E '^[[:space:]]*(StartPollers|StartSNMPPollers|StartPollersUnreachable|StartPreprocessors|StartTrappers|Timeout|UnreachablePeriod|UnreachableDelay|UnavailableDelay|MaxConcurrentChecksPerPoller|CacheSize|HistoryCacheSize|ValueCacheSize|HistoryIndexCacheSize|TrendCacheSize|ListenPort|ConfigFrequency|LogType)=[a-zA-Z0-9]+[[:space:]]*$' "$f"
done
ps -eo args |grep -Ec 'zabbix_(server|proxy): snmp poller #[0-9]'|sed 's/^/Procesos SNMP: /'
echo '=== PHP CLI y limites declarados en pools ==='
php -v|head -1
php -m|grep -Ei '^(bcmath|mbstring|gd|xml|xmlreader|xmlwriter|mysqli|pgsql|curl|sockets|openssl|session|ctype|json)$'
grep -hE '^[[:space:]]*(php_(admin_)?value\[)?(memory_limit|max_execution_time|max_input_time|post_max_size|upload_max_filesize|max_input_vars|pm.max_children)\]?[[:space:]]*=' /etc/php.ini /etc/php-fpm.d/*.conf /etc/php.d/*.ini|cut -d';' -f1
echo '=== Modulos ZabbixFGT ==='
python3 -I -B - <<'PY'
import pathlib,json,re
P=pathlib.Path
for d in ('/usr/share/zabbix/ui/modules','/usr/share/zabbix/modules'):
 if not P(d).is_dir():continue
 print(d)
 for f in P(d).glob('*/manifest.json'):
  try:
   m=json.loads(f.read_text())
   if not re.search('fortigate|zabbixfgt',str(m.get('id','')),re.I):continue
   missing=[x for x in ['Widget.php','actions/WidgetView.php','views/widget.view.php'] if not (f.parent/x).is_file()]
   for k,files in m.get('assets',{}).items():
    for x in files:
     if not (f.parent/'assets'/k/x).is_file():missing.append('asset')
   print(f.parent.name,m['id'],m.get('version'), 'faltantes',missing)
  except Exception:print('Revisar manifest',f.parent.name)
PY
echo '=== Seguridad y puertos TCP locales ==='
getenforce
ss -lntH|awk '{n=split($4,a,":");if(a[n]~/^(80|443|10050|10051|10514|514|6514)$/) print "LISTEN",a[n]}'|sort -u
nstat -asz |grep -E '^Udp(InErrors|RcvbufErrors|SndbufErrors)'
echo '=== Resumen ultimas 20000 lineas por archivo ==='
for f in /var/log/zabbix/zabbix_{server,proxy}.log /var/log/php-fpm/{error,www-error}.log /var/log/httpd/error_log /var/log/nginx/error.log; do
 [ -r "$f" ] || continue
 echo "$f"
 tail -n 20000 "$f"|awk '{s=tolower($0);a+=s~/temporarily disabling snmp/;b+=s~/became not supported/;c+=s~/vpn.tunnel.*became not supported/;d+=s~/cannot evaluate/;e+=s~/slow query|cache is full|out of memory|overloaded/;f+=s~/fatal error|allowed memory size|max_children|execution time/}END{print "SNMP_off",a,"unsupported",b,"VPN_unsupported",c,"evaluacion",d,"BD_cache",e,"PHP",f}'
done
echo '=== FortiAnalyzer opcional ==='
command -v zabbix_sender || echo 'zabbix_sender ausente'
f=/var/log/fortianalyzer/fortigate.log
if [ -r "$f" ]; then
 stat -c 'bytes=%s modificado=%y' "$f"
 tail -n 5000 "$f"|awk '{a+=$0~/(^| )type="?utm"?([ ]|$)/;b+=$0~/(^| )subtype="?ips"?([ ]|$)/}END{print "muestra",NR,"UTM",a,"IPS",b}'
else echo 'Sin archivo accesible en ruta prevista'; fi
echo '=== Fin ==='
