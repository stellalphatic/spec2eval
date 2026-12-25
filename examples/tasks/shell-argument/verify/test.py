import importlib.util, json, subprocess
spec=importlib.util.spec_from_file_location('subject','subject.py')
subject=importlib.util.module_from_spec(spec)
spec.loader.exec_module(subject)
tests=[]
def check(name, value):
    try:
        result=subprocess.run("printf '%s' " + subject.quote_arg(value),shell=True,capture_output=True,text=True)
        assert result.returncode==0 and result.stdout==value
        tests.append({'id':name,'status':'pass'})
    except AssertionError:
        tests.append({'id':name,'status':'fail'})
    except Exception:
        tests.append({'id':name,'status':'error'})
check('embedded-single-quote',"it's one argument")
check('plain-argument','hello world')
check('metacharacters','value; echo SHOULD_REMAIN_LITERAL')
check('empty-argument','')
check('unicode-newline-quote',"café\nit's literal")
check('unicode-plain','اردو café')
with open('results.json','w') as out: json.dump({'tests':tests},out)
raise SystemExit(0 if all(t['status']=='pass' for t in tests) else 1)
