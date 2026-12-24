# ZabbixFGT · Centro de operaciones SOC + NOC 1.1.0

Widget para una pantalla de operaciones en Zabbix 8.0. La captura corresponde al módulo en modo quiosco, con 50 equipos simulados en un laboratorio. El paquete consulta los equipos seleccionados con los permisos de la sesión.

![Vista de laboratorio con 50 equipos y tres problemas](socnoc.png)

Para actualizar desde 1.0.0 y conocer los criterios de agrupación, consulta la [guía VPN](vpn-3.1.md).

## Instalación en Rocky Linux 10

Este ZIP contiene el módulo completo. Puede convivir con Enterprise y Security. Conserva las plantillas actuales, bien **Enterprise SNMP Standalone** o bien **FortiGate by SNMP con Advanced**. Evita vincular ambas alternativas a un mismo equipo porque comparten claves. No necesita token, acceso directo a los cortafuegos ni cambios en la base de datos.

En el servidor del frontend con `/usr/share/zabbix/ui/modules`, ejecuta como root el bloque completo. Requiere `curl`, `unzip` y `restorecon`. La descarga se guarda en un directorio privado bajo `/root`. El instalador se detiene si el destino ya existe y conserva SELinux en modo enforcing.

```bash
(
  set -e
  base=/usr/share/zabbix/ui/modules
  nombre=zabbixfgt_socnoc
  zip=ZabbixFGT-SOC-NOC-1.1.0.zip
  test -d "$base"
  if [ -e "$base/$nombre" ]; then echo 'El módulo ya existe. Se conserva sin cambios.'; exit 1; fi
  cd "$(mktemp -d /root/socnoc.XXXXXXXX)"
  curl -fL --retry 3 -o "$zip" "https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/dist/$zip"
  echo "bc8e1f79f6c52e1e1efefa48bdc5452dcd3b8d982b7714bb840dd2deacddd8b8  $zip" | sha256sum -c -
  unzip -q "$zip"
  chmod -R u=rwX,go=rX "$nombre"
  mv -Tn "$nombre" "$base/$nombre"
  restorecon -RF "$base/$nombre"
  ls -l "$base/$nombre/manifest.json"
)
```

1. Abre **Administración → General → Módulos**. Pulsa **Escanear directorio** y habilita **ZabbixFGT · Centro de operaciones SOC + NOC**. Si hay varios frontends, instala el ZIP en todos antes de habilitarlo.
2. Crea una página dedicada en el dashboard. Añade el widget, desmarca **Mostrar cabecera** y selecciona el grupo que contenga tus FortiGate. También puedes elegir equipos individuales. El widget combina ambas listas sin duplicados. Incluye únicamente equipos monitorizados y visibles para la cuenta que usará la pantalla.
3. Conserva el intervalo predeterminado de **30 s** y el umbral de lectura vencida de **15 min** o ajústalo entre 2 y 60 min. Estira el widget al ancho completo de **72 columnas**. La altura por defecto es de 15 filas para Full HD. Para 1366 × 768 puedes reducirla a 10 filas.
4. Guarda el dashboard, vuelve a abrirlo y activa el modo quiosco de Zabbix y la pantalla completa del navegador. Si no aparece el widget, comprueba el rol del usuario, sus permisos sobre el grupo y recarga la página sin caché.

Para retirar la vista, elimina el widget del dashboard y deshabilita solo este módulo. Los equipos, datos históricos y reglas permanecen en Zabbix.

## Interpretación

