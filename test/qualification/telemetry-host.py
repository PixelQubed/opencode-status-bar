"""Run the real server plugin on loopback in a disposable signed-out profile. No sessions or prompts."""
import argparse
import base64
import ctypes
from ctypes import wintypes
from http.client import HTTPConnection
import json
import os
from pathlib import Path
from queue import Queue
import secrets
from statistics import median
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
import time
from urllib.parse import urlencode, urlsplit

from native_console import check_native_console
from claude_bridge import check_bridge


def process_metrics(process):
    if os.name != 'nt':
        return None, None
    handle = wintypes.HANDLE(int(process._handle))
    times = [wintypes.FILETIME() for _ in range(4)]
    class Memory(ctypes.Structure):
        _fields_ = [('cb', wintypes.DWORD), ('faults', wintypes.DWORD)] + [
            (key, ctypes.c_size_t) for key in ('peak', 'working', 'pagedPeak', 'paged', 'nonPagedPeak', 'nonPaged', 'pagefile', 'pagefilePeak')]
    memory = Memory(cb=ctypes.sizeof(Memory))
    if not ctypes.windll.psapi.GetProcessMemoryInfo(handle, ctypes.byref(memory), memory.cb):
        raise OSError('Could not measure the owned service')
    if not ctypes.windll.kernel32.GetProcessTimes(handle, *(ctypes.byref(t) for t in times)):
        raise OSError('Could not measure service CPU time')
    return sum((t.dwHighDateTime << 32) + t.dwLowDateTime for t in times[2:]) / 10000, round(memory.peak / 2**20, 1)


