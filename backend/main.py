import csv
import hashlib
from math import isfinite
from importlib.metadata import version as package_version
import io
import json
import os
import re
import threading
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from urllib.parse import quote
from uuid import uuid4
from zipfile import ZIP_DEFLATED, ZipFile

import httpx
from fastapi import Depends, FastAPI, File, Form, Header, UploadFile
from fastapi.responses import Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from . import guests, calendar_feed
from . import files
from .design_expert import NATIVE_SUFFIXES, native_plan, parse_design_expert
from .domain import actor_details, at_revision, check_revision, event, fail, find, need, now, update, version
from .reproduce import figure_groups, render_observations
from .store import DEMO, PROJECT, add_member, connect, initialize, members, read, save, sql
from .worker import process_one

@asynccontextmanager
async def lifespan(app):
    if not DEMO and not (files.SUPABASE and files.SERVICE and os.getenv("SUPABASE_PUBLISHABLE_KEY")):
        raise RuntimeError("Configure Supabase before starting the private app.")
    initialize()
    yield

app=FastAPI(title="CastLab research API",lifespan=lifespan)
if os.getenv("LAB_PUBLIC_URL"):
    app.add_middleware(CORSMiddleware,allow_origins=[os.environ["LAB_PUBLIC_URL"].rstrip("/")],allow_methods=["GET","POST","PATCH","DELETE"],allow_headers=["Authorization","Content-Type"],expose_headers=["Content-Disposition"])

class Change(BaseModel):
    data: dict = Field(default_factory=dict)
    expected: int | None = None
    reason: str = ""

def identity(authorization: str = Header(default=""), x_demo_user: str = Header(default="")):
    if DEMO:
        from .fixtures import TEAM
        if not x_demo_user:
            return TEAM[0]
        persona=next((member for member in TEAM if member["email"]==x_demo_user),None)
        if not persona:
            fail("Choose a demo collaborator.",403)
        return persona
    if not authorization.startswith("Bearer "):
        fail("Sign in to open the research workspace.",401)
    if authorization.startswith("Bearer guest_"):
        return guests.guest_identity(authorization[7:])
    try:
        response=httpx.get(files.SUPABASE+"/auth/v1/user",headers={"apikey":os.environ["SUPABASE_PUBLISHABLE_KEY"],"Authorization":authorization},timeout=10)
    except httpx.HTTPError:
        fail("Sign-in provider is unavailable.",503)
    if response.status_code!=200:
        fail("Your session has expired. Sign in again.",401)
    email=response.json().get("email","").lower()
    if email.endswith("@guest.invalid"):
        fail("Invalid account.",403)
    with connect() as conn:
        member=next((item for item in members(conn) if item["email"]==email),None)
    if not member:
        fail("Your account is not invited to this project.",403)
    return member

def account_for_invites(user=Depends(identity)):
    if DEMO:
        fail("Team invitations require the private workspace.",403)
    return user

app.include_router(guests.router(account_for_invites,Change))
app.include_router(calendar_feed.router(identity))

@app.get("/health")
def health():
    return {"status":"ok","demo":DEMO}

@app.get("/workspace")
def workspace(user=Depends(identity)):
    with connect() as conn:
        return {**read(conn), "team":members(conn),"user":user,"demo":DEMO}

@app.post("/records/{kind}")
def create(kind:str, change:Change, user=Depends(identity)):
    with connect() as conn:
        state=read(conn,lock=True)
        result=update(state,kind,change.data,user)
        save(conn,state)
        return result

@app.patch("/records/{kind}/{id}")
def edit(kind:str,id:str,change:Change,user=Depends(identity)):
    with connect() as conn:
        state=read(conn,lock=True)
        result=update(state,kind,change.data,user,need(state,kind,id),change.expected,change.reason)
        save(conn,state)
        return result

@app.post("/comments/{kind}/{id}")
def comment(kind:str,id:str,change:Change,user=Depends(identity)):
    if kind not in {"sessions","batches","designs","tests","datasets","analyses","doePlans","evidence","curingEvents","runs","reports"} or not change.reason.strip():
        fail("Add a comment to a research record.")
    with connect() as conn:
        state=read(conn,lock=True)
        need(state,kind,id)
        state["comments"].append({"id":str(uuid4()),"kind":kind,"target":id,**actor_details(user),"at":now(),"text":change.reason[:5000]})
        event(state,user,kind,id,"Added a comment")
        save(conn,state)
    return {"ok":True}

