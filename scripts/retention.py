"""Zabbix 8 retention policy shared by both Enterprise variants."""


def apply(template):
    periods = dict(SYSTEM=30, SESSIONS=15, WAN=30, LAN=7, VIRTUAL=7, SDWAN=30,
                   PHASE1=30, VPN=7, SENSORS=15, SECURITY=15, INVENTORY=30)
    for prefix, values in [('HISTORY', periods), ('TRENDS', dict(DEFAULT=365, SHORT=90))]:
        for name, days in values.items():
            template['macros'].append(dict(macro='{$ZFG.' + prefix + '.' + name + '}',
                                           value=f'{days}d', description=f'Retención {prefix} · {name}'))

    def assign(item):
        if item['history'] == '0':
            return
        key = item['key']
        component = item['tags'][0]['value']
        group = dict(sessions='SESSIONS', ips='SECURITY', sdwan='SDWAN',
                     sensors='SENSORS', inventory='INVENTORY', interfaces='LAN',
                     phase1='PHASE1', ike='PHASE1').get(component, 'SYSTEM')
        if key.startswith(('vpn.tunnel.status', 'vpn.tunnel.in', 'vpn.tunnel.out', 'zfg.vpn.phase', 'zfg.vpn.peer')):
            group = 'VPN'
        elif key.startswith(('zfg.ipsec.', 'zfg.ike.')):
            group = 'PHASE1'
        elif key.startswith(('vdom.sessions', 'ha.session.')):
            group = 'SESSIONS'
        elif key.startswith('ha.ips.'):
            group = 'SECURITY'
        elif item['value_type'] in ('TEXT', 'CHAR') and group == 'SYSTEM':
            group = 'INVENTORY'
        item['history'] = '{$ZFG.HISTORY.' + group + '}'
        if item['value_type'] in ('UNSIGNED', 'FLOAT'):
            short = key.startswith('vpn.tunnel.status')
            item['trends'] = '{$ZFG.TRENDS.SHORT}' if short else '{$ZFG.TRENDS.DEFAULT}'

    for item in template['items']:
        assign(item)
    for rule in template['discovery_rules']:
        for item in rule['item_prototypes']:
            assign(item)
        if rule['key'] == 'net.if.discovery':
            rule['overrides'] = [
                dict(name='Retención ' + group, step=str(step),
                     filter=dict(conditions=[dict(macro='{#ZFG.RETENTION}', value='^' + group + '$')]),
                     operations=[dict(operationobject='ITEM_PROTOTYPE', operator='REGEXP', value='.*',
                                      history='{$ZFG.HISTORY.' + group + '}',
                                      trends='{$ZFG.TRENDS.' + trend + '}')])
                for step, group, trend in [(1, 'WAN', 'DEFAULT'), (2, 'VIRTUAL', 'SHORT')]
            ]
