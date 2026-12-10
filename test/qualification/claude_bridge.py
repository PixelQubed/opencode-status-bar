"""Deliver synthetic status lines through the generated writer and read the real plugin's RPC diagnostics."""
import json
from pathlib import Path
import shutil
import subprocess
import time


def check_bridge(rpc, root, env):
    node = shutil.which('node')
    if not node:
        raise RuntimeError('The bridge fixture requires an installed Node.js executable')
    node = str(Path(node).resolve(strict=True))
    folder = root/'state'/'opencode-status-bar'
    writer = folder/'claude-statusline-bridge.mjs'
    assert rpc('prepareBridge')['command'] and writer.is_file()
    settings = root/'claude'/'settings.json'
    assert not settings.exists()
    reasons = []
    def read():
        rpc('setSources',{'cli':False})
        rpc('setSources',{'cli':True,'cliOff':['codex','antigravity']})
        snapshot = rpc('state')
        source = next(s for s in snapshot['sources'] if s['id']=='cli:claude-code')
        reasons.append(source['reason'])
        return snapshot
    def deliver(payload):
        subprocess.run([node,str(writer)], input=json.dumps(payload), text=True, cwd=root, env=env,
                       capture_output=True, check=True, timeout=8, creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    def window(snapshot):
        account = next(p for p in snapshot['providers'] if p['providerID']=='cli-claude-code')
        assert account['account']['unverified']
        assert not rpc('history',{'providerID':'cli-claude-code','accountKey':account['account']['key']})
        return account['windows'][0]

    read()
    assert reasons[-1]=='bridge-awaiting', reasons
    deliver({'version':'2.1.334'})
    read()
    assert reasons[-1]=='bridge-no-windows', reasons
    limits = {'rate_limits': {'five_hour': {'used_percentage':18,'resets_at':int(time.time())+7200}}}
    deliver(limits)
    first = window(read())
    assert reasons[-1]=='bridge-observed' and first['usedPercent']==18
    deliver(limits)
    second = window(read())
    assert reasons[-1]=='bridge-redisplayed' and second['observedAt']==first['observedAt']
    # Simulate an unwriteable destination without changing file permissions or touching live files.
    sample = folder/'claude-code-usage.json'
    sample.rename(root/'synthetic-sample.json')
    sample.mkdir()
    deliver({'rate_limits':{'five_hour':{'used_percentage':19}}})
    read()
    assert reasons[-1]=='bridge-write-failed', reasons
    assert not settings.exists()
    return {'syntheticInvocations':4,'reasons':reasons,'unverifiedGraphCount':0,
            'redisplayKeptEvidenceTime':True,'claudeProcesses':0}
