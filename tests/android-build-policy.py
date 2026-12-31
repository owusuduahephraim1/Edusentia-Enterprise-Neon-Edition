"""Check Android packaging controls without evaluating GitHub expressions."""
from pathlib import Path
import json
import re
import yaml

def workflow(name):
    return yaml.load(Path(".github/workflows",name+".yml").read_text(),Loader=yaml.BaseLoader)

def require(ok, message):
    if not ok:
        raise ValueError(message)

def check():
    builds=workflow("native-installers")
    signed=workflow("publish-signed-android")
    checks=workflow("verify-android-build-policy")
    for doc in (builds,signed,checks):
        require(doc["permissions"]=={"contents":"read"},"Unexpected workflow permissions")
        require(not any("permissions" in job for job in doc["jobs"].values()),"Unexpected job override")
    for doc in (builds,checks):
        require(not re.search(r"\bsecrets\s*[.\[]|KEYSTORE|KEY_PASSWORD",json.dumps(doc),re.I),
                "Routine CI must not read signing secrets")
    require(set(signed["on"])=={"workflow_dispatch"},"Permanent signing requires manual dispatch")
    require(set(signed["jobs"])=={"android-production"},"Unexpected signer job")
    job=signed["jobs"]["android-production"]
    require(job["environment"]=="edusentia-android-acceptance","Missing approval environment")
    clauses=["github.event_name == 'workflow_dispatch'",
        "github.repository == 'owusuduahephraim1/Edusentia-Enterprise-Neon-Edition'",
        "github.ref == 'refs/heads/main'", "github.run_attempt == '1'",
        "github.actor == github.repository_owner","github.triggering_actor == github.repository_owner",
        "vars.ANDROID_PUBLIC_BUILD_SOURCE == github.sha"]
    require([v.strip() for v in job["if"].split("&&")]==clauses,"Unexpected signer conditions")
    for j in [builds["jobs"]["android"],job,*checks["jobs"].values()]:
        for step in j["steps"]:
            if "uses" in step:
                require(re.search(r"@[0-9a-f]{40}$",step["uses"]),"Pin the action to a full commit")
    print("Android build policy passed")

if __name__=="__main__":
    check()
