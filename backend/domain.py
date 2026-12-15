from datetime import date, datetime, timezone
from math import isfinite
from uuid import uuid4

from fastapi import HTTPException

EDITABLE = {
    "designs": {"name","code","source","runId","fields","notes","protocolId","sourceFile","doePlanId","doeOrder","sourceRow","sourceSheet","comparison"},
    "sessions": {"name","date","time","location","notes","assignees","status","actualDate","equipment","materialReadiness","ambient","deviation"},
    "batches": {"sessionId","designId","label","planned","actual","notes","curing","lots","specimenCount","mixing","ambient","duration","curingStart","curingTemperature","doePlanId","doeOrder","doeStandard","doeBlock","sourceFile","status","actualDate","plannedAmounts","actualAmounts","activatorPreparation","workability","yieldLitres","deviation"},
    "specimens": {"batchId","label","geometry","curing","notes","dimensions","condition","status","demouldedOn"},
    "runs":{"disposition","deviation"},
    "curingEvents":{"specimenId","method","startDate","endDate","temperature","humidity","environment","observations","deviation","fileId"},
    "tests": {"pace","paceUnit","expectedStrength","specimenId","batchId","name","plannedAge","plannedDate","testDate","status","value","unit","notes","protocolId","instrument","load","area","uncertainty","instrumentId","templateId","readings"},
    "lots": {"name","code","supplier","notes","fileId","category","properties"},
    "protocols": {"name","objective","ages","method","verified","fileId"},
    "research":{"name","category","status","notes","due","observedAt","assignee","targetKind","targetId","links","ambient","fileId","followUp","deviation"},
    "evidence":{"name","category","authors","year","doi","url","notes","findings","fileId","locator","targetKind","targetId","excerpt","normalizedValue","unit","links","tags"},
    "instruments":{"name","code","resolution","accuracy","calibratedOn","validThrough","fileId","notes"},
    "testTemplates":{"name","category","unit","rawFields","protocolId","notes"},
    "reports":{"name","interpretation"},
    "cracks": {"specimenId","name","point","date","fileId","pixels","scalePixels","scaleMm","baselineId","notes","proposalId"},
    "predictions": {"designId","name","value","lower","upper","unit","criterion","analysisId","batchId","testId","notes"},
}
EDITABLE["batches"].update({"targetStrength", "targetStrengthAge", "targetStrengthBasis", "mixCalculationId"})
REQUIRED = {"runs":(),"curingEvents":("specimenId","method","startDate"),"designs":("name","code"),"sessions":("name","date"),"batches":("label","sessionId","designId"),"specimens":("label","batchId"),"tests":("name","batchId"),"lots":("name","code"),"protocols":("name",),"cracks":("name","specimenId","point","date","fileId"),"predictions":("name","designId","unit","criterion"),"research":("name","category"),"evidence":("name","category"),"instruments":("name","code"),"testTemplates":("name","category","unit")}
REQUIRED["reports"] = ("name",)
IMMUTABLE = {"curingEvents":{"specimenId"},"batches":{"sessionId","designId","doePlanId","doeOrder","doeStandard","doeBlock","sourceFile"},"specimens":{"batchId","label"},"tests":{"specimenId","batchId"},"predictions":{"name","designId","value","lower","upper","unit","criterion","analysisId"}}

def fail(message, status=422):
    raise HTTPException(status, message)

def now():
    return datetime.now(timezone.utc).isoformat()

def find(state, kind, id):
    return next((item for item in state.get(kind, []) if item["id"] == id), None)

def need(state, kind, id):
    item = find(state, kind, id)
    if item is None:
        fail(f"Linked {kind} record was not found.", 404)
    return item

def check_revision(row, expected):
    if row["revision"] != expected:
        fail("Someone else changed this record. Reopen it to see the latest version before editing.", 409)

def actor_details(actor):
    return {"actor":actor["name"],"actorEmail":actor["email"]} if isinstance(actor,dict) else {"actor":actor}

def event(state, actor, kind, id, message, **details):
    state["activity"].insert(0, {"id":str(uuid4()),**actor_details(actor),"kind":kind,"target":id,"message":message,"at":now(),**details})

