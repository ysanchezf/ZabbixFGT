/* Interface labels. Keep inventory, names and Zabbix event text verbatim. */
class ZabbixFgtI18n {
	static language() {
		try {
			const selected = localStorage.getItem('zabbixfgt.locale');
			if (['en', 'pt'].includes(selected)) return selected;
		} catch {}
		return 'es';
	}
	static words = new Map(
		`F2 inactivas · IKE caídas|Inactive F2 · IKE outages|F2 inativas · quedas IKE
VPN · F2 inactivas / IKE caídas|VPN · Inactive F2 / IKE outages|VPN · F2 inativas / quedas IKE
IKE caídas / evaluadas|IKE outages / assessed|Quedas IKE / avaliadas
F2 inactivas|Inactive F2|F2 inativas
F2 inactivas · SNMP|Inactive F2 · SNMP|F2 inativas · SNMP
F2 activas · SNMP|Active F2 · SNMP|F2 ativas · SNMP
F2 inactivas · IKE UP|Inactive F2 · IKE UP|F2 inativas · IKE UP
Grupos VPN|VPN groups|Grupos VPN
VPN pendientes|Pending VPNs|VPN pendentes
VPN activas|Active VPNs|VPN ativas
VPN parciales|Partial VPNs|VPN parciais
Datos obsoletos|Stale data|Dados desatualizados
Inconsistente|Conflicting data|Dados inconsistentes
Sin confirmar|Unconfirmed|Sem confirmação
Caída confirmada|Confirmed outage|Queda confirmada
Parcial|Partial|Parcial
CPU alta|High CPU|CPU alta
RAM alta|High memory|RAM alta
Disco crítico|Critical storage|Disco crítico
Con errores|With errors|Com erros
Enlaces críticos ↓|Critical links ↓|Links críticos ↓
Interfaces saturadas|Saturated interfaces|Interfaces saturadas
Problemas por equipo|Host problems|Problemas por dispositivo
Buscar interfaz|Find interface|Buscar interface
Interfaz o alias|Interface or alias|Interface ou alias
Estado de interfaz|Interface state|Estado da interface
Tipo de interfaz|Interface type|Tipo de interface
Errores/s|Errors/s|Erros/s
Descartes/s|Discards/s|Descartes/s
Página actual|Current page|Página atual
Todos los firewalls|All firewalls|Todos os firewalls
Buscar firewall…|Search firewall…|Buscar firewall…
Rotación automática|Auto rotation|Rotação automática
Resumen|Overview|Visão geral
Informes|Reports|Relatórios
Inventario|Inventory|Inventário
Problemas|Problems|Problemas
Seguridad|Security|Segurança
Sensores|Sensors|Sensores
Estado|Status|Estado
Sin WAN asignada|No WAN assigned|Sem WAN atribuída
Sin interfaces|No interfaces|Sem interfaces
Sin tasa o capacidad|Missing traffic or capacity|Sem tráfego ou capacidade
Sin fase 1|No phase 1 mapping|Sem fase 1
Sin selectores|No selectors|Sem seletores
Sin sondas|No probes|Sem sondas
Sin miembros|No members|Sem membros
Abrir diagnóstico|Open diagnostics|Abrir diagnóstico
Descubrimiento de recursos|Resource discovery|Descoberta de recursos
Sede|Site|Local
Modelo|Model|Modelo
Proveedor|Provider|Provedor
Uso WAN %|WAN usage %|Uso WAN %
Licencias|Licenses|Licenças
Todos los estados|All statuses|Todos os estados
Mantenimiento|Maintenance|Manutenção
Normales|Normal|Normais
Advertencias|Warnings|Avisos
Críticos|Critical|Críticos
Sin datos|No data|Sem dados
Crítico|Critical|Crítico
Advertencia|Warning|Aviso
WAN saturada|Saturated WAN|WAN saturada
Con problemas|Open problems|Com problemas
WAN caída|WAN down|WAN inativa
IPsec por fase 1|IPsec by phase 1|IPsec por fase 1
Fase 2|Phase 2|Fase 2
Extremo remoto|Remote endpoint|Extremidade remota
Buscar VPN|Search VPNs|Pesquisar VPN
Fase 1, fase 2, sede o IP|Phase 1, phase 2, site or IP|Fase 1, fase 2, local ou IP
VPN caídas confirmadas|Confirmed VPN outages|Quedas de VPN confirmadas
VPN caídas / evaluadas|VPNs down / assessed|VPNs inativas / avaliadas
Revisar IKE o fase 2|Check IKE or phase 2|Rever IKE ou fase 2
Caída confirmada|Confirmed outage|Queda confirmada
Sin confirmar|Unconfirmed|Não confirmado
F2 inactivas|Inactive phase 2|F2 inativas
IKE y F2 inconsistentes|Conflicting IKE and phase 2|IKE e F2 inconsistentes
Reintentar|Retry|Tentar novamente
VPN parcial|Partial VPN outage|VPN parcial
Diagnóstico|Diagnostics|Diagnóstico
Ejecutivo|Executive|Executivo
Panel ejecutivo|Executive dashboard|Painel executivo
Histórico WAN|WAN history|Histórico WAN
Histórico VPN|VPN history|Histórico VPN
Histórico por fase 1|Phase 1 history|Histórico por fase 1
Cambios de ruta|Route changes|Mudanças de rota
Rutas y sondas|Routes and probes|Rotas e sondas
Hoy|Today|Hoje
Mes en curso|Current month|Mês atual
Última hora|Last hour|Última hora
Agregar a mis WAN|Add to my WANs|Adicionar às minhas WANs
VPN caída|VPN down|VPN inativa
Sin sincronizar|Out of sync|Sem sincronização
Fuera de SLA|SLA missed|Fora do SLA
Licencias en aviso|License alerts|Alertas de licença
Limpiar|Clear|Limpar
Salir de NOC|Exit NOC|Sair do NOC
Mapa|Map|Mapa
Tabla|Table|Tabela
Grupo|Group|Grupo
Licencias y servicios|Licenses and services|Licenças e serviços
Servicio|Service|Serviço
Vencimiento|Expiry|Vencimento
Días|Days|Dias
Aviso|Notice|Aviso
Latencia|Latency|Latência
Pérdida|Loss|Perda
Cumple|Met|Cumpre
Incumple|Missed|Não cumpre
Anterior|Previous|Anterior
Siguiente|Next|Seguinte
Primario|Primary|Primário
Miembro|Member|Membro
Rol|Role|Função
Sincronización|Synchronization|Sincronização
Túnel|Tunnel|Túnel
Último dato|Latest sample|Último dado
Memoria|Memory|Memória
Disco|Disk|Disco
Sesiones|Sessions|Sessões
Consumo de interfaces WAN|WAN traffic|Tráfego das interfaces WAN
Interfaces de red|Network interfaces|Interfaces de rede
Guardar|Save|Salvar
Cancelar|Cancel|Cancelar
Restablecer|Reset|Redefinir
Cerrar|Close|Fechar
Periodo|Period|Período
Idioma|Language|Idioma
Mes anterior|Previous month|Mês anterior
Generar|Generate|Gerar
Todo|All|Tudo
Todas|All|Todas
Métrica|Metric|Métrica
Enlace|Link|Link
Límite|Limit|Limite
Cobertura %|Coverage %|Cobertura %
Fallo s|Failure s|Falha s
Caídas|Outages|Quedas
Cambios|Changes|Mudanças
Muestras|Samples|Amostras
Cargando…|Loading…|Carregando…
Sin datos de licencias|No license data|Sem dados de licenças
Sin coordenadas|No coordinates|Sem coordenadas`
			.split('\n')
			.map((line) => {
				const [es, ...other] = line.split('|');
				return [es, other];
			})
	);
	static translate(root, language) {
		if (language === 'es' || !root) return;
		const replace = (s) => {
			const key = s.trim().replace(/ [↑↓▴▾]$/, '');
			const word = this.words.get(key)?.[language === 'en' ? 0 : 1];
			return word ? s.replace(key, word) : s;
		};
		for (const el of root.querySelectorAll(
			'h3,th,button,option,.zfg-summary small,.zfg-state,.zfg-tabs span,.zfg-health,.zfg-rotation small,.zfg-facts span,.zfg-sla-values span,.zfg-kpi span,.zfg-fleet-button span,.zfg-fleet .zfg-title h2,[placeholder],[aria-label],[title]'
		)) {
			if (
				el.matches(
					'[data-select],[data-chart-items],.zfg-host,[data-choice]:not([data-choice=filter]) option:not(:first-child),[data-by] option:not(:first-child),.zfg-sdwan h3'
				)
			)
				continue;
			for (const field of ['placeholder', 'aria-label', 'title'])
				if (el.hasAttribute(field)) el.setAttribute(field, replace(el.getAttribute(field)));
			for (const n of el.childNodes) if (n.nodeType === 3) n.data = replace(n.data);
		}
	}
}