def qualify(exe, plugin, baseline, bridge=False):
    with TemporaryDirectory(prefix='status-bar-integrity-') as tmp:
        root = Path(tmp)
        env = {k: v for k, v in os.environ.items() if k.upper() in {'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'PROCESSOR_ARCHITECTURE'}}
        for var, sub in {'HOME':'home', 'USERPROFILE':'home', 'APPDATA':'roaming', 'LOCALAPPDATA':'local', 'TMP':'tmp', 'TEMP':'tmp',
                         'XDG_CONFIG_HOME':'config', 'XDG_STATE_HOME':'state', 'XDG_DATA_HOME':'data', 'XDG_CACHE_HOME':'cache',
                         'CODEX_HOME':'codex', 'CLAUDE_CONFIG_DIR':'claude', 'PATH':'bin', 'NPM_CONFIG_CACHE':'npm'}.items():
            (root / sub).mkdir(exist_ok=True)
            env[var] = str(root / sub)
        password = secrets.token_urlsafe(24)
        env.update(OPENCODE_PASSWORD=password, OPENCODE_DISABLE_AUTOUPDATE='1', OPENCODE_DISABLE_MODELS_FETCH='1',
                   OPENCODE_DISABLE_PROJECT_CONFIG='1', OPENCODE_DISABLE_CLAUDE_CODE='1', OPENCODE_DISABLE_FILEWATCHER='1',
                   OPENCODE_CODEX_PATH=str(root/'absent-codex'), AGY_BIN=str(root/'absent-agy'), CLAUDE_CODE_PATH=str(root/'absent-claude'),
                   NPM_CONFIG_OFFLINE='true', CI='true', NO_COLOR='1', HTTPS_PROXY='http://127.0.0.1:1', HTTP_PROXY='http://127.0.0.1:1', NO_PROXY='127.0.0.1,localhost')
        config = root / 'config' / 'opencode'
        config.mkdir()
        (config/'opencode.json').write_text(json.dumps({'plugins':[plugin.as_uri()]}), encoding='utf-8')
        env['OPENCODE_CONFIG'] = str(config/'opencode.json')
        env['OPENCODE_CONFIG_DIR'] = str(config)
        project = root/'project'
        project.mkdir()
        version = subprocess.check_output([exe,'--version'], env=env, cwd=project, text=True, timeout=15).strip()
        start = time.perf_counter()
        child = subprocess.Popen([exe, 'serve','--stdio','--hostname','127.0.0.1','--port','0'], cwd=project, env=env,
                                 stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
                                 creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        ready = Queue()
        def drain():
            for line in child.stdout:
                ready.put(line)
        Thread(target=drain, daemon=True).start()
        try:
            url = urlsplit(json.loads(ready.get(timeout=30))['url'])
            assert url.hostname == '127.0.0.1' and url.scheme == 'http'
            headers = {'Authorization': 'Basic '+base64.b64encode(('opencode:'+password).encode()).decode(), 'Content-Type':'application/json'}
            def call(path, body=None, directory=project, *, wrapped=True):
                conn = HTTPConnection(url.hostname, url.port, timeout=25)
                try:
                    query = '?'+urlencode({'location[directory]':str(directory)}) if directory is not None else ''
                    payload = None if body is None else json.dumps({'input':body} if wrapped else body)
                    conn.request('GET' if body is None else 'POST', path+query, payload, headers)
                    response = conn.getresponse()
                    data = response.read()
                    if not 200 <= response.status < 300:
                        error = json.loads(data)
                        raise RuntimeError(f'{path} returned HTTP {response.status} ({error.get("type")}, {error.get("message","")[:180]})')
                    return json.loads(data) if data else None
                finally:
                    conn.close()
            def rpc(method, body=None):
                return call('/api/rpc/status-bar/'+method, body or {})['output']
            deadline = time.monotonic() + 12
            while time.monotonic() < deadline:
                plugins = call('/api/plugin').get('data', [])
                if any(p.get('id') == 'status-bar' and p.get('state', {}).get('status') == 'active' for p in plugins):
                    break
                time.sleep(.15)
            else:
                raise RuntimeError('Plugin failed to activate: '+str([(p.get('id'),p.get('state',{}).get('status'),p.get('state',{}).get('error')) for p in plugins if p.get('id')=='status-bar']))
            state = rpc('state')
            assert state['version'] == 2
            activated_ms = round((time.perf_counter()-start)*1000, 1)
            assert call('/api/experimental/usage/limits')['data'] is None
            native = None if baseline else check_native_console(call, project)
            bridge_result = check_bridge(rpc, root, env) if bridge else None
            for key, used in [('first',12),('second',82)]:
                window = {'id':'quota','kind':'weekly','basis':'reported','usedPercent':used,'resetsAt':int(time.time()*1000)+604800000}
                assert rpc('publish',{'contract':1,'contributor':'fixture','providerID':'example','account':{'key':key,'label':'Same name'},'windows':[window]})['accepted']
            rows = [p for p in rpc('state')['providers'] if p['providerID']=='example']
            assert len(rows)==2
            graphs = rpc('history', {'providerID':'example'})
            if baseline:
                assert len(graphs)==1
            else:
                assert not graphs
                for row in rows:
                    periods = rpc('history', {'providerID':'example','accountKey':row['account']['key']})
                    assert periods['fixture:quota']['samples'][-1]['used']==row['windows'][0]['usedPercent']
            latency = []
            for _ in range(30):
                before = time.perf_counter()
                rpc('telemetry')
                latency.append((time.perf_counter()-before)*1000)
            time.sleep(2)
            cpu_before, _ = process_metrics(child)
            time.sleep(4)
            cpu_after, peak = process_metrics(child)
            sessions = call('/api/session')['data']
            assert (sessions['items'] if isinstance(sessions,dict) else sessions)==[]
            result = {'host':version,'providerSignIn':False,'nativeConsoleFixture':native,'claudeBridgeFixture':bridge_result,'accounts':len(rows),'unscopedGraphs':len(graphs),'scopedGraphsChecked':0 if baseline else 2,
                      'sessions':0,'activationMs':activated_ms,'telemetryReads':len(latency),'medianReadMs':round(median(latency),2),
                      'p95ReadMs':round(sorted(latency)[-2],2),'idleSeconds':4,'idleCpuMs':None if cpu_before is None else round(cpu_after-cpu_before,1),'peakWorkingSetMiB':peak}
        finally:
            child.stdin.close()
            try: child.wait(timeout=12)
            except subprocess.TimeoutExpired:
                child.terminate()
                child.wait(timeout=8)
            child.stdout.close()
        result['exit'] = child.returncode
        return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('service', type=Path)
    parser.add_argument('plugin', type=Path)
    parser.add_argument('--baseline', action='store_true', help='Check the reproduced unscoped-history behaviour on 1.1.1')
    parser.add_argument('--bridge', action='store_true', help='Exercise bridge delivery and diagnostics in the disposable profile')
    args = parser.parse_args()
    print(json.dumps(qualify(args.service.resolve(strict=True),args.plugin.resolve(strict=True),args.baseline,args.bridge), indent=2))