@app.post("/settings")
def settings(change:Change,user=Depends(identity)):
    fields=change.data.get("fields")
    if not isinstance(fields,list) or len(fields)>50 or any(
        not isinstance(f,dict) or not isinstance(f.get("name"),str) or not f["name"].strip()
        or not isinstance(f.get("unit",""),str) for f in fields
    ):
        fail("Provide up to 50 named fields.")
    fields=[{"name":f["name"].strip(),"unit":f.get("unit","").strip()} for f in fields]
    if len({f["name"].strip().casefold() for f in fields})!=len(fields):
        fail("Design fields need unique names.")
    with connect() as conn:
        state=read(conn,lock=True)
        settings=state["settings"]
        if change.expected is not None:
            check_revision({"revision":settings.get("revision",1)},change.expected)
        before=settings["fields"]
        settings.update(fields=fields,revision=settings.get("revision",1)+1)
        event(state,user,"settings",PROJECT,"Updated design fields",changes=[{"field":"fields","before":before,"after":fields}])
        save(conn,state)
    return {"ok":True}

@app.post("/members")
def invite(change:Change,user=Depends(identity)):
    guests.require_account(user)
    if DEMO:
        fail("Invitations are available in the connected private workspace.")
    email=str(change.data.get("email","")).strip().lower()
    name=str(change.data.get("name","")).strip()
    if len(email)>254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+",email) or not 1<=len(name)<=120:
        fail("Enter a valid email address and a name.")
    with connect() as conn:
        state=read(conn,lock=True)
        if any(member["email"]==email for member in members(conn)):
            fail("This email already belongs to the project.",409)
        try:
            response=httpx.post(files.SUPABASE+"/auth/v1/invite",params={"redirect_to":os.environ["LAB_PUBLIC_URL"]},headers=files.headers(),json={"email":email},timeout=20)
        except httpx.HTTPError:
            fail("The sign-in provider is unavailable. Try sending the invitation again.",503)
        if not response.is_success:
            fail("The sign-in provider did not send the invitation. Check its settings and whether the account already exists.",502)
        add_member(conn,email,name)
        event(state,user,"members",email,"Invited "+name)
        save(conn,state)
    return {"ok":True}

@app.post("/files")
def upload(photoGroup:str=Form(""), file:UploadFile=File(...), purpose:str=Form(...), target:str=Form(""), batch:str=Form(""), specimen:str=Form(""), caption:str=Form(""), altText:str=Form(""), user=Depends(identity)):
    if purpose not in {"photo","import","method","material","equipment","reference","doe-results"}:
        fail("Choose a supported attachment type.")
    filename=Path((file.filename or "").replace("\\","/")).name
    data=file.file.read(files.MAX_BYTES+1)
    media=files.inspect(filename,data,purpose=="photo" or bool(photoGroup))
    caption, altText = caption.strip(), altText.strip()
    if max(len(caption),len(altText))>1000:
        fail("Keep the caption and alt text to 1,000 characters each.")
    if purpose=="doe-results":
        if not filename.lower().endswith(NATIVE_SUFFIXES):
            fail("Choose a native Design-Expert .dpdx or .dxpx file.")
        try:
            parse_design_expert(data)
        except ValueError as error:
            fail(str(error))
    digest=hashlib.sha256(data).hexdigest()
    with connect() as conn:
        state=read(conn,lock=True)
        if purpose=="photo":
            need(state,"sessions",target)
            if specimen:
                specimen_row=need(state,"specimens",specimen)
                if batch and batch!=specimen_row["batchId"]:
                    fail("The specimen belongs to a different batch.")
                batch=specimen_row["batchId"]
            if batch and need(state,"batches",batch)["sessionId"]!=target:
                fail("This batch belongs to another casting day.")
        if purpose=="equipment":
            need(state,"tests",target)
        if purpose=="doe-results" and target:
            need(state,"doePlans",target)
        attributes=dict(sha256=digest,purpose=purpose,target=target,batch=batch,specimen=specimen,caption=caption,altText=altText)
        if photoGroup:
            allowed={"photo":{"Cubes","Materials","Casting"},"equipment":{"After test","Machine reading"}}
            if photoGroup not in allowed.get(purpose,set()):
                fail("Choose a matching photo category.")
            if purpose=="equipment":
                test=need(state,"tests",target)
                if test.get("status")!="Recorded":
                    fail("Save the reading before adding test photos.")
                attributes.update(batch=test["batchId"],specimen=test.get("specimenId") or "")
            attributes["photoGroup"]=photoGroup
        existing=next((row for row in state["files"] if all(row.get(key,"")==value for key,value in attributes.items())),None)
        if existing:
            return existing
        id=str(uuid4())
        files.put(digest,data,media)
        result=dict(id=id,name=filename,size=len(data),media=media,at=now(),**actor_details(user),revision=1,history=[],**attributes)
        state["files"].append(result)
        event(state,user,"files",id,"Added "+filename,revision=1)
        save(conn,state)
    return result

