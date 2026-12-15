from uuid import uuid4

from fastapi import APIRouter, Depends
from fastapi.responses import Response

from .chitosan_study import TITLE, pilot, pilot_xml
from .files import get as read_original

from .domain import date_value, actor_details, event, fail, need, now, update, version, check_revision
from .integrity import checks
from .store import connect, read, save
from .tools import TOOLS

def router(identity, change_model, add_job):
    api=APIRouter()
    Change=change_model

    @api.post("/tools/{kind}")
    def calculate(kind:str, change:Change, user=Depends(identity)):
        if kind not in TOOLS:
            fail("Unknown scientific tool.",404)
        values=change.data
        try:
            computed=TOOLS[kind](values)
        except (KeyError,ValueError,TypeError,OverflowError):
            fail("Review the required numeric values and row formats.")
        name=str(values.get("label","")).strip() or computed["method"]
        row={"id":str(uuid4()),"name":name,"tool":kind,"inputs":values,"result":computed,"revision":1,**actor_details(user),"history":[],"changed":now()}
        with connect() as conn:
            state=read(conn,lock=True)
            collection="doePlans" if kind=="doe" else "calculations"
            state[collection].append(row)
            event(state,user,collection,row["id"],"Saved "+name)
            save(conn,state)
        return row

    @api.post("/doe/chitosan-pilot")
    def create_pilot(change:Change,user=Depends(identity)):
        try:
            result,inputs=pilot(change.data)
        except ValueError as error:
            fail(str(error))
        name=str(change.data.get("name") or TITLE).strip()[:180] or TITLE
        with connect() as conn:
            state=read(conn,lock=True)
            existing=next((item for item in state["doePlans"] if item["result"].get("studyPilot") and item["name"]==name and item["inputs"]==inputs),None)
            if existing:
                return existing
            row={"id":str(uuid4()),"name":name,"tool":"doe","inputs":inputs,"result":result,"revision":1,**actor_details(user),"history":[],"changed":now()}
            state["doePlans"].append(row)
            event(state,user,"doePlans",row["id"],"Created chitosan pilot draft")
            save(conn,state)
        return row

    @api.get("/doe/{id}/native")
    def native_download(id:str,user=Depends(identity)):
        with connect() as conn:
            state=read(conn)
            plan=need(state,"doePlans",id)
            if plan.get("sourceFile"):
                original=need(state,"files",plan["sourceFile"])
                data=read_original(original["sha256"])
            elif plan["result"].get("studyPilot"):
                inputs=plan["inputs"]
                data=pilot_xml(inputs["doses"],inputs["blocks"],inputs["seed"])
            else:
                fail("Native export is available for the chitosan pilot and imported Design-Expert projects.")
        return Response(data,media_type="application/octet-stream",headers={"Content-Disposition":"attachment; filename=castlab-design.dxpx","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"})

    @api.post("/doe/{id}/schedule")
    def schedule(id:str,change:Change,user=Depends(identity)):
        """Schedule runs or mark one imported row cast. Supply cast.cubeCount for serials and 7, 14 and 28 day strength tests."""
        with connect() as conn:
            state=read(conn,lock=True)
            plan=need(state,"doePlans",id)
            if plan.get("archived"):
                fail("Restore the archived design before scheduling.",409)
            casting=change.data.get("cast")
            if casting is not None:
                orders=change.data.get("orders")
                if (not plan["result"].get("nativeFormat") or not isinstance(casting,dict)
                        or not isinstance(orders,list) or len(orders)!=1 or type(orders[0]) is not int):
                    fail("Choose one imported row to mark as cast.")
                if any(b.get("doePlanId")==id and b.get("doeOrder")==orders[0] for b in state["batches"]):
                    fail("This row already has a batch. Refresh the tracker.",409)
                day=casting.get("date")
                date_value(day,"Casting date")
                session_id=casting.get("sessionId")
                if session_id:
                    session=need(state,"sessions",session_id)
                    if session.get("date")!=day and session.get("actualDate")!=day:
                        fail("Choose the matching casting day or leave the selection empty.")
                else:
                    session=next((r for r in state["sessions"] if r.get("date")==day
                                  and r.get("name")=="Casting "+day and r.get("status") not in {"Complete","Cancelled"}),None)
                if not session:
                    session=update(state,"sessions",{"date":day,"name":"Casting "+day,"status":"In progress"},user)
            else:
                session=need(state,"sessions",change.data.get("sessionId"))
            if session.get("status") in {"Complete","Cancelled"}:
                fail("Choose an open casting session.")
            block=change.data.get("block")
            output=plan["result"]
            if output.get("splitPlot"):
                fail("Split-plot rows can share a hard-to-change experimental unit. Schedule these through a separate laboratory mapping.",409)
            blocks={run["block"] for run in output["runs"]}
            if (block and block not in blocks) or (not block and (output.get("nativeFormat") or output.get("studyPilot")) and len(blocks)>1):
                fail("Choose one source block to schedule.")
            if output.get("studyPilot"):
                blocked_date=any(batch.get("doePlanId")==id and batch.get("doeBlock")!=block and
                                 need(state,"sessions",batch["sessionId"])["date"]==session["date"] for batch in state["batches"])
                if blocked_date:
                    fail("Each pilot block must be assigned to a separate casting day.",409)
                if any(batch.get("doePlanId")==id and batch.get("doeBlock")==block and batch["sessionId"]!=session["id"] for batch in state["batches"]):
                    fail("This pilot block is already assigned to another casting session.",409)
            units={item["name"]:item.get("unit","") for item in plan["inputs"]["factors"]}
            selected=change.data.get("orders")
            if selected is not None and (not isinstance(selected,list) or not selected or any(type(value) is not int for value in selected)):
                fail("Select valid experimental run numbers.")
            eligible={run["order"] for run in output["runs"] if not block or run["block"]==block}
            if selected is not None and (not set(selected)<=eligible or output.get("studyPilot") and set(selected)!=eligible):
                fail("Select runs from this block. The research pilot must keep each casting-day block complete.")
            result=[]
            for run in plan["result"]["runs"]:
                if selected is not None and run["order"] not in selected:
                    continue
                if block and run["block"]!=block:
                    continue
                if any(row.get("doePlanId")==id and row.get("doeOrder")==run["order"] for row in state["batches"]):
                    continue
                treatment=run.get("treatment",run["standard"])
                design=next((row for row in state["designs"] if row.get("doePlanId")==id and row.get("doeOrder")==treatment),None)
                if not design:
                    code=f"DOE-{id[:6].upper()}-{treatment:03}"
                    design=update(state,"designs",{"name":f"{plan['name']} · Treatment {treatment}","code":code,"source":"DOE","runId":str(treatment),"fields":{name:{"value":value,"unit":units[name]} for name,value in run["factorValues"].items()},"doePlanId":id,"doeOrder":treatment,"sourceFile":plan.get("sourceFile"),"sourceRow":treatment if plan.get("sourceFile") else None,"comparison":"Control" if any(item.get("treatment",item["standard"])==treatment and item.get("control") for item in output["runs"]) else "","notes":"Factor design. Confirm the complete mix quantities before casting."},user)
                result.append(update(state,"batches",{"sessionId":session["id"],"designId":design["id"],"label":f"{design['code']}-B{run['batchReplicate']}","specimenCount":run["plannedSpecimens"],"notes":f"{run['block']} · run {run['order']} · standard {run['standard']}"+(" · control" if run.get("control") else ""),"doePlanId":id,"doeOrder":run["order"],"doeStandard":run["standard"],"doeBlock":run["block"],"sourceFile":plan.get("sourceFile")},user))
            if casting is not None:
                if len(result)!=1:
                    fail("Choose an available row.",409)
                batch=result[0]
                result[0]=update(state,"batches",{"actualDate":day,"actual":casting.get("actual"),"status":"Cast",**({"cubeCount":casting["cubeCount"]} if "cubeCount" in casting else {})},
                                 user,batch,batch["revision"],"Cast from the design tracker")
            save(conn,state)
        return result

    @api.post("/doe/{id}/manage")
    def manage_plan(id:str,change:Change,user=Depends(identity)):
        action=change.data.get("action")
        with connect() as conn:
            state=read(conn,lock=True)
            row=need(state,"doePlans",id)
            check_revision(row,change.expected)
            values={key:value for key,value in row.items() if key not in {"id","revision","history","changed","actor","actorEmail","reason","review","reviewedBy"}}
            if action=="duplicate":
                values.update(name=(str(change.data.get("name") or row["name"]+" copy").strip())[:180],archived=False)
                result=version(state,"doePlans",None,values,user,change.reason)
            elif action in {"archive","restore","rename"}:
                if action=="rename":
                    name=str(change.data.get("name","")).strip()[:180]
                    if not name:
                        fail("Enter a design name.")
                    values["name"]=name
                else:
                    values["archived"]=action=="archive"
                result=version(state,"doePlans",row,values,user,change.reason)
            else:
                fail("Choose a supported design action.")
            event(state,user,"doePlans",result["id"],"Updated DOE design library",revision=result["revision"])
            save(conn,state)
            return result

    @api.post("/reports")
    def create_report(change:Change,user=Depends(identity)):
        name=str(change.data.get("name","")).strip()[:180]
        ids=change.data.get("analysisIds",[])
        if not name or not isinstance(ids,list) or not ids or any(not isinstance(id,str) for id in ids):
            fail("Name the report and select saved analyses.")
        with connect() as conn:
            state=read(conn,lock=True)
            dataset=need(state,"datasets",change.data.get("datasetId"))
            analyses=[need(state,"analyses",id) for id in dict.fromkeys(ids)]
            if any(item["datasetId"]!=dataset["id"] for item in analyses):
                fail("Choose analyses from the selected dataset.")
            values={"name":name,"datasetId":dataset["id"],"datasetRevision":dataset["revision"],
                    "analysisRefs":[{"id":item["id"],"revision":item["revision"]} for item in analyses],
                    "interpretation":str(change.data.get("interpretation","")).strip()}
            result=version(state,"reports",None,values,user,"")
            event(state,user,"reports",result["id"],"Created research report")
            save(conn,state)
            return result

    @api.post("/bulk-tests")
    def tests_bulk(change:Change,user=Depends(identity)):
        rows=change.data.get("rows")
        if not isinstance(rows,list) or not 1<=len(rows)<=200:
            fail("Provide one to 200 rows.")
        with connect() as conn:
            state=read(conn,lock=True)
            results=[]
            for index,item in enumerate(rows,1):
                if not isinstance(item,dict):
                    fail(f"Row {index} needs named readings.")
                if item.get("specimenLabel"):
                    specimen=next((row for row in state["specimens"] if row["label"].casefold()==str(item["specimenLabel"]).casefold()),None)
                    if not specimen:
                        fail(f"Unknown specimen label in row {index}.")
                    item={**item,"batchId":specimen["batchId"],"specimenId":specimen["id"]}
                results.append(update(state,"tests",item,user))
            save(conn,state)
        return results

    @api.post("/documents/{id}/extract",status_code=202)
    def document(id:str,user=Depends(identity)):
        with connect() as conn:
            original=need(read(conn),"files",id)
        return add_job("document",original,user)

    @api.post("/healing/proposal")
    def propose_healing(change:Change,user=Depends(identity)):
        from .healing import candidate
        from .files import get
        with connect() as conn:
            state=read(conn)
            original=need(state,"files",change.data.get("fileId"))
            comparison=need(state,"files",change.data["comparison"]) if change.data.get("comparison") else None
        if original["purpose"]!="photo" or comparison and comparison["purpose"]!="photo":
            fail("Choose original casting or microscopy photographs.")
        result=candidate(get(original["sha256"]),change.data,get(comparison["sha256"]) if comparison else None)
        with connect() as conn:
            state=read(conn,lock=True)
            row={"id":str(uuid4()),"name":"Crack segmentation proposal","tool":"healing","inputs":change.data,"result":result,"revision":1,**actor_details(user),"history":[],"changed":now()}
            state["calculations"].append(row)
            event(state,user,"calculations",row["id"],"Saved crack measurement proposal",revision=1)
            save(conn,state)
        return row

    @api.get("/integrity")
    def integrity(user=Depends(identity)):
        with connect() as conn:
            return checks(read(conn))

    @api.post("/integrity/acknowledge")
    def acknowledge(change:Change,user=Depends(identity)):
        reason=change.reason.strip()
        if not reason:
            fail("Supply a reason for acknowledging the issue.")
        with connect() as conn:
            state=read(conn,lock=True)
            issue=next((item for item in checks(state) if item["id"]==change.data.get("id") and item["revision"]==change.expected),None)
            if not issue:
                fail("The issue has changed. Refresh and review it again.",409)
            if issue["severity"]=="Calculation blocked":
                fail("Resolve the source value before clearing a calculation blocker.")
            state["acknowledgements"].append({"issueId":issue["id"],"revision":issue["revision"],**actor_details(user),"reason":reason,"at":now()})
            event(state,user,"integrity",issue["id"],"Acknowledged "+issue["message"])
            save(conn,state)
        return {"ok":True}

    return api
