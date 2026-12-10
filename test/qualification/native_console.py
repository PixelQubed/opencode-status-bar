"""Exercise the installed OpenCode service against a fictional Console on loopback."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from threading import Thread
import time


def check_native_console(call, project):
    paths = []
    reset = (datetime.now(timezone.utc) + timedelta(hours=3)).isoformat()

    class Console(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            paths.append(self.path)
            if self.path == '/zen/go/v1/usage':
                data = {'usage': {key: {'status': 'ok', 'percent': value, 'resetsAt': reset}
                                  for key, value in [('rolling', 7), ('weekly', 32), ('monthly', 53)]}}
            elif self.path == '/console/api/policies/current-budgets':
                data = [{'ruleID': 'fixture-budget', 'limitDollars': 50, 'spentDollars': 15,
                         'scope': 'each', 'per': 'model', 'coverage': 'models', 'picked': True, 'shared': False,
                         'models': [{'providerID':'example','modelID':'test-model','name':'Test model'}],
                         'vendors': [], 'resetsAt': reset}]
            else:
                self.send_error(404)
                return
            body = json.dumps(data).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    other = project.parent/'second-project'
    other.mkdir()
    def method(namespace, name, data, location):
        return call('/api/rpc/'+namespace+'/'+name, data, location)['output']
    def state(location):
        return method('status-bar', 'state', {}, location)
    def binding(location):
        generation = state(location)['nativeGeneration']
        answer = method('status-bar.native-usage', 'binding', {'generation': generation}, location)
        return generation, answer.get('key')
    def acquire(key):
        return method('status-bar.native-usage','acquire',{'key':key,'intent':'due'},None)

    for location in [project, other, None]:
        deadline = time.monotonic()+12
        while time.monotonic()<deadline:
            if any(p.get('id')=='status-bar' and p.get('state',{}).get('status')=='active'
                   for p in call('/api/plugin',directory=location).get('data',[])):
                break
            time.sleep(.1)
        method('status-bar', 'setSources', {'endpoints':False,'cli':False}, location)
        assert not binding(location)[1]
    assert acquire('0'*64)['kind']=='unavailable'

    with ThreadingHTTPServer(('127.0.0.1',0),Console) as server:
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        try:
            call('/api/credential', {'integrationID':'opencode','label':'Fictional local fixture','activate':True,
                 'value':{'type':'key','key':'local-fixture-only','metadata':{'orgID':'fixture-team','orgName':'Example',
                 'server':f'http://127.0.0.1:{server.server_port}/console'}}},directory=None,wrapped=False)
            deadline = time.monotonic()+8
            previous = None
            stable_since = time.monotonic()
            while time.monotonic()<deadline:
                first, second = binding(project), binding(other)
                if previous != (first,second):
                    previous, stable_since = (first,second), time.monotonic()
                if first[1] and first[1]==second[1] and time.monotonic()-stable_since > .8:
                    break
                time.sleep(.05)
            assert first[1] and first[1]==second[1] and first[0]!=second[0]
            before_reads = list(paths)
            key = first[1]
            granted = acquire(key)
            assert granted['kind']=='granted'
            with ThreadPoolExecutor(max_workers=1) as executor:
                following = executor.submit(acquire,key)
                time.sleep(.1)
                assert not following.done()
                response = call('/api/experimental/usage/limits',directory=project)['data']
                assert response['workspace']['id']=='fixture-team' and response['go']['weekly']['percent']==32
                budget = response['budgets'][0]
                assert (budget['limit'],budget['spent'],budget['scope'],budget['per'])==(50,15,'each','model')
                reading = method('status-bar.native-usage','complete',{'key':key,'permit':granted['permit'],
                                 'kind':'refreshed','limits':response},None)
                shared = following.result(timeout=5)
            assert shared['kind']=='shared' and reading==shared['reading']
            for location, (generation, _) in [(project,first),(other,second)]:
                report = {'kind':'opencode-usage','generation':generation,'freshness':'refreshed','nativeKey':key,**reading}
                accepted = method('status-bar','report',report,location)
                assert accepted['accepted'], ('report', location.name, generation==state(location)['nativeGeneration'],
                    sorted(reading), list((reading.get('limits') or {}).keys()), round(time.time()*1000-reading['observedAt']), before_reads)
                provider = next(p for p in state(location)['providers'] if p['providerID']=='opencode')
                assert not provider['account'].get('unverified')
                windows = provider['windows']
                assert {w['kind'] for w in windows}=={'rolling','weekly','monthly','budget'}
                assert all(w['retrievedAt']==reading['observedAt'] for w in windows)
                assert next(w for w in windows if w['kind']=='budget')['usedPercent']==30
            assert acquire(key)==shared
            assert all(path=='/console/api/v2/config' for path in before_reads), before_reads
            assert sorted(p for p in paths if p!='/console/api/v2/config')==['/console/api/policies/current-budgets','/zen/go/v1/usage'], paths
            return {'directories':2,'nativeReads':1,'goRequests':1,'budgetRequests':1,'reuseRequests':0,
                    'verifiedWindowsPerDirectory':4,'sharedTimestamp':True, 'fixtureSetupPaths':sorted(set(before_reads))}
        finally:
            server.shutdown()
            worker.join(timeout=3)