@app.patch("/files/{id}/description")
def describe_photo(id:str, change:Change, user=Depends(identity)):
    description = {}
    for key in ("caption","altText"):
        value = change.data.get(key,"")
        if not isinstance(value,str) or len(value.strip())>1000:
            fail("Keep the caption and alt text to 1,000 characters each.")
        description[key] = value.strip()
    with connect() as conn:
        state=read(conn,lock=True)
        photo=need(state,"files",id)
        if photo["purpose"]!="photo":
            fail("Choose a casting photo.")
        photo.setdefault("revision",1)
        check_revision(photo,change.expected)
        revised=version(state,"files",photo,{**photo,**description},user,"Updated photo description")
        event(state,user,"files",id,"Updated photo description",revision=revised["revision"])
        save(conn,state)
    return revised

@app.get("/doe-results/{id}")
def doe_results(id:str,user=Depends(identity)):
    with connect() as conn:
        source=need(read(conn),"files",id)
    if source["purpose"]!="doe-results":
        fail("Choose an uploaded Design-Expert results file.",404)
    try:
        return parse_design_expert(files.get(source["sha256"]))
    except ValueError as error:
        fail(str(error))

@app.get("/files/{id}")
def download(id:str,user=Depends(identity)):
    with connect() as conn:
        row=need(read(conn),"files",id)
    safe_inline=row["media"].startswith("image/")
    disposition=("inline" if safe_inline else "attachment")+"; filename*=UTF-8''"+quote(row["name"],safe="")
    return Response(files.get(row["sha256"]),media_type=row["media"],headers={"Content-Disposition":disposition,"X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store"})

def add_job(kind,payload,user):
    id=str(uuid4())
    with connect() as conn:
        conn.execute(sql("INSERT INTO lab_jobs (id,project,actor,kind,payload,status) VALUES (?,?,?,?,?,'Queued')"),(id,PROJECT,user["email"],kind,json.dumps(payload)))
    if DEMO:
        process_one(id)
    else:
        threading.Thread(target=process_one,args=(id,),daemon=True).start()
    return {"id":id}

@app.post("/imports/{id}",status_code=202)
def parse_import(id:str,user=Depends(identity)):
    with connect() as conn:
        item=need(read(conn),"files",id)
    if item["purpose"]!="import" or not item["name"].lower().endswith(NATIVE_SUFFIXES):
        fail("Choose a native Design-Expert .dxpx project.")
    return add_job("native-doe",item,user)

@app.get("/jobs/{id}")
def get_job(id:str,user=Depends(identity)):
    with connect() as conn:
        row=conn.execute(sql("SELECT status,result FROM lab_jobs WHERE id=? AND project=? AND actor=?"),(id,PROJECT,user["email"])).fetchone()
    if not row:
        fail("Job was not found.",404)
    return {"status":row[0],"result":json.loads(row[1]) if row[1] else None}

