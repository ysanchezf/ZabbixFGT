from pathlib import Path
import json
root=Path(__file__).resolve().parent
params=dict(workflow='CONFIGURAR_EN_ZABBIX',frontend='OFF',event_id='{EVENT.ID}',
    event_value='{EVENT.VALUE}',update='{EVENT.UPDATE.STATUS}',severity='{EVENT.NSEVERITY}',
    title='{EVENT.NAME}',host='{HOST.NAME}',ip='{HOST.IP}',detail='{EVENT.OPDATA}',
    start='{EVENT.TIMESTAMP}',end='{EVENT.RECOVERY.TIMESTAMP}',duration='{EVENT.DURATION}',
    changed='{EVENT.UPDATE.TIMESTAMP}',actor='{USER.FULLNAME}',operation='{EVENT.UPDATE.ACTION}',
    trigger_id='{TRIGGER.ID}')
media=dict(name='ZabbixFGT Teams Advanced 1.1.0',type='WEBHOOK',status='DISABLED',
    description='1.1.0 · Tarjetas independientes. Probar con event_id TEST_OPEN o TEST_RECOVERY.',
    attempts='1',max_sessions='1',timeout='15s',
    parameters=[dict(name=k,value=v) for k,v in params.items()],script=(root/'webhook.js').read_text(),
    message_templates=[dict(event_source='TRIGGERS',operation_mode=k,subject=s+' · {EVENT.ID}',message='{EVENT.NAME}')
        for k,s in [('PROBLEM','Abierto'),('RECOVERY','Resuelto'),('UPDATE','Actualizado')]])
(root/'ZabbixFGT-Teams-Advanced.json').write_text(json.dumps(dict(zabbix_export=dict(version='8.0',media_types=[media])),indent=2,ensure_ascii=False)+'\n')
