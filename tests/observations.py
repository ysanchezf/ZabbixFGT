import json
from runpy import run_path

adapter = run_path("scripts/observations.py")
decode = adapter["ike_counts"]
values = adapter["observations"]
sample = decode("""name: Central
IKE SA: created 1/4 established 1/3 time 90/90/90 ms
name: Branch
IKE SA: established 0/2
name: Central
IKE SA: established 0/3
name: NoObservation""")
assert sample == {"ike": {"Central": 1, "Branch": 0}}
result = values(dict(sample, active="port7"))
assert result["zfg.sdwan.active"] == "port7"
assert json.loads(result["zfg.ike.raw"]) == [{"phase":"Branch","up":0},{"phase":"Central","up":1}]
for fn, bad in [(decode, "name: Branch\nIPsec SA: established 1/1"),
                (decode, ""), (values, {"ike":{"A":2}}), (values, {"active":" \n"}),
                (values, {"ike":{"bad]":0}}), (values, {"ike":{}})]:
    try:
        fn(bad)
    except ValueError:
        continue
    raise AssertionError("Invalid observation accepted")
print("OK: IKE and active route observations")
