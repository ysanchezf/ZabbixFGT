import json
from pathlib import Path
path=Path(__file__).resolve().parent
params=dict(workflow="CONFIGURAR_EN_ZABBIX",frontend="OFF",mode="{ALERT.SUBJECT}",message="{ALERT.MESSAGE}",
            event_id="{EVENT.ID}",trigger_id="{TRIGGER.ID}",host="{HOST.NAME}",ip="{HOST.IP}",title="{EVENT.NAME}",
            severity="{EVENT.NSEVERITY}",detail="{EVENT.OPDATA}",start_date="{EVENT.DATE}",start_time="{EVENT.TIME}",
            end_date="{EVENT.RECOVERY.DATE}",end_time="{EVENT.RECOVERY.TIME}",duration="{EVENT.DURATION}",
            updated="{EVENT.UPDATE.TIMESTAMP}",age="{EVENT.AGE}")
medium=dict(name="ZabbixFGT Teams B - Hilos",type="WEBHOOK",status="DISABLED",max_sessions="1",attempts="1",
            timeout="15s",script=(path/"thread.js").read_text(),
            parameters=[dict(name=k,value=v) for k,v in params.items()],
            message_templates=[dict(event_source="TRIGGERS",operation_mode=k,subject=subject,message=message)
            for k,subject,message in [('PROBLEM','OPEN','{EVENT.NAME}'),('RECOVERY','RECOVERY','{EVENT.NAME}'),
            ('UPDATE','UPDATE','{EVENT.UPDATE.DATE} {EVENT.UPDATE.TIME} · {USER.FULLNAME} · {EVENT.UPDATE.ACTION}')]])
(path/'teams-b.json').write_text(json.dumps(dict(zabbix_export=dict(version="8.0",media_types=[medium])),ensure_ascii=False,indent=2)+'\n')