@app.post("/imports/{file_id}/commit")
def commit_import(file_id:str,change:Change,user=Depends(identity)):
    request=change.data
    selected=request.get("included")
    controls=request.get("controls",[])
    units=request.get("units",{})
    specimens=request.get("specimens")
    if any(not isinstance(items,list) or len(items)>500 or any(type(value) is not int for value in items) for items in (selected,controls)):
        fail("Choose valid source run numbers.")
    if not isinstance(units,dict) or any(not isinstance(unit,str) or len(unit)>80 for unit in units.values()):
        fail("Enter a short confirmed unit for each missing factor.")
    if type(specimens) is not int or not 1<=specimens<=200:
        fail("Enter a planned specimen count from 1 to 200 per run.")
    with connect() as conn:
        state=read(conn,lock=True)
        file=need(state,"files",file_id)
        if file["purpose"]!="import" or not file["name"].lower().endswith(NATIVE_SUFFIXES):
            fail("Choose a native Design-Expert .dxpx project.")
        job=conn.execute(sql("SELECT payload,result FROM lab_jobs WHERE id=? AND project=? AND actor=? AND kind='native-doe' AND status='Complete'"),(request.get("job"),PROJECT,user["email"])).fetchone()
        if not job or json.loads(job[0])["id"]!=file_id:
            fail("Preview this native project before saving its run plan.")
        project=json.loads(job[1])
        try:
            result=native_plan(project,selected,controls,units,specimens)
        except ValueError as error:
            fail(str(error))
        inputs={"factors":result["factors"], "included":sorted(set(selected)), "controls":sorted(set(controls)), "specimens":specimens}
        for existing in state["doePlans"]:
            if existing.get("sourceFile")==file_id and existing["inputs"]==inputs:
                return existing
        name=str(request.get("name") or project["nativeName"] or Path(file["name"]).stem).strip()[:180]
        row={"id":str(uuid4()),"name":name or "Design-Expert project","tool":"doe","inputs":inputs,"result":result,"sourceFile":file_id,"sourceHash":file["sha256"],"revision":1,**actor_details(user),"history":[],"changed":now()}
        state["doePlans"].append(row)
        event(state,user,"doePlans",row["id"],"Imported native Design-Expert plan")
        save(conn,state)
        return row


def recorded_result(test):
    value=test.get("value")
    return (test.get("status")=="Recorded" and type(value) in (int,float)
            and isfinite(value) and bool(str(test.get("unit") or "").strip()))

def lineage(state,test):
    batch=need(state,"batches",test["batchId"])
    session=need(state,"sessions",batch["sessionId"])
    current=need(state,"designs",batch["designId"])
    design=at_revision(current,batch["designRevision"])
    specimen=find(state,"specimens",test.get("specimenId"))
    curing=[item for item in state["curingEvents"] if specimen and item["specimenId"]==specimen["id"]]
    run=find(state,"runs",batch.get("runKey"))
    plan=find(state,"doePlans",batch.get("doePlanId"))
    lot_versions=[at_revision(need(state,"lots",id),revision) for id,revision in batch.get("lotRevisions",{}).items()]
    original_files=[item for item in state["files"] if item["id"]==design.get("sourceFile") or (item["purpose"]=="equipment" and item["target"]==test["id"])]
    return {**test,"runRecord":run,"runKey":run["id"] if run else None,"doePlanId":plan["id"] if plan else None,"sourceRunOrder":batch.get("doeOrder"),"curingHistory":curing,"lotRecords":lot_versions,"sourceFiles":original_files,"testId":test["id"],"designId":design["id"],"designRevision":design["revision"],"designName":design["name"],"designCode":design["code"],"runId":design.get("runId"),"fields":design.get("fields",{}),"designRecord":design,"batchLabel":batch["label"],"batchRecord":batch,"lots":sorted(batch.get("lots",[])),"sessionId":session["id"],"castDate":batch.get("actualDate") or session["date"],"sessionRecord":session,"specimenRecord":find(state,"specimens",test.get("specimenId")),"protocolRecord":at_revision(need(state,"protocols",test["protocolId"]),test.get("protocolRevision")) if test.get("protocolId") else None}

