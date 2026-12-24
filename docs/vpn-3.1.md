# Alertas IPsec en Zabbix 8.0

Actualiza el widget primero para revisar el impacto antes de cambiar reglas. La pantalla SOC + NOC 1.1.0 consolida únicamente los eventos de un solo equipo y un solo ítem `vpn.tunnel.status[fgVpnTunEntStatus.índice]` cuyo índice coincide con el nombre original `VPN IPsec [...] selector [...] data missing` o `is down`. Los eventos personalizados, mixtos o de otros tipos siguen su clasificación original.

- Por equipo se muestra un grupo informativo para falta de datos o eventos sin una lectura inactiva vigente. Al abrirlo se conservan enlaces, gravedad original y reconocimiento de cada evento. No se modifica ningún evento mediante la API.
- Las fases 2 inactivas con datos vigentes se agrupan por fase 1 y VDOM configurado. Sin asociación quedan en un aviso separado. La gravedad visual de un selector se limita a aviso salvo que haya IKE explícitamente abajo y todos los selectores del grupo observados abajo. Si varias fases comparten nombre entre VDOM, una lectura IKE sin ámbito no confirma la caída.
- Los totales del panel cuentan grupos y problemas individuales. Un grupo queda pendiente de reconocimiento mientras quede algún evento sin reconocer. Monitorización → Problemas y el widget Enterprise mantienen los eventos de Zabbix. La ausencia de cobertura de selectores puede ocultar el estado real de una VPN. Comprueba el inventario antes de inferir disponibilidad.

## Actualizar el widget de Rocky Linux

El siguiente bloque requiere root, curl, unzip y el módulo anterior instalado. Crea una copia privada y valida el ZIP antes del cambio. Durante el reemplazo puede fallar un refresco. Repite en cada frontend.

```bash
(
 set -e
 d=/usr/share/zabbix/ui/modules
 n=zabbixfgt_socnoc
 test -f "$d/$n/manifest.json"
 b=$(mktemp -d /root/zfg-vpn.XXXXXXXX)
 cd "$b"
 echo "Respaldo en $b"
 curl -fL --retry 3 -o soc.zip https://raw.githubusercontent.com/ysanchezf/ZabbixFGT/main/dist/ZabbixFGT-SOC-NOC-1.1.0.zip
 echo 'bc8e1f79f6c52e1e1efefa48bdc5452dcd3b8d982b7714bb840dd2deacddd8b8  soc.zip' | sha256sum -c -
 unzip -q soc.zip
 test -s "$n/includes/Board.php"
 chmod -R u=rwX,go=rX "$n"
 cp -a "$d/$n" anterior
 cp -a "$n/." "$d/$n/"
 restorecon -RF "$d/$n"
)
```

Escanea el directorio de módulos, verifica la versión y recarga sin caché. Si necesitas volver al widget anterior, copia el contenido de `anterior/` sobre el directorio del módulo, ejecuta restorecon y vuelve a escanear. Si tu PHP-FPM no comprueba cambios en disco, recarga su servicio en la ventana de mantenimiento.

## Actualizar la plantilla existente

1. Exporta la plantilla actual y respalda la BD. Si una plantilla es compartida, importarla afecta a todos sus equipos. Para probar sin afectar producción, usa una instancia de ensayo. Comprueba el resumen de cambios antes de confirmar.
2. En Recopilación de datos → Plantillas → Importar actualiza solo la variante vinculada, [Standalone](../templates/ZabbixFGT-Enterprise-SNMP-Standalone.json) o [Migration](../templates/ZabbixFGT-Enterprise-SNMP-Migration.json). Activa crear y actualizar, deja desactivado eliminar ausentes. Mantén los vínculos e inventarios. Para Advanced y la oficial consulta primero [migración](migracion-advanced.md).
3. Las reglas de selectores, asociación y grupos conservan los objetos perdidos y los deshabilitan tras 1 h de pérdida reconocida por descubrimiento. Una respuesta vacía o con filas inválidas se rechaza en el descubrimiento. Un walk que omita filas completas puede parecer válido. Revisa el aviso de reducción de inventario. Las demás reglas conservan sus plazos. Un nuevo descubrimiento válido puede reactivar recursos deshabilitados por LLD.
4. En un equipo que mantiene VPN permanentes define `{$ZFG.VPN.EXPECTED}` en `1`. Con `{$ZFG.VPN.NODATA}` en `15m` se genera un aviso de inventario vacío o sin muestras válidas. La ventana de ausencia de datos no sustituye el control de la interfaz SNMP. Conserva el valor 0 en equipos donde es normal que la tabla esté vacía.
5. Ejecuta `vpn.tunnel.walk` y verifica en Últimos datos `IPsec · fases observadas` y los ítems `IPsec [nombre] · actividad de selectores`. Espera el descubrimiento y varias lecturas. Las nuevas claves son estables al cambiar el índice. 1 indica al menos un selector activo, 0 todos los observados inactivos y 2 grupo ausente en una tabla procesada. El servidor agrupa por nombre de fase 1 dentro del host. Para nombres iguales en diferentes VDOM usa hosts separados por contexto SNMP antes de activar avisos permanentes.
6. Activa `{$ZFG.VPN.ALWAYS.UP:"NOMBRE_REAL_FASE_1"}` en `1` para cada VPN que deba permanecer activa. Usa el nombre de fase 1 observado, que puede diferir del nombre del selector. Deja el valor general en 0 para evitar alarmas por inactividad esperada. El aviso nuevo exige tres muestras o más en cinco minutos, todas a cero, y una lectura en los últimos dos minutos. Se despeja al dejar de cumplirse la condición, incluso por pérdida de datos. Un cierre no prueba que volvió la conectividad. Verifica actividad, inventario e IKE por separado.

## Retirar los avisos antiguos sin perder cobertura

La importación no borra prototipos locales. La macro de compatibilidad `{$ZFG.VPN.MONITOR}` vale 1 y puede reactivar la evaluación de expresiones heredadas que indicaban UNKNOWN. Revisa las macros de host y sus contextos, que pueden tener precedencia.

Después de verificar el reemplazo en el equipo piloto, identifica la regla antigua y sus prototipos `data missing` e `is down`. Si los dos solo vigilan selectores y la nueva cobertura es suficiente, cambia Discover a No en esos prototipos. Mantén el descubrimiento de ítems habilitado. Si son heredados, comprueba el alcance antes de modificar la plantilla de origen. Conserva los avisos individuales de selectores críticos que requieran vigilancia independiente. Evita deshabilitar todos mediante una macro global.

Ejecuta el maestro, espera el siguiente descubrimiento válido y revisa el estado y el plazo de los disparadores perdidos. Create enabled solo controla nuevas instancias. Para eventos anteriores verifica el estado real antes de resolverlos por los mecanismos normales de Zabbix. No se garantiza el cierre de eventos con expresiones de recuperación antiguas. No modifiques MariaDB. Si el nuevo grupo carece de muestras, mantén la cobertura anterior e investiga el maestro y su preprocesamiento.