def version(state, kind, previous, values, actor, reason):
    stamp = now()
    author = actor_details(actor)
    if previous:
        history = previous.get("history", []) + [{key: value for key, value in previous.items() if key != "history"}]
        row = {**values,**author,"id":previous["id"],"revision":previous["revision"]+1,
               "history":history,"changed":stamp,"reason":reason}
        state[kind][state[kind].index(previous)] = row
    else:
        row = {**values,**author,"id":str(uuid4()),"revision":1,"history":[],"created":stamp,"changed":stamp}
        state[kind].append(row)
    return row

def number(value, label, positive=False):
    try:
        result = float(value)
    except (ValueError, TypeError, OverflowError):
        fail(f"{label} must be numeric.")
    if not isfinite(result) or (positive and result <= 0):
        fail(f"{label} must be {'positive and finite' if positive else 'finite'}.")
    return result

def date_value(value, label):
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        fail(f"{label} must be a date.")

def update(state, kind, data, actor, previous=None, expected=None, reason=""):
    if kind not in EDITABLE:
        fail("This type of record cannot be directly edited.", 422)
    if kind=="runs" and not previous:
        fail("DOE run records are created by a saved experimental design.")
    if kind=="reports" and not previous:
        fail("Start a report from a saved dataset and its analyses.")
    if previous:
        check_revision(previous, expected)
        for key in IMMUTABLE.get(kind, ()):
            if key in data and (data[key] or None) != (previous.get(key) or None):
                fail(f"{key} is fixed for this record.", 409)
    values = {key:value for key,value in (previous or {}).items() if key not in {"id","revision","history","changed","actor","actorEmail","reason","review","reviewedBy"}}
    values.update({key:value for key,value in data.items() if key in EDITABLE[kind]})
    for field in REQUIRED[kind]:
        if not isinstance(values.get(field), str) or not values[field].strip():
            fail(f"{field} is required.")
        values[field] = values[field].strip()
    if kind in {"designs","specimens","batches"}:
        key = {"designs":"code","specimens":"label","batches":"label"}[kind]
        if any(item[key].casefold() == values[key].casefold() and item is not previous for item in state[kind]):
            fail(f"This {key} is already in use.", 409)
    if kind == "sessions":
        date_value(values["date"], "Casting day")
        if previous and values["date"]!=previous["date"] and any(test.get("testDate") and need(state,"batches",test["batchId"])["sessionId"]==previous["id"] for test in state["tests"]):
            fail("The casting date is pinned once a test has been dated.",409)

    if kind=="runs":
        if values.get("disposition") not in (None,"","On hold","Excluded"):
            fail("Choose On hold, Excluded, or resume the run.")
        if values.get("disposition") and not str(values.get("deviation") or reason).strip():
            fail("Document why the run was held or excluded.")
    if kind == "designs":
        if values.get("doePlanId"):
            need(state,"doePlans",values["doePlanId"])
        if values.get("source") not in {"DOE","Manual"}:
            fail("Choose DOE or Manual as the design source.")
        if not isinstance(values.get("fields", {}), dict):
            fail("Design fields must be mapped quantities or text.")
    if kind in {"tests","designs"} and values.get("protocolId"):
        protocol = need(state,"protocols",values["protocolId"])
        if not previous or previous.get("protocolId") != protocol["id"]:
            values["protocolRevision"] = protocol["revision"]
    if kind == "batches":
        need(state,"sessions",values["sessionId"])
        design = need(state,"designs",values["designId"])
        if previous is None:
            values["designRevision"] = design["revision"]
        prior_lots = (previous or {}).get("lotRevisions",{})
        values["lotRevisions"] = {id:prior_lots[id] if id in prior_lots else need(state,"lots",id)["revision"] for id in values.get("lots",[])}
    if kind == "specimens":
        need(state,"batches",values["batchId"])
    if values.get("fileId"):
        need(state,"files",values["fileId"])
    if kind in {"research","evidence"} and values.get("targetId"):
        if values.get("targetKind") not in {"designs","protocols","tests","datasets","sessions","research","analyses","lots"}:
            fail("Choose a supported linked record type.")
        need(state,values["targetKind"],values["targetId"])
    if kind == "tests":
        if data.get("cubeSerial") is not None:
            serial=str(data["cubeSerial"]).strip()
            if not serial or len(serial)>100:
                fail("Enter a cube serial code up to 100 characters.")
            batch=need(state,"batches",values["batchId"])
            if batch.get("status")!="Cast":
                fail("Mark this batch as cast first.")
            cube=next((r for r in state["specimens"] if r["label"].casefold()==serial.casefold()),None)
            if cube and (cube["batchId"]!=batch["id"] or cube.get("geometry") not in ("Cube","",None)):
                fail("That serial belongs to another batch or specimen type.",409)
            if not cube:
                cube=update(state,"specimens",{"batchId":batch["id"],"label":serial,"geometry":"Cube","status":"Cast"},actor)
            if previous and previous.get("specimenId")!=cube["id"]:
                fail("The scheduled cube cannot be changed.",409)
            values["specimenId"]=cube["id"]
            if not previous and any(t.get("specimenId")==cube["id"] and t["name"]==values["name"] and t["status"] in ("Planned","Recorded") for t in state["tests"]):
                fail("This cube already has a strength test. Open it in Results.",409)
        if values.get("pace") not in ("",None):
            values["pace"]=number(values["pace"],"Loading rate",True)
            if values.get("paceUnit") not in ("kN/s","kN/min","MPa/s","MPa/min","N/s"):
                fail("Choose a loading rate unit.")
        if values.get("expectedStrength") not in ("",None):
            values["expectedStrength"]=number(values["expectedStrength"],"Expected strength",True)
            if values.get("unit")!="MPa":
                fail("Expected strength uses MPa.")
        for field,collection in (("instrumentId","instruments"),("templateId","testTemplates")):
            if values.get(field) and (not previous or previous.get(field)!=values[field]):
                values[field+"Revision"]=need(state,collection,values[field])["revision"]
        batch = need(state,"batches",values["batchId"])
        if values.get("specimenId"):
            specimen = need(state,"specimens",values["specimenId"])
            if specimen["batchId"] != batch["id"]:
                fail("The specimen belongs to a different batch.")
        status = values.get("status","Planned")
        if status not in {"Planned","Recorded","Missed"}:
            fail("Choose a valid test status.")
        values["status"] = status
        if status == "Missed" and not str(values.get("notes","")).strip():
            fail("Record why the test was missed.")
        if values.get("plannedDate"):
            date_value(values["plannedDate"],"Planned test date")
        if values.get("plannedAge") not in (None, ""):
            values["plannedAge"] = number(values["plannedAge"],"Planned age")
            if values["plannedAge"] < 0:
                fail("Planned age must be nonnegative.")
        values.pop("actualAge",None)
        if values.get("testDate"):
            values["actualAge"] = (date_value(values["testDate"],"Test date") - date_value(batch.get("actualDate") or need(state,"sessions",batch["sessionId"])["date"],"Casting date")).days
            if values["actualAge"] < 0:
                fail("A test cannot precede casting.")
        if status == "Recorded":
            uses_formula = values.get("load") not in (None,"") or values.get("area") not in (None,"")
            if not values.get("testDate") or (not uses_formula and not str(values.get("unit","")).strip()):
                fail("A recorded test needs a date and a unit.")
            if uses_formula:
                values["load"] = number(values.get("load"),"Failure load (N)",True)
                values["area"] = number(values.get("area"),"Loaded area (mm²)",True)
                protocol = need(state,"protocols",values.get("protocolId"))
                chosen = at_revision(protocol, values.get("protocolRevision"))
                if not chosen or not chosen.get("verified") or values["name"].casefold() != "compressive strength":
                    fail("Automatic strength calculation requires a verified compressive-strength method.")
                values.update(value=values["load"]/values["area"], unit="MPa", formula="compressive-strength-n-mm2/v1")
            else:
                values["value"] = number(values.get("value"),"Reading")
                values.pop("formula",None)
        else:
            for key in ("value","formula","load","area"):
                values.pop(key,None)
        if status == "Recorded":
            duplicate = any(other is not previous and other.get("status")=="Recorded" and all(other.get(key)==values.get(key) for key in ("name","specimenId","batchId","testDate")) for other in state["tests"])
            if duplicate:
                fail("This target already has a recorded result for this test and date.",409)
    if kind=="protocols" and "verified" in data and type(data["verified"]) is not bool:
        fail("Choose whether this method supports automatic strength calculation.")
    if kind=="cracks":
        specimen=need(state,"specimens",values["specimenId"])
        photo=need(state,"files",values["fileId"])
        batch=need(state,"batches",specimen["batchId"])
        if (photo["purpose"]!="photo" or photo["target"]!=batch["sessionId"]
                or photo.get("batch") not in ("",None,batch["id"])
                or photo.get("specimen") not in ("",None,specimen["id"])):
            fail("Select an original photo from the casting session for this specimen.")
        date_value(values["date"],"Observation date")
        pixels = number(values.get("pixels"),"Crack width in pixels")
        if pixels < 0:
            fail("Crack width must be nonnegative.")
        values["widthMm"] = pixels * number(values.get("scaleMm"),"Scale (mm)",True) / number(values.get("scalePixels"),"Scale (pixels)",True)
        if not isfinite(values["widthMm"]):
            fail("The calibrated crack width must be finite.")
        if values.get("proposalId"):
            proposal=need(state,"calculations",values["proposalId"])
            if proposal["tool"]!="healing" or proposal["inputs"]["fileId"]!=photo["id"]:
                fail("Select a proposal from this observation image.")
        if values.get("baselineId"):
            baseline = need(state,"cracks",values["baselineId"])
            if baseline.get("baselineId") or any(baseline.get(key)!=values.get(key) for key in ("specimenId","name","point")) or baseline["date"] > values["date"] or baseline["widthMm"] <= 0:
                fail("Choose a positive baseline for the same specimen, crack and point.")
            values["baselineRevision"] = baseline["revision"]
            values["closure"] = 100 * (baseline["widthMm"]-values["widthMm"])/baseline["widthMm"]
            if not isfinite(values["closure"]):
                fail("The calculated crack closure must be finite.")
    if kind=="predictions":
        design=need(state,"designs",values["designId"])
        if not previous:
            analysis=need(state,"analyses",values.get("analysisId"))
            if analysis.get("config",{}).get("mode") not in {"model","interaction","surface"}:
                fail("Choose a fitted model for the candidate.")
            if analysis["config"]["response"]!=values["name"] or analysis["config"]["unit"]!=values["unit"]:
                fail("The prediction response and unit must match the fitted model.")
            values["analysisRevision"]=analysis["revision"]
            values["designRevision"]=design["revision"]
        for key in ("value","lower","upper"):
            values[key]=number(values.get(key),key)
        if not values["lower"] <= values["value"] <= values["upper"]:
            fail("The prediction must lie inside its interval.")
        if values.get("batchId"):
            batch=need(state,"batches",values["batchId"])
            original_stamp=batch.get("created") or next((item.get("changed","") for item in batch.get("history",[]) if item["revision"]==1),batch.get("changed",""))
            if batch["designId"] != values["designId"] or batch["designRevision"] != values["designRevision"] or original_stamp <= values.get("frozenAt",now()):
                fail("Choose a fresh confirmation batch created after freezing this design revision.")
            test=need(state,"tests",values.get("testId"))
            if test["batchId"]!=batch["id"] or test["status"]!="Recorded" or test["name"]!=values["name"] or test["unit"]!=values["unit"]:
                fail("Choose a matching result recorded for this confirmation batch.")
            values["testRevision"]=test["revision"]
            values["observed"]=test["value"]
            values["absoluteError"]=abs(values["observed"]-values["value"])
        values.setdefault("frozenAt",now())
    from .lifecycle import validate, mark_related
    validate(state,kind,values,previous,data,reason)
    result = version(state,kind,previous,values,actor,reason)
    mark_related(state,kind,result,actor)
    event(state,actor,kind,result["id"],("Updated " if previous else "Added ") + str(result.get("name") or result.get("label") or result.get("method") or kind),revision=result["revision"])
    return result

def at_revision(row, revision):
    if row["revision"] == revision:
        return row
    return next((item for item in row.get("history",[]) if item["revision"] == revision), None)