- **FortiGate** muestra 50 celdas por página hasta 250 equipos. Los totales incluyen todas las páginas. La posición depende del orden natural del nombre y del ID. No cambia con la gravedad. Sitúa el puntero sobre un número para ver el nombre o pulsa la celda para abrir el detalle. Una M indica mantenimiento.
- **Estado** usa rojo para gravedad alta o desastre, SNMP expresamente no disponible o todas las WAN evaluadas caídas. Amarillo indica advertencia, gravedad media, una WAN caída, VPN confirmada abajo o un clúster desincronizado. Si faltan lecturas recientes de CPU, memoria, sesiones y uptime, la celda queda gris salvo que exista una alarma de prioridad superior. El pie resume la frescura de estos ítems. El reloj sigue la hora del servidor en la zona horaria del navegador.
- **Problemas** incluye eventos abiertos de triggers sin supresión. Muestra primero los de mayor gravedad y, a igual gravedad, los pendientes de reconocimiento. Pulsa el indicador para ver la lista completa. Cada evento enlaza con Zabbix. Los avisos calculados por el panel no generan eventos, por lo que el número de celdas en alerta puede diferir del de problemas abiertos.
- **HA** reconoce el modo individual (1), activo-activo (2) o activo-pasivo (3) mediante `ha.mode[fgHaSystemMode.0]`. Se admiten hasta 26 h para el modo por el intervalo de descarte de valores sin cambios de la plantilla oficial. Solo 2 y 3 activan la evaluación de sincronización. El modo individual muestra **Individual · HA no aplica**. Un modo ausente, inválido o vencido queda como **Sin información**. Ninguno de estos casos genera aviso por sí solo. Los eventos basados exclusivamente en claves HA reconocidas quedan fuera del panel para equipos sin clúster confirmado. El detalle informa cuántos se omitieron. Se mantienen los eventos mixtos y los demás fallos. El módulo no reconoce, cierra ni cambia los triggers de Zabbix.
- **WAN** combina interfaces por nombre, miembros SD-WAN y las macros de host `{$FGT.WAN}`, `{$FGT.WAN.*}` y `{$FGT.EXCLUDE}`. Excluye puertos administrativamente apagados. Una alternativa disponible no confirma que haya recibido el tráfico. La gráfica promedia cada interfaz por minuto y suma las lecturas disponibles. Muestra huecos y señala cobertura parcial si faltan muestras.
- **VPN** agrupa selectores por equipo, VDOM configurado y fase 1. Lee `zfg.vpn.phase[índice]` o la asociación del host `{$FGT.VPN.PHASE1:"selector"}` y, si corresponde, `{$FGT.VPN.VDOM:"índice"}`. Una fase 2 activa sin contradicción de IKE permite contar el grupo como operativo. Para confirmar caída se exige una lectura IKE reciente e inequívoca en 0 y todas las fases 2 observadas abajo. Sin IKE, un grupo sin selectores activos queda pendiente. Los selectores sin asociación se indican aparte. Los problemas de triggers de fase 2 se siguen mostrando como eventos de Zabbix.
- **IPS** usa los eventos de `zfg.security.syslog` y `zfg.security.faz` de la última hora cuando existen. Separa bloqueos, detecciones y reset con el lector de [Security](security.md). Se marcan muestras parciales si faltan fuentes configuradas, hay registros inválidos o se alcanza el límite de lectura de hasta 2.000 registros. Una fuente configurada no garantiza recepción continua. Sin eventos utilizables, estima los bloqueos y la distribución por gravedad integrando las tasas SNMP sobre los intervalos observados. El símbolo ≈ identifica estimaciones. Una raya indica ausencia de datos. Los dos métodos se presentan por separado para evitar contar dos veces.
- **Diagnóstico**. Si faltan métricas, revisa Últimos datos, los maestros y las reglas de descubrimiento. La vista no reactiva ítems ni sustituye la recolección. Para instalaciones grandes, revisa el tiempo de carga y el consumo del frontend con tu selección y aumenta el intervalo si es necesario.

## Construcción

Ejecuta `python3 scripts/socnoc_package.py` para generar el ZIP y su SHA-256. El empaquetador incluye los lectores compartidos SiteConfig y Events dentro del espacio de nombres del widget. Instala el ZIP generado, ya que la carpeta fuente sola carece de esos dos lectores. Se verifican con `sh scripts/check.sh` y `python3 tests/socnoc_browser.py` con Playwright y Chromium instalados.