@app.post("/datasets")
def freeze(change:Change,user=Depends(identity)):
    name=str(change.data.get("name","")).strip()
    excluded=change.data.get("excluded",{})
    if not name or not isinstance(excluded,dict) or any(not str(reason).strip() for reason in excluded.values()):
        fail("Name the dataset and provide a reason for every exclusion.")
    with connect() as conn:
        state=read(conn,lock=True)
        allowed={"doePlanId","runKey","sourceRunOrder","batchId","specimenId","actualAge","name"}
        selection=change.data.get("selection",{})
        if not isinstance(selection,dict) or not set(selection)<=allowed or any(isinstance(item,(dict,list)) for item in selection.values()):
            fail("Choose supported dataset filters.")
        eligible=[]
        for test in state["tests"]:
            if not recorded_result(test):
                continue
            row=lineage(state,test)
            if all(str(row.get(key))==str(value) for key,value in selection.items() if value not in (None,"")):
                eligible.append(row)
        for row in eligible:
            for label,record in (("Run",row["runRecord"]),("Specimen",row["specimenRecord"])):
                if record and record.get("status")=="Excluded":
                    reason=record.get("deviation") or record.get("condition") or record.get("reason")
                    excluded.setdefault(row["id"], f"{label} excluded: {reason}" if reason else f"{label} marked excluded")
        rows=[row for row in eligible if row["id"] not in excluded]
        if not rows:
            fail("No eligible recorded readings match these filters and exclusions.")
        result={"id":str(uuid4()),"name":name,"rows":rows,"excluded":excluded,"selection":selection,"revision":1,**actor_details(user),"changed":now(),"history":[]}
        state["datasets"].append(result)
        event(state,user,"datasets",result["id"],"Froze "+name)
        save(conn,state)
    return result

@app.post("/analyses",status_code=202)
def analyse_dataset(change:Change,user=Depends(identity)):
    data=change.data
    if not isinstance(data.get("age"),(float,int)) or not all(data.get(key) for key in ("datasetId","response","unit")):
        fail("Choose a dataset, response, test age and unit.")
    with connect() as conn:
        need(read(conn),"datasets",data["datasetId"])
    return add_job("analysis",data,user)

def csv_report(rows):
    fields=["designCode","designRevision","runId","castDate","batchLabel","batchId","specimenId","testId","name","plannedAge","actualAge","status","value","unit","load","area","formula","notes"]
    return evidence_csv(rows,fields)

def evidence_csv(rows,fields):
    output=io.StringIO(newline="")
    writer=csv.DictWriter(output,fields)
    writer.writeheader()
    for row in rows:
        writer.writerow({key: "'"+value if isinstance(value,str) and value.startswith(("=","+","-","@","\t","\r")) else value
                         for key in fields if (value:=row.get(key)) is not None})
    return output.getvalue()

def healing_evidence(state,session_ids):
    rows=[]
    for reading in state["cracks"]:
        specimen=need(state,"specimens",reading["specimenId"])
        batch=need(state,"batches",specimen["batchId"])
        if session_ids is not None and batch["sessionId"] not in session_ids:
            continue
        baseline=at_revision(need(state,"cracks",reading["baselineId"]),reading["baselineRevision"]) if reading.get("baselineId") else reading
        rows.append({**reading,"batchLabel":batch["label"],"designId":batch["designId"],
                     "designRevision":batch["designRevision"],"specimenLabel":specimen["label"],
                     "baselineDate":baseline["date"],"baselineWidthMm":baseline["widthMm"],
                     "healingDays":(date.fromisoformat(reading["date"])-date.fromisoformat(baseline["date"])).days,
                     "widthReductionMm":baseline["widthMm"]-reading["widthMm"]})
    return rows

@app.get("/exports")
def export(format:str="csv",dataset:str="",session:str="",response:str="",unit:str="",dpi:int=300,width:float=6.5,height:float=4.2,grayscale:bool=False,report:str="",user=Depends(identity)):
    with connect() as conn:
        state=read(conn)
    report_record=need(state,"reports",report) if report else None
    if report_record:
        dataset=report_record["datasetId"]
    selected=need(state,"datasets",dataset) if dataset else None
    if report_record:
        selected=at_revision(selected,report_record["datasetRevision"])
    rows=selected["rows"] if selected else [lineage(state,test) for test in state["tests"] if recorded_result(test)]
    if session:
        need(state,"sessions",session)
        rows=[row for row in rows if row["sessionId"]==session]
    if format=="healing":
        readings=healing_evidence(state,{session} if session else None)
        columns=["id","revision","designId","designRevision","batchLabel","specimenLabel","name","point",
                 "date","healingDays","baselineId","baselineRevision","baselineDate","baselineWidthMm",
                 "widthMm","widthReductionMm","closure","fileId","notes"]
        return Response(evidence_csv(readings,columns),media_type="text/csv",headers={"Content-Disposition":"attachment; filename=castlab-healing.csv","Cache-Control":"no-store"})
    report=csv_report(rows)
    if format=="csv":
        return Response(report,media_type="text/csv",headers={"Content-Disposition":"attachment; filename=castlab-results.csv","Cache-Control":"no-store"})
    analysis=[item for item in state["analyses"] if item.get("datasetId")==dataset] if dataset else state["analyses"]
    if report_record:
        analysis=[at_revision(need(state,"analyses",item["id"]),item["revision"]) for item in report_record["analysisRefs"]]
    if format in {"xlsx","json","docx","tex","ipynb","png","svg","pdf"}:
        from .publication import plot, report as report_document, workbook
        if format=="xlsx":
            payload=workbook(rows,analysis)
        elif format=="json":
            payload=json.dumps({"rows":rows,"analyses":analysis,"dataset":selected},ensure_ascii=False,indent=2).encode()
        elif format in {"png","svg","pdf"}:
            if dpi not in (300,600) or not 2<=width<=12 or not 2<=height<=12:
                fail("Choose 300 or 600 DPI and dimensions between 2 and 12 inches.")
            try:
                payload=plot([row for row in rows if (not response or row["name"]==response) and (not unit or row["unit"]==unit)],format,dpi,width,height,grayscale)
            except ValueError as error:
                fail(str(error))
        else:
            payload=report_document(rows,analysis,format)
        media={"json":"application/json","png":"image/png","svg":"image/svg+xml","pdf":"application/pdf"}.get(format,"application/octet-stream")
        return Response(payload,media_type=media,headers={"Content-Disposition":"attachment; filename=castlab."+format,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"})
    if format not in {"zip","photos"}:
        fail("Choose a supported publication format.")
    output=io.BytesIO()
    selected_sessions={row["sessionId"] for row in rows}
    if session:
        selected_sessions.add(session)
    photos=[item for item in state["files"] if item["purpose"]=="photo" and item["target"] in selected_sessions]
    session_records=[item for item in state["sessions"] if item["id"] in selected_sessions]
    batch_records=[item for item in state["batches"] if item["sessionId"] in selected_sessions]
    specimen_records=[item for item in state["specimens"] if any(batch["id"]==item["batchId"] for batch in batch_records)]
    healing_readings=healing_evidence(state,selected_sessions if session or selected else None)
    if format=="photos":
        photos=[{**photo,"archivePath":"photos/"+photo["id"]+"-"+photo["name"]} for photo in photos]
    with ZipFile(output,"w",ZIP_DEFLATED) as bundle:
        bundle.writestr("results.csv",report)
        bundle.writestr("manifest.json",json.dumps({"demo":DEMO,"created":now(),"figureGroups":[{"response":name,"unit":unit} for name,unit in figure_groups(rows)],"dataset":selected,"report":report_record,"rows":rows,"analyses":analysis,"sessions":session_records,"batches":batch_records,"specimens":specimen_records,"photoIndex":photos,"research":state["research"],"evidence":state["evidence"]},ensure_ascii=False,indent=2))
        if format=="photos":
            if sum(photo["size"] for photo in photos)>100*1024*1024:
                fail("Select a smaller session or export the photo index.",413)
            for photo in photos:
                bundle.writestr(photo["archivePath"],files.get(photo["sha256"]))
            bundle.writestr("photo-captions.csv",evidence_csv(photos,["archivePath","name","caption","altText","target","batch","specimen","at","sha256"]))
        bundle.writestr("crack-observations.json",json.dumps(healing_readings,ensure_ascii=False,indent=2))
        for index,(response,unit) in enumerate(figure_groups(rows),1):
            image=io.BytesIO()
            render_observations(rows,response,unit).save(image,format="PNG",dpi=(300,300))
            bundle.writestr(f"figure-{index:02}.png",image.getvalue())
        bundle.write(Path(__file__).with_name("science.py"),"science.py")
        bundle.write(Path(__file__).with_name("reproduce.py"),"reproduce.py")
        from .publication import report as report_document
        bundle.writestr("castlab.ipynb",report_document(rows,analysis,"ipynb"))
        bundle.writestr("requirements.txt","\n".join(f"{name}=={package_version(name)}" for name in ("numpy","scipy","openpyxl","Pillow"))+"\n")
    return Response(output.getvalue(),media_type="application/zip",headers={"Content-Disposition":"attachment; filename=castlab-evidence.zip","Cache-Control":"no-store"})

from .extended import router as extended_router
app.include_router(extended_router(identity,Change,add_job))
